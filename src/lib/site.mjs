import sharp from 'sharp';
import { loadData } from '../../scripts/data.mjs';

export const repo = 'https://github.com/Leeuwenhook/awesome-classical-art-remixes';
export const base = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/`;
export const issue = template => `${repo}/issues/new?template=${template}.yml`;
export const THUMB_WIDTH = 720;

let cached;
/** Data plus build-time image dimensions, read once per build. */
export async function gallery() {
  if (cached) return cached;
  const { artworks, remixes } = loadData();
  const sizes = await Promise.all(artworks.map(a => sharp(`public/${a.image}`).metadata()));
  const rooms = artworks.map((a, i) => {
    const works = remixes.filter(r => r.artwork === a.id);
    const { width, height } = sizes[i];
    return {
      ...a,
      index: i,
      number: String(i + 1).padStart(2, '0'),
      width,
      height,
      src: `${base}${a.image}`,
      srcset: `${base}thumbs/${a.id}.webp ${Math.min(THUMB_WIDTH, width)}w, ${base}${a.image} ${width}w`,
      remixes: works,
      tags: [...new Set(works.flatMap(r => r.tags))].sort(),
    };
  });
  cached = { rooms, remixes, tags: [...new Set(remixes.flatMap(r => r.tags))].sort() };
  return cached;
}

/** Bilingual string picker. */
export const translator = lang => (en, zh) => (lang === 'zh' ? zh : en);

const tagNames = {
  'ai-generated': ['AI-generated', 'AI 生成'],
  'human-made': ['Human-made', '人类创作'],
  example: ['Example', '示例'],
};
export const tagLabel = (tag, lang) => (tagNames[tag] ? tagNames[tag][lang === 'zh' ? 1 : 0] : tag);
