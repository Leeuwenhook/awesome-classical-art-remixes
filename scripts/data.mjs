import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';

const text = z.string().trim().min(1);
const bilingual = z.object({ en: text, zh: text }).strict();
const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const url = z.string().url().regex(/^https?:\/\//i);
const date = z.string().date();
const artworkSchema = z.object({ id, title: bilingual, artist: bilingual, year: text, collection: bilingual, image: z.string().regex(/^art\/[a-z0-9-]+\.webp$/), source: url, rights: text, verified: date }).strict();
export const remixSchema = z.object({ id, artwork: id, title: bilingual, commentary: bilingual, creator: text, creatorProfile: url.optional(), postedAt: z.union([date, z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]).optional(), url, platform: text, sourceType: z.enum(['collected', 'self-generated']), tags: z.array(id).min(1).refine(tags => ['ai-generated', 'human-made', 'unknown'].filter(kind => tags.includes(kind)).length === 1, 'Choose exactly one of ai-generated, human-made or unknown'), kind_evidence: text.optional(), display: z.enum(['self-hosted', 'embed', 'link-only']), image_source_url: url.refine(v => v.startsWith('https://'), 'Image source must use HTTPS').optional(), image: z.string().optional(), permission: z.object({ evidence: url, date }).strict().optional(), license: z.object({ name: text, url }).strict().optional(), rights: text, verified: date, example: z.boolean().default(false) }).strict().superRefine((entry, ctx) => {
  const issue = message => ctx.addIssue({ code: 'custom', message });
  if (entry.image_source_url && entry.sourceType !== 'collected') issue('Image sources are only valid for collected entries');
  if (entry.tags.includes('human-made') && (!entry.permission || entry.display !== 'self-hosted')) issue('Human-made entries require recorded public reuse permission and an image');
  if (entry.sourceType === 'self-generated' && !entry.tags.includes('ai-generated')) issue('Self-generated entries must be AI-generated');
  if (entry.sourceType === 'self-generated' && entry.display !== 'self-hosted') issue('Self-generated entries require a local image');
  if (entry.display === 'self-hosted') {
    if (!entry.image && !(entry.sourceType === 'collected' && entry.image_source_url)) issue('An image is required');
    else if (entry.image && entry.sourceType === 'self-generated' && (!/^art\/[a-z0-9-]+\.webp$/.test(entry.image) || !existsSync(`public/${entry.image}`))) issue('Self-generated images must be local WebP files in public/art');
    else if (entry.image && entry.sourceType === 'collected' && !z.string().url().refine(v => v.startsWith('https://')).safeParse(entry.image).success) issue('Collected images must use an HTTPS URL outside the repository');
  } else if (entry.image) issue('Image is only valid for self-hosted display');
  if (entry.display === 'embed' && !embedUrl(entry.url, entry.platform)) issue('Embed requires a supported X, Instagram, or Reddit post URL');
});

export function embedUrl(post, platform) {
  let u;
  try { u = new URL(post); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (platform === 'X' && ['x.com', 'twitter.com'].includes(host)) {
    const match = u.pathname.match(/^\/(?:\w+|i\/web)\/status\/(\d+)\/?$/);
    if (match) return `https://platform.twitter.com/embed/Tweet.html?id=${match[1]}`;
  }
  if (platform === 'Instagram' && host === 'instagram.com') {
    const match = u.pathname.match(/^\/(p|reel)\/([\w-]+)\/?$/);
    if (match) return `https://www.instagram.com/${match[1]}/${match[2]}/embed/`;
  }
  if (platform === 'Reddit' && ['reddit.com', 'old.reddit.com'].includes(host)) {
    const match = u.pathname.match(/^\/r\/(\w+)\/comments\/([a-z0-9]+)(?:\/[^/]*)?\/?$/i);
    if (match) return `https://www.redditmedia.com/r/${match[1]}/comments/${match[2]}/?ref_source=embed&ref=share&embed=true`;
  }
  return null;
}

export function loadData() {
  const artworks = z.array(artworkSchema).min(1).parse(parse(readFileSync('data/artworks.yaml', 'utf8')));
  const files = readdirSync('data/remixes').filter(name => name.endsWith('.yaml')).sort();
  const remixes = files.map(name => {
    const item = remixSchema.parse(parse(readFileSync(`data/remixes/${name}`, 'utf8')));
    if (name !== `${item.id}.yaml`) throw new Error(`Filename does not match ID: ${name}`);
    return item;
  });
  for (const [label, items] of [['artwork', artworks], ['remix', remixes]]) {
    if (new Set(items.map(item => item.id)).size !== items.length) throw new Error(`Duplicate ${label} ID`);
  }
  for (const artwork of artworks) if (!existsSync(`public/${artwork.image}`)) throw new Error(`Missing image: ${artwork.image}`);
  for (const remix of remixes) if (!artworks.some(a => a.id === remix.artwork)) throw new Error(`Unknown artwork: ${remix.artwork}`);
  return { artworks, remixes };
}

export const imageSourceKey = url => createHash('sha256').update(url).digest('hex');
