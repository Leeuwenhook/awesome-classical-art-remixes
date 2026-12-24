import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { postKey } from './submission-rules.mjs';

let cached = null;

function defaultDataDir() {
  const fromCwd = resolve(process.cwd(), 'data');
  if (existsSync(fromCwd)) return fromCwd;
  return fileURLToPath(new URL('../../data', import.meta.url));
}

/** The halls on offer and the posts already on show (placeholder examples excluded). */
export function loadCollection({ dir = defaultDataDir() } = {}) {
  if (cached?.dir === dir) return cached.collection;
  const artworkIds = new Set(parse(readFileSync(join(dir, 'artworks.yaml'), 'utf8')).map(a => a.id));
  const posts = new Map();
  for (const file of readdirSync(join(dir, 'remixes')).filter(name => name.endsWith('.yaml')).sort()) {
    const remix = parse(readFileSync(join(dir, 'remixes', file), 'utf8'));
    if (remix?.example === true || !remix?.url) continue;
    posts.set(postKey(remix.url), { id: remix.id, artwork: remix.artwork });
  }
  const collection = { artworkIds, posts };
  cached = { dir, collection };
  return collection;
}
