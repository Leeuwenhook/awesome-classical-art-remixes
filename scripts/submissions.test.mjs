import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadData } from './data.mjs';
import { LIMITS, HONEYPOT_FIELD, postKey, validateSubmission } from '../src/lib/submission-rules.mjs';
import { loadCollection } from '../src/lib/collection.mjs';
import { createSubmissionHandler } from '../src/lib/submission-api.mjs';
import { MemorySubmissionStore } from '../src/lib/submission-store.mjs';
import { MemoryVoteStore, resolveVoteNamespace } from '../src/lib/vote-store.mjs';
import { runCli } from './submissions.mjs';

const artworkIds = new Set(['mona-lisa', 'scream']);
const valid = { url: 'https://example.com/post/1', kind: 'ai-generated' };
const validate = input => validateSubmission(input, { artworkIds });

const collection = {
  artworkIds,
  posts: new Map([[postKey('https://www.reddit.com/r/midjourney/comments/abc123/title/'), { id: 'mona-lisa-curated', artwork: 'mona-lisa' }]]),
};

async function serve(options = {}) {
  const store = options.store ?? new MemorySubmissionStore({ namespace: 'test' });
  const limiter = options.limiter ?? new MemoryVoteStore({ namespace: 'test' });
  const handler = createSubmissionHandler({ store, limiter, collection, secret: 'submission-test-secret', ...options });
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const endpoint = `http://127.0.0.1:${server.address().port}/api/submissions/`;
  const post = (body, headers = {}) => fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-real-ip': '198.51.100.7', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { store, limiter, endpoint, post, close: () => new Promise(done => server.close(done)) };
}

test('only the link and the kind are required', () => {
  const { value, errors } = validate(valid);
  assert.deepEqual(errors, {});
  assert.equal(value.url, 'https://example.com/post/1');
  assert.equal(value.artwork, '');
  assert.equal(value.contact, '');

  assert.deepEqual(validate({}).errors, { url: 'required', kind: 'required' });
  assert.deepEqual(validate(null).errors, { url: 'required', kind: 'required' });
});

test('links must be plain http or https web addresses', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com/a', 'example.com/post', 'http:example.com', 'https://', 'https://localhost/x', 'https://user:pw@example.com/', 'https://exa mple.com/']) {
    assert.equal(validate({ ...valid, url }).errors.url, 'invalid_url', url);
    assert.equal(validate({ ...valid, permissionUrl: url }).errors.permissionUrl, 'invalid_url', url);
  }
  assert.deepEqual(validate({ ...valid, url: ' HTTP://Example.com/a ' }).errors, {});
});

test('choices, types and lengths are checked for every field', () => {
  assert.equal(validate({ ...valid, kind: 'robot' }).errors.kind, 'invalid_choice');
  assert.equal(validate({ ...valid, artwork: 'not-a-hall' }).errors.artwork, 'invalid_choice');
  assert.equal(validate({ ...valid, permission: 'maybe' }).errors.permission, 'invalid_choice');
  assert.equal(validate({ ...valid, creator: 42 }).errors.creator, 'invalid_choice');
  assert.equal(validate({ ...valid, notes: ['x'] }).errors.notes, 'invalid_choice');
  for (const field of ['creator', 'notes', 'contact']) {
    assert.deepEqual(validate({ ...valid, [field]: 'a'.repeat(LIMITS[field]) }).errors, {}, field);
    assert.equal(validate({ ...valid, [field]: 'a'.repeat(LIMITS[field] + 1) }).errors[field], 'too_long', field);
  }
  const other = validate({ ...valid, artwork: 'other', artworkOther: 'a'.repeat(LIMITS.artworkOther + 1) });
  assert.equal(other.errors.artworkOther, 'too_long');
  assert.equal(validate({ ...valid, url: `https://example.com/${'a'.repeat(LIMITS.url)}` }).errors.url, 'too_long');
  // The free-text painting name only applies to "other".
  assert.equal(validate({ ...valid, artwork: 'scream', artworkOther: 'ignored' }).value.artworkOther, '');
});

