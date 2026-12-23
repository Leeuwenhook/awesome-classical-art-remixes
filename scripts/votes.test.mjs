import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadData } from './data.mjs';
import {
  SEED_MIN,
  SEED_MAX,
  voteSeed,
  displayScore,
  nextVoteAction,
  applyVoteTransition,
} from '../src/lib/votes.mjs';
import { loadValidRemixIds } from '../src/lib/remix-ids.mjs';
import { MemoryVoteStore, resolveVoteNamespace } from '../src/lib/vote-store.mjs';
import {
  VOTER_COOKIE_NAME,
  createVoteHandler,
  signVoterId,
  verifyVoterCookie,
} from '../src/lib/vote-api.mjs';

function startTestServer(handler) {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => handler(req, res));
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise(done => server.close(done)),
      });
    });
  });
}

function extractCookiePair(setCookieHeader) {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0];
}

test('voteSeed returns stable integers in [0, 50] with good spread across IDs', () => {
  const { remixes } = loadData();
  const seen = new Set();
  for (const r of remixes) {
    const first = voteSeed(r.id);
    const second = voteSeed(r.id);
    assert.equal(Number.isInteger(first), true);
    assert.equal(first >= SEED_MIN && first <= SEED_MAX, true, `${r.id}: ${first} out of range`);
    assert.equal(first, second, `voteSeed(${r.id}) must be deterministic`);
    seen.add(first);
  }
  assert.ok(seen.size >= 40, `Expected broad spread across 0..50, got ${seen.size} distinct values`);

  // Verify both boundary values 0 and 50 are reachable across a larger synthetic set.
  const synth = new Set();
  for (let i = 0; i < 2000; i++) {
    const val = voteSeed(`synthetic-work-${i}`);
    assert.equal(Number.isInteger(val), true);
    assert.equal(val >= 0 && val <= 50, true);
    synth.add(val);
  }
  assert.equal(synth.has(0), true, 'Expected seed minimum 0 to be reachable');
  assert.equal(synth.has(50), true, 'Expected seed maximum 50 to be reachable');

  // Verify seed and real counts stay strictly separated.
  const sampleId = remixes[0].id;
  const seed = voteSeed(sampleId);
  assert.equal(displayScore(sampleId, 0, 0), seed);
  assert.equal(displayScore(sampleId, 4, 1), seed + 3);
  assert.equal(displayScore(sampleId, 0, 2), seed - 2);
});

test('nextVoteAction and applyVoteTransition handle vote, undo, switch, and idempotency', () => {
  assert.equal(nextVoteAction(0, 'up'), 'up');
  assert.equal(nextVoteAction(1, 'up'), 'clear');
  assert.equal(nextVoteAction(-1, 'up'), 'up');
  assert.equal(nextVoteAction(0, 'down'), 'down');
  assert.equal(nextVoteAction(-1, 'down'), 'clear');
  assert.equal(nextVoteAction(1, 'down'), 'down');

  let state = { up: 0, down: 0, myVote: 0 };
  state = applyVoteTransition(state, 'up');
  assert.deepEqual(state, { up: 1, down: 0, myVote: 1 });
  // Idempotent repeat of same direction never double-counts.
  state = applyVoteTransition(state, 'up');
  assert.deepEqual(state, { up: 1, down: 0, myVote: 1 });
  // Switch from up to down.
  state = applyVoteTransition(state, 'down');
  assert.deepEqual(state, { up: 0, down: 1, myVote: -1 });
  // Undo down vote.
  state = applyVoteTransition(state, 'clear');
  assert.deepEqual(state, { up: 0, down: 0, myVote: 0 });
});

test('loadValidRemixIds loads real works and skips example placeholders', () => {
  const realIds = loadValidRemixIds();
  const { remixes } = loadData();
  const expectedReal = remixes.filter(r => !r.example);
  assert.equal(realIds.size, expectedReal.length);
  assert.equal(realIds.has(expectedReal[0].id), true);

  const dir = mkdtempSync(join(tmpdir(), 'remix-ids-'));
  try {
    writeFileSync(join(dir, 'real-work.yaml'), 'id: real-work\nexample: false\n');
    writeFileSync(
      join(dir, 'commentary-with-example.yaml'),
      'id: commentary-with-example\ncommentary:\n  en: |\n    example: true inside commentary text\n',
    );
    writeFileSync(join(dir, 'placeholder-work.yaml'), 'id: placeholder-work\nexample: true\n');
    writeFileSync(join(dir, 'placeholder-quoted.yaml'), 'id: placeholder-quoted\n"example": true\n');
    const loaded = loadValidRemixIds({ dir, useCache: false });
    assert.deepEqual([...loaded].sort(), ['commentary-with-example', 'real-work']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP vote API: interrupted first vote retry with clientId is idempotent and ignored once cookie exists', async () => {
  const validIds = new Set(['work-retry']);
  const store = new MemoryVoteStore({ namespace: 'retry' });
  const secret = 'retry-secret';
  const handler = createVoteHandler({ store, validIds, secret, isSecure: false });
  const srv = await startTestServer(handler);

  try {
    const clientId = '22222222-3333-4444-8555-666666666666';
    // First POST commits on server, suppose response dropped before client received cookie.
    const first = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'work-retry', action: 'up', clientId }),
    });
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { id: 'work-retry', up: 1, down: 0, myVote: 1, sessionConfirmed: false });

    // Retry without cookie using same clientId does NOT double-count and re-issues cookie.
    const retry = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'work-retry', action: 'up', clientId }),
    });
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), { id: 'work-retry', up: 1, down: 0, myVote: 1, sessionConfirmed: false });
    const cookie = extractCookiePair(retry.headers.get('set-cookie'));
    assert.ok(cookie.includes(`${VOTER_COOKIE_NAME}=`));

    // Once cookie exists, a different clientId in body is ignored; cookie identity wins.
    const clear = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        id: 'work-retry',
        action: 'clear',
        clientId: '99999999-8888-4777-8666-555555555555',
      }),
    });
    assert.equal(clear.status, 200);
    assert.deepEqual(await clear.json(), { id: 'work-retry', up: 0, down: 0, myVote: 0, sessionConfirmed: true });
  } finally {
    await srv.close();
  }
});

