import { loadData } from '../../scripts/data.mjs';
import { fixtureRemixes } from './fixtures.mjs';

export const repo = 'https://github.com/Leeuwenhook/awesome-classical-art-remixes';
export const issues = {
  submit: `${repo}/issues/new?template=submit-remix.yml`,
  takedown: `${repo}/issues/new?template=takedown.yml`,
  policy: `${repo}/blob/main/TAKEDOWN.md`,
};
export const base = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/`;
export const langs = ['en', 'zh'];

export const translator = lang => (en, zh) => (lang === 'zh' ? zh : en);

/** One colour block per room; every pair meets WCAG AA for the text drawn on it. */
const tones = [
  { bg: '#C8321A', fg: '#FFFFFF' },
  { bg: '#DDEB3A', fg: '#141311' },
  { bg: '#2335C9', fg: '#FFFFFF' },
  { bg: '#F2B8C6', fg: '#141311' },
  { bg: '#141311', fg: '#F3EFE7' },
  { bg: '#E7A33E', fg: '#141311' },
  { bg: '#0E5B43', fg: '#FFFFFF' },
  { bg: '#B9B3F0', fg: '#141311' },
  { bg: '#F05A28', fg: '#141311' },
];
export const tone = i => tones[i % tones.length];
export const toneStyle = i => `--tone:${tone(i).bg};--on-tone:${tone(i).fg}`;

const tagNames = {
  'ai-generated': ['AI-generated', 'AI 生成'],
  'human-made': ['Human-made', '人类创作'],
  example: ['Example', '示例'],
};
export const tagLabel = (tag, lang) => (tagNames[tag] ? tagNames[tag][lang === 'zh' ? 1 : 0] : tag);

export const pad = n => String(n).padStart(2, '0');

let cache;
/** Site data. DESIGN_FIXTURES=1 adds clearly marked preview entries for design screenshots only. */
export function gallery() {
  if (cache) return cache;
  const { artworks, remixes } = loadData();
  const all = process.env.DESIGN_FIXTURES === '1' ? [...remixes, ...fixtureRemixes] : remixes;
  const rooms = artworks.map((art, i) => ({ ...art, index: i, number: pad(i + 1), remixes: all.filter(r => r.artwork === art.id) }));
  cache = { rooms, remixes: all, tags: [...new Set(all.flatMap(r => r.tags))].sort() };
  return cache;
}
