import { existsSync, readFileSync } from 'node:fs';
import { imageSourceKey, loadData } from './data.mjs';

const site = 'https://remixmuseum.vercel.app';
const base = '/';
const originBase = `${site}${base}`;
const { artworks, remixes } = loadData();

function hasLocalPreview(r) {
  if (r.example) return false;
  if (r.sourceType === 'collected' && r.image_source_url) {
    const name = `${r.id}-${imageSourceKey(r.image_source_url)}.webp`;
    return existsSync(`public/remix-images/full/${name}`) && existsSync(`public/remix-images/thumb/${name}`);
  }
  return r.sourceType === 'self-generated' && r.display === 'self-hosted' && Boolean(r.image);
}

const hasEligiblePreview = remixes.some(hasLocalPreview);

function metaContent(html, attr, name) {
  const re = new RegExp(`<meta\\s+${attr}="${name}"\\s+content="([^"]+)"`, 'i');
  const match = html.match(re);
  if (!match) throw new Error(`Missing <meta ${attr}="${name}">`);
  return match[1];
}

function checkSocialMeta(file, html, lang) {
  for (const prop of ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:url', 'og:image', 'og:locale']) {
    metaContent(html, 'property', prop);
  }
  for (const name of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) {
    metaContent(html, 'name', name);
  }
  const locale = metaContent(html, 'property', 'og:locale');
  const expectedLocale = lang === 'zh' ? 'zh_CN' : 'en_US';
  if (locale !== expectedLocale) throw new Error(`${file}: expected og:locale ${expectedLocale}, got ${locale}`);

  const card = metaContent(html, 'name', 'twitter:card');
  if (card !== 'summary_large_image') throw new Error(`${file}: expected twitter:card summary_large_image, got ${card}`);

  const ogUrl = metaContent(html, 'property', 'og:url');
  if (!ogUrl.startsWith(originBase)) throw new Error(`${file}: og:url is not absolute under ${originBase}: ${ogUrl}`);

  for (const [attr, key] of [['property', 'og:image'], ['name', 'twitter:image']]) {
    const imgUrl = metaContent(html, attr, key);
    if (!imgUrl.startsWith(originBase)) throw new Error(`${file}: ${key} is not absolute under ${originBase}: ${imgUrl}`);
    const rel = imgUrl.slice(originBase.length);
    if (!existsSync(`dist/${rel}`)) throw new Error(`${file}: ${key} target does not exist in dist/: ${rel}`);
  }
}

function checkAnalytics(file, html) {
  if (!html.includes('<vercel-analytics')) throw new Error(`${file}: missing <vercel-analytics> element`);
  if (!html.includes('/_vercel/insights/script.js')) throw new Error(`${file}: missing Vercel Web Analytics script`);
}

if (!existsSync('dist/og-cover.jpg')) throw new Error('Missing generated dist/og-cover.jpg');