test('signed voter cookie rejects tampering', () => {
  const secret = 'test-secret-0123456789abcdef';
  const id = '11111111-2222-4333-8444-555555555555';
  const signed = signVoterId(id, secret);
  assert.equal(verifyVoterCookie(signed, secret), id);
  assert.equal(verifyVoterCookie(`${signed}x`, secret), null);
  assert.equal(verifyVoterCookie(signed, 'wrong-secret'), null);
  assert.equal(verifyVoterCookie('not-a-uuid.abc', secret), null);
});

test('resolveVoteNamespace separates production, preview, and development', () => {
  assert.equal(resolveVoteNamespace({ VERCEL_ENV: 'production' }), 'production');
  assert.equal(resolveVoteNamespace({ VERCEL_ENV: 'preview' }), 'preview');
  assert.equal(resolveVoteNamespace({}), 'development');
  assert.equal(resolveVoteNamespace({ VERCEL_ENV: 'preview', VOTE_NAMESPACE: 'pr-42' }), 'pr-42');
});

test('HTTP vote API: vote, undo, switch, batch GET, invalid IDs, and cookie persistence', async () => {
  const validIds = new Set(['work-a', 'work-b']);
  const store = new MemoryVoteStore({ namespace: 'test' });
  const secret = 'test-secret-key-for-api-tests';
  const handler = createVoteHandler({ store, validIds, secret, isSecure: false });
  const srv = await startTestServer(handler);

  try {
    // Passive GET does not issue a cookie and returns real counts (0, 0) without mixing seed.
    const initialGet = await fetch(`${srv.baseUrl}/api/votes/?ids=work-a,work-b`);
    assert.equal(initialGet.status, 200);
    assert.equal(initialGet.headers.get('set-cookie'), null);
    assert.equal(initialGet.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await initialGet.json(), {
      votes: {
        'work-a': { up: 0, down: 0, myVote: 0 },
        'work-b': { up: 0, down: 0, myVote: 0 },
      },
    });

    // Reject unknown IDs on GET and POST, and reject invalid actions.
    const badGet = await fetch(`${srv.baseUrl}/api/votes/?ids=work-a,not-in-collection`);
    assert.equal(badGet.status, 400);
    const badPostId = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'non-existent-work', action: 'up' }),
    });
    assert.equal(badPostId.status, 400);
    const badAction = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'work-a', action: 'love' }),
    });
    assert.equal(badAction.status, 400);
    const badOrigin = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ id: 'work-a', action: 'up' }),
    });
    assert.equal(badOrigin.status, 403);

    // Upvote work-a -> issues HttpOnly SameSite=Lax cookie.
    const upRes = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'work-a', action: 'up' }),
    });
    assert.equal(upRes.status, 200);
    const setCookie = upRes.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes(`${VOTER_COOKIE_NAME}=`));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Lax'));
    assert.deepEqual(await upRes.json(), { id: 'work-a', up: 1, down: 0, myVote: 1, sessionConfirmed: false });
    const cookie = extractCookiePair(setCookie);

    // Reload (GET with cookie) preserves myVote.
    const afterUpGet = await fetch(`${srv.baseUrl}/api/votes/?ids=work-a,work-b`, {
      headers: { Cookie: cookie },
    });
    assert.deepEqual(await afterUpGet.json(), {
      votes: {
        'work-a': { up: 1, down: 0, myVote: 1 },
        'work-b': { up: 0, down: 0, myVote: 0 },
      },
    });

    // Switch vote from up to down with same browser cookie.
    const switchRes = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ id: 'work-a', action: 'down' }),
    });
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.headers.get('set-cookie'), null);
    assert.deepEqual(await switchRes.json(), { id: 'work-a', up: 0, down: 1, myVote: -1, sessionConfirmed: true });

    // Undo vote (clear).
    const clearRes = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ id: 'work-a', action: 'clear' }),
    });
    assert.equal(clearRes.status, 200);
    assert.deepEqual(await clearRes.json(), { id: 'work-a', up: 0, down: 0, myVote: 0, sessionConfirmed: true });
  } finally {
    await srv.close();
  }
});