test('human-made works need a public reuse permission with a link', () => {
  const human = { ...valid, kind: 'human-made' };
  assert.deepEqual(validate(human).errors, { permission: 'permission_required', permissionUrl: 'required' });
  assert.equal(validate({ ...human, permission: 'not-stated', permissionUrl: 'https://example.com/terms' }).errors.permission, 'permission_required');
  assert.deepEqual(validate({ ...human, permission: 'granted', permissionUrl: 'https://example.com/terms' }).errors, {});
});

test('control and direction-override characters are removed from text', () => {
  const { value } = validate({ ...valid, creator: 'Ann\u001b[31m\u0000\nBob\u202E', notes: 'one\r\ntwo\u0007\u009b' });
  assert.equal(value.creator, 'Ann[31m Bob');
  assert.equal(value.notes, 'one\ntwo');
});

test('the same post is recognised through different link spellings', () => {
  const same = [
    ['https://x.com/someone/status/123', 'https://twitter.com/other/status/123/photo/1?s=20&t=abc'],
    ['https://www.reddit.com/r/midjourney/comments/abc123/title/', 'http://old.reddit.com/r/midjourney/comments/abc123?utm_source=share'],
    ['https://redd.it/abc123', 'https://reddit.com/comments/abc123'],
    ['https://www.instagram.com/p/Cx9/', 'https://instagram.com/p/Cx9/?igsh=zz'],
    ['https://youtu.be/dQw4', 'https://www.youtube.com/watch?v=dQw4&si=abc'],
    ['https://www.example.com/a/?b=2&a=1&utm_medium=x', 'http://example.com/a?a=1&b=2&fbclid=9'],
  ];
  for (const [a, b] of same) assert.equal(postKey(a), postKey(b), `${a} vs ${b}`);
  const different = [
    ['https://example.com/a#attachment_1', 'https://example.com/a#attachment_2'],
    ['https://example.com/view?id=1', 'https://example.com/view?id=2'],
    ['https://x.com/a/status/1', 'https://x.com/a/status/2'],
  ];
  for (const [a, b] of different) assert.notEqual(postKey(a), postKey(b), `${a} vs ${b}`);
});

test('the collection lists every hall and every curated post', () => {
  const { artworks, remixes } = loadData();
  const loaded = loadCollection();
  assert.deepEqual([...loaded.artworkIds].sort(), artworks.map(a => a.id).sort());
  for (const remix of remixes.filter(r => !r.example)) assert.ok(loaded.posts.has(postKey(remix.url)), remix.id);
});

test('a valid submission is stored privately and confirmed without echoing it back', async () => {
  const srv = await serve();
  try {
    const res = await srv.post({ ...valid, contact: 'ann@example.com', artwork: 'scream', lang: 'zh' });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('set-cookie'), null);
    assert.deepEqual(await res.json(), { status: 'received' });
    const [row] = await srv.store.list();
    assert.equal(row.status, 'pending');
    assert.equal(row.contact, 'ann@example.com');
    assert.equal(row.artwork, 'scream');
    assert.equal(row.lang, 'zh');
    assert.equal(JSON.stringify(row).includes('198.51.100.7'), false, 'no IP with the submission');
  } finally {
    await srv.close();
  }
});

test('nothing can be read back over HTTP', async () => {
  const srv = await serve();
  try {
    await srv.post({ ...valid, contact: 'secret-contact@example.com' });
    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']) {
      for (const query of ['', '?id=1', '?status=all']) {
        const res = await fetch(`${srv.endpoint}${query}`, { method });
        assert.equal(res.status, 405, `${method} ${query}`);
        assert.equal(res.headers.get('allow'), 'POST');
        assert.equal((await res.text()).includes('secret-contact'), false);
      }
    }
  } finally {
    await srv.close();
  }
});

test('invalid requests are refused and nothing is stored', async () => {
  const srv = await serve();
  try {
    const invalid = await srv.post({ url: 'javascript:alert(1)' });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'invalid', fields: { url: 'invalid_url', kind: 'required' } });
    assert.equal((await srv.post(valid, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await srv.post(valid, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await srv.post('{broken')).status, 400);
    assert.equal((await srv.post('[1,2]')).status, 400);
    assert.equal((await srv.post({ ...valid, notes: 'a'.repeat(40_000) })).status, 413);
    assert.equal((await srv.store.list()).length, 0);
  } finally {
    await srv.close();
  }
});

