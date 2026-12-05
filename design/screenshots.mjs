// Design review screenshots for PR descriptions.
// Usage: PLAYWRIGHT_CORE=/path/to/playwright-core CHROME=/path/to/chrome node design/screenshots.mjs <outDir>
// Builds the site with DESIGN_FIXTURES=1 (adds two clearly marked preview remixes to the Mona Lisa
// room so all three display modes are visible), writes the fixture assets into dist, serves dist
// at the Pages base path, and captures desktop + phone shots in both languages.
import { execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import sharp from 'sharp';

const out = process.argv[2] ?? 'design/screens';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
execSync('npx astro build', { stdio: 'inherit', env: { ...process.env, DESIGN_FIXTURES: '1' } });

mkdirSync('dist/design-fixtures', { recursive: true });
await sharp('public/art/mona-lisa.webp').modulate({ saturation: 0 }).linear(1.5, -40).tint('#C8321A').webp({ quality: 80 }).toFile('dist/design-fixtures/mona-lisa-duotone.webp');
writeFileSync('dist/design-fixtures/embed.html', `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font:15px system-ui,sans-serif;color:#1c1c1c;background:#fff}
.p{padding:16px}.h{display:flex;gap:10px;align-items:center}.a{width:40px;height:40px;border-radius:50%;background:#ddd}
.b{height:300px;margin:14px 0;background:repeating-linear-gradient(45deg,#eee 0 12px,#f6f6f6 12px 24px);display:grid;place-items:center;color:#555}
</style><div class="p"><div class="h"><div class="a"></div><div><b>Platform embed placeholder</b><br><small>The official post renders here</small></div></div>
<div class="b">Embedded post</div><small>♡ 0 · Reply · Share</small></div>`);

const base = '/awesome-classical-art-remixes';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!path.startsWith(base)) { res.writeHead(404).end(); return; }
  let file = join('dist', path.slice(base.length));
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
}).listen(4329);

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const shots = [
  ['home', '/'],
  ['room', '/great-wave/'],
  ['compare', '/mona-lisa/'],
];
for (const [device, viewport, scale] of [['desktop', { width: 1440, height: 900 }, 1], ['mobile', { width: 390, height: 844 }, 2]]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale, reducedMotion: 'reduce' });
  for (const lang of ['zh', 'en']) {
    for (const [name, path] of shots) {
      await page.goto(`http://localhost:4329${base}/${lang}${path}`, { waitUntil: 'load' });
      await page.evaluate(async () => {
        await document.fonts.ready;
        document.querySelectorAll('img[loading=lazy], iframe[loading=lazy]').forEach(el => { el.loading = 'eager'; });
        await Promise.race([Promise.all([...document.images].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; }))), new Promise(r => setTimeout(r, 15000))]);
        await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
        for (let y = 0; y < document.body.scrollHeight; y += innerHeight) { scrollTo(0, y); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 60))); }
        scrollTo(0, 0);
      });
      await page.waitForTimeout(1500);
      const file = `${out}/${name}-${lang}-${device}.png`; // converted to JPEG for the PR
      if (name === 'compare') await page.screenshot({ path: file, fullPage: true, clip: await page.evaluate(() => { const r = document.querySelector('.hang').getBoundingClientRect(); return { x: 0, y: r.top + scrollY, width: innerWidth, height: r.height }; }) });
      else await page.screenshot({ path: file, fullPage: true });
      console.log(file);
    }
  }
  await page.close();
}
await browser.close();
server.close();
execSync('npx astro build', { stdio: 'ignore' });
