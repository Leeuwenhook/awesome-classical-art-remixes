// Design-review fixtures. Used only by dev-server routes (never built for production)
// so all three remix display types can be previewed before real entries exist.
import { base } from './site.mjs';

const common = { artwork: 'mona-lisa', creator: 'Specimen curator', rights: 'Design specimen only; not a real work.', verified: '2026-12-05', example: true };
export const specimenRemixes = [
  { ...common, id: 'specimen-image', title: { en: 'Mona Lisa in Viridian (specimen)', zh: '翠绿蒙娜丽莎（样张）' }, commentary: { en: 'A stand-in image showing how a self-hosted remix hangs in an ebony frame beside the gilt original.', zh: '替身图片，用来展示站内图片二创如何装在乌木画框里，与金框原作并列。' }, url: 'https://github.com/Leeuwenhook/awesome-classical-art-remixes', platform: 'GitHub', sourceType: 'collected', tags: ['ai-generated', 'colour-study', 'example'], display: 'self-hosted', image: `${base}specimen/remix.webp` },
  { ...common, id: 'specimen-embed', title: { en: 'A thread of smiles (specimen)', zh: '一串微笑（样张）' }, commentary: { en: 'Official platform embeds sit inside a glass vitrine with the platform named on its caption rail.', zh: '平台官方嵌入放在玻璃展柜中，展柜横栏标明来源平台。' }, url: 'https://x.com/example/status/1', platform: 'X', sourceType: 'collected', tags: ['ai-generated', 'example', 'meme'], display: 'embed' },
  { ...common, id: 'specimen-link', title: { en: 'Gioconda, after hours (specimen)', zh: '闭馆后的乔康达（样张）' }, commentary: { en: 'When a work cannot be reproduced, a printed placard points visitors to where it hangs.', zh: '无法转载的作品，用一块印刷展牌引导观众前往原处观看。' }, url: 'https://github.com/Leeuwenhook/awesome-classical-art-remixes', platform: 'Instagram', sourceType: 'collected', tags: ['ai-generated', 'example'], display: 'link-only' },
];

export const embedSrcdoc = `<!doctype html><style>body{margin:0;font:15px/1.45 system-ui,sans-serif;color:#0f1419;background:#fff;display:grid;place-items:center;height:100vh}div{width:80%;border:1px solid #cfd9de;border-radius:14px;padding:18px}b{display:block}small{color:#536471}i{display:block;height:220px;margin:12px 0;border-radius:12px;background:linear-gradient(135deg,#4a6b4f,#c8b27c)}</style><div><b>Example creator</b><small>@example · Official X embed renders here</small><i></i><small>♥ 1.2K · ↻ 340</small></div>`;
