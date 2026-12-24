import { loadValidRemixIds } from '../src/lib/remix-ids.mjs';
import { createVoteHandler } from '../src/lib/vote-api.mjs';
import { PostgresVoteStore, resolveVoteNamespace } from '../src/lib/vote-store.mjs';

let cachedHandler = null;

function getHandler() {
  if (cachedHandler) return cachedHandler;
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const secret = process.env.VOTE_SECRET;
  const validIds = loadValidRemixIds();
  const store = databaseUrl
    ? new PostgresVoteStore({ databaseUrl, namespace: resolveVoteNamespace(process.env) })
    : null;
  cachedHandler = createVoteHandler({ store, validIds, secret });
  return cachedHandler;
}

export default async function handler(req, res) {
  return getHandler()(req, res);
}