for (const lang of ['en', 'zh']) {
  const homeFile = `dist/${lang}/index.html`;
  const html = readFileSync(homeFile, 'utf8');
  for (const path of [...artworks.map(a => `${base}${a.image}`), `${base}en/`, `${base}zh/`]) {
    if (!html.includes(`"${path}"`)) throw new Error(`Missing ${path} in ${lang} page`);
  }
  checkSocialMeta(homeFile, html, lang);
  checkAnalytics(homeFile, html);
  if (html.includes('data-vote-work=')) {
    throw new Error(`Unexpected vote control on homepage ${homeFile}`);
  }
  const hasRandomButton = /<a\b[^>]*\bdata-random-work\b/.test(html);
  const hasRandomList = /<script\b[^>]*\bid="random-work-urls"/.test(html);
  if (hasEligiblePreview && (!hasRandomButton || !hasRandomList)) {
    throw new Error(`Missing random work button or URL list in ${homeFile}`);
  }
  if (!hasEligiblePreview && (hasRandomButton || hasRandomList)) {
    throw new Error(`Unexpected random work controls in ${homeFile} with no eligible previews`);
  }

  const submitFile = `dist/${lang}/submit/index.html`;
  const submitHtml = readFileSync(submitFile, 'utf8');
  checkSocialMeta(submitFile, submitHtml, lang);
  checkAnalytics(submitFile, submitHtml);
  if (!submitHtml.includes('id="submit-form"')) throw new Error(`Missing submission form in ${submitFile}`);
  // The service desk invites a recommendation, so it is left off the page where one is being made.
  if (submitHtml.includes('class="shell callout"')) throw new Error(`Unexpected service desk in ${submitFile}`);
  if (!html.includes('class="shell callout"')) throw new Error(`Missing service desk in ${homeFile}`);
  if (!submitHtml.includes('template=takedown.yml')) throw new Error(`Missing footer removal link in ${submitFile}`);
  for (const a of artworks) {
    if (!submitHtml.includes(`value="${a.id}"`)) throw new Error(`Missing ${a.id} choice in ${submitFile}`);
  }
  // Recommending a remix stays on the site.
  if (!html.includes(`href="${base}${lang}/submit/"`)) throw new Error(`Missing link to the submission page in ${homeFile}`);
  if (html.includes('template=submit-remix.yml')) throw new Error(`Submission link still leaves the site in ${homeFile}`);

  for (const a of artworks) {
    const hallFile = `dist/${lang}/hall/${a.id}/index.html`;
    const hallHtml = readFileSync(hallFile, 'utf8');
    checkSocialMeta(hallFile, hallHtml, lang);
    checkAnalytics(hallFile, hallHtml);
    const hallRemixes = remixes.filter(r => r.artwork === a.id && !r.example);
    if (hallRemixes.length > 0 && !hallHtml.includes(`data-vote-work="${hallRemixes[0].id}"`)) {
      throw new Error(`Missing compact vote widget in ${hallFile}`);
    }
    if (hallHtml.includes('© the creator') || hallHtml.includes('© 原作者')) {
      throw new Error(`Unexpected card copyright span in ${hallFile}`);
    }
  }
  for (const r of remixes) {
    const workFile = `dist/${lang}/hall/${r.artwork}/work/${r.id}/index.html`;
    const workHtml = readFileSync(workFile, 'utf8');
    checkSocialMeta(workFile, workHtml, lang);
    checkAnalytics(workFile, workHtml);
    if (!r.example && !workHtml.includes(`data-vote-work="${r.id}"`)) {
      throw new Error(`Missing detail vote widget in ${workFile}`);
    }
    if (
      /<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?(AggregateRating|ratingValue|ratingCount)[\s\S]*?<\/script>/i.test(workHtml)
      || /\bitemtype=["']https?:\/\/schema\.org\/(?:Aggregate)?Rating\b/i.test(workHtml)
      || /\bitemprop=["'](?:ratingValue|ratingCount|aggregateRating)["']/i.test(workHtml)
    ) {
      throw new Error(`Unexpected schema.org rating markup in ${workFile}`);
    }
    const compareFile = `dist/${lang}/hall/${r.artwork}/compare/${r.id}/index.html`;
    checkAnalytics(compareFile, readFileSync(compareFile, 'utf8'));
  }
}

const redirect = readFileSync('dist/index.html', 'utf8');
if (redirect.includes('content="2;')) throw new Error('Root redirect still has a 2-second refresh delay');
if (!redirect.includes(`content="0;url=${base}en/"`)) throw new Error('Root redirect misses 0-second noscript refresh');
if (!redirect.includes('location.replace')) throw new Error('Root redirect misses immediate location.replace script');
if (!redirect.includes(`${base}en/`) || !redirect.includes(`${base}zh/`)) {
  throw new Error('Root redirect misses en/ or zh/ path');
}

console.log('Built image, language, redirect, and social meta checks passed.');