test('a filled honeypot looks accepted but stores nothing', async () => {
  const srv = await serve();
  try {
    const res = await srv.post({ ...valid, [HONEYPOT_FIELD]: 'http://spam.example' });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { status: 'received' });
    assert.equal((await srv.store.list()).length, 0);
  } finally {
    await srv.close();
  }
});

test('repeat posts and works already on show get a friendly answer', async () => {
  const srv = await serve();
  try {
    const token = '11111111-2222-4333-8444-555555555555';
    assert.equal((await srv.post({ ...valid, url: 'https://x.com/a/status/9', token })).status, 201);
    // A retry of the same form (lost response) still reports success, without a second row.
    assert.equal((await srv.post({ ...valid, url: 'https://x.com/a/status/9', token, notes: 'edited' })).status, 201);
    const again = await srv.post({ ...valid, url: 'https://twitter.com/a/status/9?s=1' });
    assert.equal(again.status, 409);
    assert.deepEqual(await again.json(), { error: 'duplicate' });
    const rows = await srv.store.list();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].notes, 'edited');

    const curated = await srv.post({ ...valid, url: 'https://reddit.com/r/midjourney/comments/abc123/' });
    assert.equal(curated.status, 409);
    assert.deepEqual(await curated.json(), { error: 'in_collection', work: { id: 'mona-lisa-curated', artwork: 'mona-lisa' } });
    assert.equal((await srv.store.list()).length, 1);
  } finally {
    await srv.close();
  }
});

test('a reviewed submission is not overwritten by a late retry', async () => {
  const srv = await serve();
  try {
    const token = '11111111-2222-4333-8444-555555555555';
    await srv.post({ ...valid, token });
    const [row] = await srv.store.list();
    await srv.store.setStatus(row.id, 'rejected');
    assert.equal((await srv.post({ ...valid, token, notes: 'changed' })).status, 409);
    assert.equal((await srv.store.list({ status: 'all' }))[0].notes, '');
  } finally {
    await srv.close();
  }
});

test('submissions are rate limited per address and overall, using hashed addresses', async () => {
  let clock = 1_800_000_000_000;
  const limiter = new MemoryVoteStore({ namespace: 'rl', now: () => clock });
  const srv = await serve({ limiter, rateLimit: { ipMax: 2, windowSeconds: 600, globalMax: 4, globalWindowSeconds: 3600 } });
  const send = (n, ip) => srv.post({ ...valid, url: `https://example.com/post/${n}` }, { 'x-real-ip': ip });
  try {
    assert.equal((await send(1, '203.0.113.1')).status, 201);
    assert.equal((await send(2, '203.0.113.1')).status, 201);
    const blocked = await send(3, '203.0.113.1');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    for (const key of limiter.rateLimits.keys()) assert.equal(key.includes('203.0.113.1'), false, 'raw IP must not be stored');

    assert.equal((await send(4, '203.0.113.2')).status, 201);
    assert.equal((await send(5, '203.0.113.3')).status, 201);
    assert.equal((await send(6, '203.0.113.4')).status, 429, 'overall cap');
    assert.equal((await srv.store.list()).length, 4);

    clock += 3_700_000;
    assert.equal((await send(7, '203.0.113.1')).status, 201);
  } finally {
    await srv.close();
  }
});

test('validation mistakes do not use up the rate limit', async () => {
  const srv = await serve({ rateLimit: { ipMax: 1, windowSeconds: 600, globalMax: 10, globalWindowSeconds: 3600 } });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await srv.post({ url: 'nope' })).status, 400);
    assert.equal((await srv.post(valid)).status, 201);
  } finally {
    await srv.close();
  }
});

