import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * Reads data/remixes/*.yaml and excludes placeholder entries marked `example: true`.
 */
export function loadValidRemixIds({ dir = defaultRemixesDir(), useCache = true } = {}) {
  const resolved = resolve(dir);
  if (useCache && cache.has(resolved)) return cache.get(resolved);
  const ids = new Set();
  const files = readdirSync(resolved).filter(name => name.endsWith('.yaml'));
  for (const file of files) {
    const content = readFileSync(join(resolved, file), 'utf8');
    if (/^\s*example:\s*true\b/m.test(content)) continue;
    ids.add(file.slice(0, -5));
  }
  if (useCache) cache.set(resolved, ids);
  return ids;
}
