import { randomBytes } from 'node:crypto';
import { defineConfig } from 'astro/config';
import { loadValidRemixIds } from './src/lib/remix-ids.mjs';
import { createVoteHandler } from './src/lib/vote-api.mjs';
import { MemoryVoteStore, PostgresVoteStore, resolveVoteNamespace } from './src/lib/vote-store.mjs';

function localVotesApiPlugin() {
  let handler = null;
  const getHandler = () => {
    if (handler) return handler;
    const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    const secret = process.env.VOTE_SECRET || randomBytes(32).toString('hex');
    const store = databaseUrl
      ? new PostgresVoteStore({ databaseUrl, namespace: resolveVoteNamespace(process.env) })
      : new MemoryVoteStore({ namespace: 'development' });
    handler = createVoteHandler({ store, validIds: loadValidRemixIds(), secret, isSecure: false });
    return handler;
  };
  const mount = server => {
    server.middlewares.use((req, res, next) => {
      const path = (req.url || '').split('?')[0];
      if (path !== '/api/votes' && path !== '/api/votes/') return next();
      getHandler()(req, res);
    });
  };
  return {
    name: 'local-votes-api',
    configureServer: mount,
    configurePreviewServer: mount,
  };
}

export default defineConfig({
  site: 'https://remixmuseum.vercel.app',
  vite: {
    plugins: [localVotesApiPlugin()],
  },
});