test('a missing database or secret answers 503, and storage faults leak nothing', async () => {
  for (const options of [{ store: null }, { secret: undefined }]) {
    const handler = createSubmissionHandler({ store: new MemorySubmissionStore(), limiter: new MemoryVoteStore(), collection, secret: 's', ...options });
    let body = '';
    const res = { setHeader() {}, end(chunk) { body = chunk; } };
    await handler({ method: 'POST', headers: {} }, res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(JSON.parse(body), { error: 'storage_unavailable' });
  }
  const store = new MemorySubmissionStore();
  store.add = async () => { throw new Error('postgresql://user:password@host/db'); };
  const srv = await serve({ store });
  try {
    const res = await srv.post(valid);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'internal_error' });
  } finally {
    await srv.close();
  }
});

test('preview and production submissions are isolated', async () => {
  const rows = [];
  const preview = new MemorySubmissionStore({ namespace: resolveVoteNamespace({ VERCEL_ENV: 'preview' }), rows });
  const production = new MemorySubmissionStore({ namespace: resolveVoteNamespace({ VERCEL_ENV: 'production' }), rows });
  const srv = await serve({ store: preview });
  try {
    await srv.post(valid);
    assert.equal((await preview.list()).length, 1);
    assert.deepEqual(await production.list(), []);
    const [row] = await preview.list();
    assert.equal(await production.setStatus(row.id, 'approved'), false);
    assert.equal(await production.remove(row.id), false);
    assert.equal((await preview.list())[0].status, 'pending');
    // The same post can still be submitted for real after a preview test.
    assert.equal(await production.add({ ...row, urlKey: 'k' }, { token: 't' }), 'created');
  } finally {
    await srv.close();
  }
});

async function cli(args, store, env = { DATABASE_URL: 'postgresql://user:hunter2@db.example/neon' }) {
  const out = [];
  const namespaces = [];
  const code = await runCli(args, {
    env,
    log: line => out.push(line),
    createStore: ({ namespace }) => { namespaces.push(namespace); return store; },
  });
  return { code, text: out.join('\n'), namespaces };
}

test('the maintainer command lists, approves, rejects and deletes', async () => {
  const store = new MemorySubmissionStore({ namespace: 'production' });
  await store.add({ ...validate(valid).value, urlKey: 'a' }, { token: 't1' });
  await store.add({ ...validate({ ...valid, url: 'https://example.com/post/2' }).value, urlKey: 'b' }, { token: 't2' });
  const [first, second] = await store.list();

  const listed = await cli(['list'], store);
  assert.equal(listed.code, 0);
  assert.deepEqual(listed.namespaces, ['production']);
  assert.match(listed.text, /example\.com\/post\/1/);
  assert.match(listed.text, /example\.com\/post\/2/);
  assert.deepEqual((await cli(['list', '--env', 'preview'], store)).namespaces, ['preview']);

  assert.equal((await cli(['approve', String(first.id)], store)).code, 0);
  assert.equal((await cli(['reject', String(second.id)], store)).code, 0);
  assert.match((await cli(['list'], store)).text, /No pending submissions/);
  assert.match((await cli(['list', '--status', 'approved'], store)).text, /post\/1/);
  assert.equal((await cli(['delete', String(first.id)], store)).code, 0);
  assert.equal((await store.list({ status: 'all' })).length, 1);

  assert.equal((await cli(['delete', '999'], store)).code, 1);
  assert.equal((await cli(['approve', 'abc'], store)).code, 1);
  assert.equal((await cli(['explode'], store)).code, 1);
  assert.equal((await cli(['list', '--status', 'weird'], store)).code, 1);
});

