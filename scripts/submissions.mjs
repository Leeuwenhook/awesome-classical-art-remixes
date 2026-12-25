#!/usr/bin/env node
// Maintainer command for visitor submissions. Run with --help for usage.
import { pathToFileURL } from 'node:url';
import { cleanLine, cleanText } from '../src/lib/submission-rules.mjs';
import { PostgresSubmissionStore, STATUSES } from '../src/lib/submission-store.mjs';
import { resolveVoteNamespace } from '../src/lib/vote-store.mjs';

const USAGE = `Usage: node scripts/submissions.mjs <command> [--env production|preview|development]
  list [--status pending|approved|rejected|all]   show submissions (default: pending)
  approve <id>                                    mark as approved (does not publish)
  reject <id>                                     mark as rejected
  delete <id>                                     erase permanently
Reads DATABASE_URL (or POSTGRES_URL) from the environment, for example:
  vercel env pull .env.production.local --environment=production
  node --env-file=.env.production.local scripts/submissions.mjs list`;

const ENVIRONMENTS = ['production', 'preview', 'development'];

function format(row) {
  const lines = [`#${row.id}  [${cleanLine(row.status)}]  ${cleanLine(row.createdAt)}  (${cleanLine(row.lang)})`];
  const field = (label, value) => {
    const text = cleanText(value);
    // Indent continuation lines so submitted text can never pose as another record.
    if (text) lines.push(`  ${label}: ${text.replace(/\t/g, ' ').replace(/\n/g, '\n      | ')}`);
  };
  field('link', cleanLine(row.url));
  field('kind', cleanLine(row.kind));
  field('painting', cleanLine(row.artwork === 'other' ? `other: ${row.artworkOther}` : row.artwork));
  field('creator', cleanLine(row.creator));
  field('permission', cleanLine(row.permission));
  field('permission link', cleanLine(row.permissionUrl));
  field('notes', row.notes);
  field('contact', cleanLine(row.contact));
  return lines.join('\n');
}

// Strict on purpose: a skipped or misread option would fall back to production.
function parseArgs(args) {
  const options = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('-')) {
      rest.push(args[i]);
      continue;
    }
    const [, flag, inline] = /^([^=]*)(?:=([\s\S]*))?$/.exec(args[i]);
    if (flag === '--help' && inline === undefined) {
      options.help = true;
      continue;
    }
    if (flag !== '--env' && flag !== '--status') return { error: `Unknown option: ${cleanLine(flag)}` };
    const value = inline ?? (args[i + 1]?.startsWith('-') ? undefined : args[++i]);
    if (!value) return { error: `${flag} needs a value.` };
    if (flag === '--env' && !ENVIRONMENTS.includes(value)) return { error: '--env must be production, preview or development.' };
    options[flag.slice(2)] = value;
  }
  return { options, rest };
}

export async function runCli(args, {
  env = process.env,
  log = console.log,
  createStore = options => new PostgresSubmissionStore(options),
} = {}) {
  const fail = message => { log(message); return 1; };
  const { options, rest, error } = parseArgs(args);
  if (error) return fail(`${error}\n${USAGE}`);
  const [command, rawId] = rest;

  if ('help' in options || !command) return fail(USAGE);
  const status = options.status ?? 'pending';
  const id = /^[1-9]\d{0,15}$/.test(rawId ?? '') ? Number(rawId) : null;
  if (!['list', 'approve', 'reject', 'delete'].includes(command)) return fail(USAGE);
  if (command === 'list' && ![...STATUSES, 'all'].includes(status)) return fail(USAGE);
  if (command !== 'list' && id === null) return fail(`${command} needs a submission number.\n${USAGE}`);

  const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL;
  if (!databaseUrl) return fail(`Set DATABASE_URL first.\n${USAGE}`);

  try {
    // Default to production: a pulled env file carries VERCEL_ENV values that would mislead.
    const namespace = resolveVoteNamespace({ VOTE_NAMESPACE: options.env || env.VOTE_NAMESPACE || 'production' });
    const store = createStore({ databaseUrl, namespace });
    if (command === 'list') {
      const rows = await store.list({ status });
      log(rows.length
        ? `${rows.length} ${status === 'all' ? '' : `${status} `}submission(s) in ${namespace}. Treat links and text as untrusted.\n\n${rows.map(format).join('\n\n')}`
        : `No ${status === 'all' ? '' : `${status} `}submissions in ${namespace}.`);
      return 0;
    }
    const done = command === 'delete'
      ? await store.remove(id)
      : await store.setStatus(id, command === 'approve' ? 'approved' : 'rejected');
    if (!done) return fail(`No submission #${id} in ${namespace}.`);
    log(command === 'approve'
      ? `#${id} approved in ${namespace}. Nothing is published automatically: add it to data/remixes/ and open a PR.`
      : `#${id} ${command === 'delete' ? 'deleted' : 'rejected'} in ${namespace}.`);
    return 0;
  } catch (err) {
    const message = String(err?.message ?? err).split(databaseUrl).join('[database]').replace(/postgres(ql)?:\/\/\S+/gi, '[database]');
    return fail(`Failed: ${cleanLine(message)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
