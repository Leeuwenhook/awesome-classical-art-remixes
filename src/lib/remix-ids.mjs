import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const cache = new Map();

function defaultRemixesDir() {
  const fromCwd = resolve(process.cwd(), 'data/remixes');
  if (existsSync(fromCwd)) return fromCwd;
  const fromModule = fileURLToPath(new URL('../../data/remixes', import.meta.url));
  if (existsSync(fromModule)) return fromModule;
  return fromCwd;
}

/**
 * Return the Set of real, votable remix IDs in the curated collection.
 * Parses each data/remixes/*.yaml entry with the same YAML parser used by scripts/data.mjs
 * and excludes placeholder entries whose top-level `example` flag is true.
 */
export function loadValidRemixIds({ dir = defaultRemixesDir(), useCache = true } = {}) {
  const resolved = resolve(dir);
  if (useCache && cache.has(resolved)) return cache.get(resolved);
  const ids = new Set();
  const files = readdirSync(resolved).filter(name => name.endsWith('.yaml'));
  for (const file of files) {
    const doc = parse(readFileSync(join(resolved, file), 'utf8'));
    if (doc?.example === true) continue;
    const id = typeof doc?.id === 'string' && doc.id.trim() ? doc.id.trim() : file.slice(0, -5);
    ids.add(id);
  }
  if (useCache) cache.set(resolved, ids);
  return ids;
}
