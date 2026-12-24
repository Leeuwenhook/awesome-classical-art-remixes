import { loadCollection } from '../src/lib/collection.mjs';
import { createSubmissionHandler } from '../src/lib/submission-api.mjs';
import { PostgresSubmissionStore } from '../src/lib/submission-store.mjs';
import { PostgresVoteStore, resolveVoteNamespace } from '../src/lib/vote-store.mjs';

let cachedHandler = null;

function getHandler() {
  if (cachedHandler) return cachedHandler;
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const namespace = resolveVoteNamespace(process.env);
  cachedHandler = createSubmissionHandler({
    store: databaseUrl ? new PostgresSubmissionStore({ databaseUrl, namespace }) : null,
    // Rate limits share the voting table and its expiry.
    limiter: databaseUrl ? new PostgresVoteStore({ databaseUrl, namespace }) : null,
    collection: loadCollection(),
    secret: process.env.VOTE_SECRET,
  });
  return cachedHandler;
}

export default async function handler(req, res) {
  return getHandler()(req, res);
}
