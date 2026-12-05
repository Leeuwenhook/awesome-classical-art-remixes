import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { imageSourceKey } from '../../scripts/data.mjs';

export const repo = 'https://github.com/Leeuwenhook/awesome-classical-art-remixes';
export const base = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/`;
export const langs = ['en', 'zh'];
export const thumbWidths = [480, 800];

export const t = (lang, en, zh) => (lang === 'zh' ? zh : en);
export const href = (lang, path = '') => `${base}${lang}/${path}`;

const ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function roman(n) {
  let out = '';
  for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v; }
  return out;
}
const CN = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
export const cnNumber = n => (n <= 10 ? CN[n] : n < 20 ? `十${CN[n - 10]}` : `${CN[Math.floor(n / 10)]}十${n % 10 ? CN[n % 10] : ''}`);
export const roomName = (lang, i) => t(lang, `Room ${roman(i + 1)}`, `第${cnNumber(i + 1)}展厅`);

const TAGS = {
  'ai-generated': ['AI-generated', 'AI 生成'],
  'human-made': ['Human-made', '人工创作'],
  unknown: ['Unknown', '创作方式未知'],
  example: ['Example', '示例'],
};
export const tagLabel = (lang, tag) => (TAGS[tag] ? t(lang, ...TAGS[tag]) : tag.replace(/-/g, ' '));

const sizes = new Map();
export async function imageSize(path) {
  if (!sizes.has(path)) {
    const { width, height } = await sharp(`public/${path}`).metadata();
    sizes.set(path, { width, height });
  }
  return sizes.get(path);
}

/** Responsive attributes for a local artwork image (art/<name>.webp). */
export async function localImage(path) {
  const { width, height } = await imageSize(path);
  const name = path.replace(/^art\//, '').replace(/\.webp$/, '');
  const src = `${base}${path}`;
  const srcset = [...thumbWidths.filter(w => w < width).map(w => `${base}thumbs/${w}/${name}.webp ${w}w`), `${src} ${width}w`].join(', ');
  return { src, srcset, width, height };
}

export const embedHeight = platform => ({ X: 560, Instagram: 680, Reddit: 520 }[platform] ?? 520);

export function collectedImage(r) {
  if (r.sourceType !== 'collected' || !r.image_source_url) return null;
  const name = `${r.id}-${imageSourceKey(r.image_source_url)}.webp`;
  if (!existsSync(`public/remix-images/full/${name}`) || !existsSync(`public/remix-images/thumb/${name}`)) return null;
  return { src: `${base}remix-images/full/${name}`, thumb: `${base}remix-images/thumb/${name}` };
}