test('HTTP vote API: concurrent votes from many browsers never lose counts', async () => {
  const validIds = new Set(['work-concurrent']);
  const store = new MemoryVoteStore({ namespace: 'concurrency' });
  const secret = 'concurrency-secret';
  const handler = createVoteHandler({
    store,
    validIds,
    secret,
    rateLimit: { ipMax: 0, voterMax: 100, windowSeconds: 60, ttlSeconds: 600 },
    isSecure: false,
  });
  const srv = await startTestServer(handler);

  try {
    const upVoters = 30;
    const downVoters = 20;
    const tasks = [
      ...Array.from({ length: upVoters }, (_, i) =>
        fetch(`${srv.baseUrl}/api/votes/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-real-ip': `198.51.100.${i + 1}` },
          body: JSON.stringify({ id: 'work-concurrent', action: 'up' }),
        }),
      ),
      ...Array.from({ length: downVoters }, (_, i) =>
        fetch(`${srv.baseUrl}/api/votes/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-real-ip': `203.0.113.${i + 1}` },
          body: JSON.stringify({ id: 'work-concurrent', action: 'down' }),
        }),
      ),
    ];
    const responses = await Promise.all(tasks);
    for (const r of responses) assert.equal(r.status, 200);

    const cookies = responses.map(r => extractCookiePair(r.headers.get('set-cookie')));

    const check = await fetch(`${srv.baseUrl}/api/votes/?ids=work-concurrent`);
    assert.deepEqual(await check.json(), {
      votes: { 'work-concurrent': { up: 30, down: 20, myVote: 0 } },
    });

    // Concurrently switch 10 upvoters to down and undo 5 downvoters.
    const mutations = [
      ...cookies.slice(0, 10).map(cookie =>
        fetch(`${srv.baseUrl}/api/votes/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ id: 'work-concurrent', action: 'down' }),
        }),
      ),
      ...cookies.slice(upVoters, upVoters + 5).map(cookie =>
        fetch(`${srv.baseUrl}/api/votes/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ id: 'work-concurrent', action: 'clear' }),
        }),
      ),
    ];
    const mutResponses = await Promise.all(mutations);
    for (const r of mutResponses) assert.equal(r.status, 200);

    const finalCheck = await fetch(`${srv.baseUrl}/api/votes/?ids=work-concurrent`);
    assert.deepEqual(await finalCheck.json(), {
      votes: { 'work-concurrent': { up: 20, down: 25, myVote: 0 } },
    });
  } finally {
    await srv.close();
  }
});

test('HTTP vote API: rate limiting hashes IPs, enforces limit, and expires cleanly', async () => {
  let clock = 1_700_000_000_000;
  const validIds = new Set(['work-rl']);
  const store = new MemoryVoteStore({ namespace: 'rl', now: () => clock });
  const secret = 'rate-limit-secret';
  const handler = createVoteHandler({
    store,
    validIds,
    secret,
    rateLimit: { ipMax: 3, voterMax: 10, windowSeconds: 60, ttlSeconds: 120 },
    isSecure: false,
  });
  const srv = await startTestServer(handler);

  try {
    const rawIp = '203.0.113.42';
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${srv.baseUrl}/api/votes/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-real-ip': rawIp },
        body: JSON.stringify({ id: 'work-rl', action: 'up' }),
      });
      assert.equal(res.status, 200);
    }

    // Raw IP must never appear anywhere in stored rate limit keys.
    for (const key of store.rateLimits.keys()) {
      assert.equal(key.includes(rawIp), false, 'Raw IP must not be stored');
    }

    // 4th request in same window is rate-limited.
    const blocked = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-real-ip': rawIp },
      body: JSON.stringify({ id: 'work-rl', action: 'up' }),
    });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);

    // Advance clock past window + TTL -> expired rows cleaned up and voting allowed again.
    clock += 180_000;
    const afterExpiry = await fetch(`${srv.baseUrl}/api/votes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-real-ip': rawIp },
      body: JSON.stringify({ id: 'work-rl', action: 'up' }),
    });
    assert.equal(afterExpiry.status, 200);
  } finally {
    await srv.close();
  }
});

test('preview and production namespaces remain strictly isolated', async () => {
  const previewStore = new MemoryVoteStore({ namespace: 'preview' });
  const prodStore = new MemoryVoteStore({ namespace: 'production' });
  await previewStore.castVote({ id: 'work-a', voterHash: 'v1', action: 'up' });
  const previewCounts = await previewStore.getVotes({ ids: ['work-a'], voterHash: 'v1' });
  const prodCounts = await prodStore.getVotes({ ids: ['work-a'], voterHash: 'v1' });
  assert.deepEqual(previewCounts.counts['work-a'], { up: 1, down: 0 });
  assert.deepEqual(prodCounts.counts['work-a'], { up: 0, down: 0 });
});