test('the maintainer command neutralises hostile text and never prints the connection string', async () => {
  const store = new MemorySubmissionStore({ namespace: 'production' });
  await store.add({
    url: 'https://example.com/\u001b]0;pwned\u0007', urlKey: 'a', kind: 'unknown', artwork: 'other', artworkOther: 'x\u009b2J',
    creator: 'evil\u001b[2J\r\n#99 fake', permission: '', permissionUrl: '', notes: 'line\n#100 [approved] forged\u202E', contact: '\u0008', lang: 'en',
  }, { token: 't' });
  const { text } = await cli(['list'], store);
  assert.equal(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(text), false);
  assert.equal(/^#99|^#100/m.test(text), false, 'submitted text cannot start a new record');

  store.list = async () => { throw new Error('connect failed for postgresql://user:hunter2@db.example/neon'); };
  const failed = await cli(['list'], store);
  assert.equal(failed.code, 1);
  assert.equal(failed.text.includes('hunter2'), false);

  const missing = await cli(['list'], store, {});
  assert.equal(missing.code, 1);
  assert.match(missing.text, /DATABASE_URL/);
});

test('options accept both --name value and --name=value', async () => {
  const store = new MemorySubmissionStore({ namespace: 'preview' });
  await store.add({ ...validate(valid).value, urlKey: 'a' }, { token: 't' });

  for (const env of [['--env', 'preview'], ['--env=preview']]) {
    const listed = await cli(['list', ...env], store);
    assert.equal(listed.code, 0, env.join(' '));
    assert.deepEqual(listed.namespaces, ['preview'], env.join(' '));
  }
  for (const env of ['production', 'preview', 'development']) {
    assert.deepEqual((await cli([`--env=${env}`, 'delete', '999'], store)).namespaces, [env], env);
  }
  for (const status of [['--status', 'approved'], ['--status=approved']]) {
    const listed = await cli(['list', ...status], store);
    assert.equal(listed.code, 0, status.join(' '));
    assert.match(listed.text, /^No approved submissions/, status.join(' '));
  }
});

async function refused(args, message) {
  const result = await cli(args, new MemorySubmissionStore({ namespace: 'production' }));
  const label = JSON.stringify(args);
  assert.deepEqual(result.namespaces, [], `${label} must stop before createStore`);
  assert.equal(result.code, 1, label);
  assert.match(result.text, message, label);
  return result;
}

test('unknown options are refused before the store is opened', async () => {
  for (const option of ['--en=preview', '--enviroment', '--dry-run', '-env=preview', '--help=yes', '--']) {
    await refused(['delete', '3', option], /Unknown option/);
  }
  const { text } = await refused(['list', '--database-url=postgresql://user:hunter2@db.example/neon'], /Unknown option: --database-url/);
  assert.equal(text.includes('hunter2'), false);
});

test('options with a missing or empty value are refused before the store is opened', async () => {
  for (const args of [
    ['delete', '3', '--env'],
    ['delete', '3', '--env='],
    ['delete', '3', '--env', ''],
    ['list', '--env', '--status', 'all'],
    ['list', '--status'],
    ['list', '--status='],
    ['approve', '3', '--status='],
    ['list', '--status', '--env', 'preview'],
  ]) await refused(args, /needs a value/);
});

test('only the three known environments are accepted', async () => {
  for (const args of [
    ['delete', '3', '--env=prod'],
    ['delete', '3', '--env', 'Production'],
    ['reject', '3', '--env=preview=x'],
    ['approve', '3', '--env', 'staging'],
    ['list', '--env=prod', '--env', 'preview'],
  ]) await refused(args, /--env must be production, preview or development/);
});

test('without --env the namespace still comes from VOTE_NAMESPACE, else production, and --help prints usage', async () => {
  const store = new MemorySubmissionStore({ namespace: 'production' });
  const url = 'postgresql://user:hunter2@db.example/neon';
  assert.deepEqual((await cli(['list'], store, { DATABASE_URL: url, VERCEL_ENV: 'preview' })).namespaces, ['production']);
  assert.deepEqual((await cli(['list'], store, { DATABASE_URL: url, VOTE_NAMESPACE: 'preview' })).namespaces, ['preview']);
  assert.deepEqual((await cli(['list', '--env=development'], store, { DATABASE_URL: url, VOTE_NAMESPACE: 'preview' })).namespaces, ['development']);

  for (const args of [['--help'], ['list', '--help'], ['--help', 'delete', '3']]) {
    const help = await cli(args, store);
    assert.match(help.text, /^Usage:/, args.join(' '));
    assert.deepEqual(help.namespaces, [], args.join(' '));
  }
});
