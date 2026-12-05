import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { loadData } from './data.mjs';

const exec = promisify(execFile);
const cache = '.cache/remix-images';
const output = 'public/remix-images';
await rm(output, { recursive: true, force: true });
await Promise.all(['full', 'thumb'].map(dir => mkdir(`${output}/${dir}`, { recursive: true })));
await mkdir(cache, { recursive: true });
const { remixes } = loadData();
const entries = remixes.filter(r => r.sourceType === 'collected' && r.image_source_url);
if (entries.length) {
  try { await exec('curl', ['--version']); }
  catch { throw new Error('curl is required to download collected remix images'); }
}
const failed = [];
async function prepare(r) {
  const key = createHash('sha256').update(r.image_source_url).digest('hex');
  const cached = `${cache}/${key}`;
  try {
    let input;
    try { input = await readFile(cached); await sharp(input).metadata(); }
    catch {
      const temp = `${cached}.${r.id}.tmp`;
      try {
        await exec('curl', ['--fail', '--location', '--silent', '--show-error', '--max-time', '30', '--max-filesize', '25000000', '--user-agent', 'ClassicalArtRemixes/1.0 (GitHub Pages image builder)', '--output', temp, r.image_source_url]);
        input = await readFile(temp);
        await sharp(input, { limitInputPixels: 100000000 }).metadata();
        await writeFile(cached, input);
      } finally { await rm(temp, { force: true }); }
    }
    await Promise.all([
      sharp(input, { limitInputPixels: 100000000 }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toFile(`${output}/full/${r.id}.webp`),
      sharp(input, { limitInputPixels: 100000000 }).rotate().resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 76 }).toFile(`${output}/thumb/${r.id}.webp`),
    ]);
  } catch (error) {
    await Promise.all([rm(`${output}/full/${r.id}.webp`, { force: true }), rm(`${output}/thumb/${r.id}.webp`, { force: true }), rm(cached, { force: true })]);
    failed.push(`${r.id}: ${error.message.split('\n')[0]}`);
  }
}
let next = 0;
await Promise.all(Array.from({ length: Math.min(5, entries.length) }, async () => {
  while (next < entries.length) await prepare(entries[next++]);
}));
console.log(`Remix images: ${entries.length - failed.length} prepared; ${failed.length} failed; ${remixes.filter(r => r.sourceType === 'collected' && !r.image_source_url).length} have no source.`);
if (failed.length) console.warn(`Image downloads failed; using original-post links:\n${failed.join('\n')}`);
