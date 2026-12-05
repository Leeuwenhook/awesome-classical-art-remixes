import { readFileSync } from 'node:fs';
import { loadData } from './data.mjs';

const base = '/awesome-classical-art-remixes/';
const { artworks } = loadData();
for (const lang of ['en', 'zh']) {
  const html = readFileSync(`dist/${lang}/index.html`, 'utf8');
  for (const path of [...artworks.map(a => `${base}${a.image}`), `${base}en/`, `${base}zh/`]) {
    if (!html.includes(`"${path}"`)) throw new Error(`Missing ${path} in ${lang} page`);
  }
}
const redirect = readFileSync('dist/index.html', 'utf8');
if (!redirect.includes(`${base}en/`)) throw new Error('Root redirect misses the repository base path');
console.log('Built image and language paths use the Pages base.');
