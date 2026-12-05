import { readFileSync, writeFileSync } from 'node:fs';
import { loadData } from './data.mjs';

const { artworks, remixes } = loadData();
const start = '<!-- curated:start -->';
const end = '<!-- curated:end -->';
const readme = readFileSync('README.md', 'utf8');
if (readme.split(start).length !== 2 || readme.split(end).length !== 2 || readme.indexOf(start) > readme.indexOf(end)) throw new Error('README markers are missing or duplicated');
const escapeText = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_{}\[\]()#+.!|~-]/g, '\\$&');
const lines = remixes.map(r => {
  const artwork = artworks.find(a => a.id === r.artwork);
  return `- **${escapeText(r.title.en)} / ${escapeText(r.title.zh)}**${r.example ? ' (Example / 示例)' : ''} — ${escapeText(artwork.title.en)} / ${escapeText(artwork.title.zh)} · ${escapeText(r.creator)} · ${r.tags.join(', ')} · [${escapeText(r.platform)}](<${r.url.replace(/>/g, '%3E')}>)<br>\n  ${escapeText(r.commentary.en)} / ${escapeText(r.commentary.zh)}`;
});
const section = `${start}\n${lines.join('\n') || 'No entries yet. / 暂无条目。'}\n${end}`;
const result = readme.slice(0, readme.indexOf(start)) + section + readme.slice(readme.indexOf(end) + end.length);
if (process.argv.includes('--check')) {
  if (result !== readme) { console.error('README curated section is out of date; run npm run readme'); process.exitCode = 1; }
} else writeFileSync('README.md', result);
