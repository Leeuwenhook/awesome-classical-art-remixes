/**
 * Design-preview entries. Only loaded when DESIGN_FIXTURES=1 (see design/screenshots.mjs);
 * never part of the published collection. They exist so the three remix display modes can be
 * reviewed while the real collection only holds a link-only example.
 */
export const fixtureRemixes = [
  {
    id: 'fixture-self-hosted', artwork: 'mona-lisa', example: true, display: 'self-hosted', sourceType: 'self-generated',
    title: { en: 'Fixture: duotone study', zh: '预览样例：双色研究' },
    commentary: { en: 'Design-preview entry showing how a self-generated remix image sits beside the original.', zh: '设计预览样例，展示站内放图的二创与原作并排时的样子。' },
    creator: 'Design fixture', url: 'https://github.com/Leeuwenhook/awesome-classical-art-remixes', platform: 'GitHub',
    tags: ['ai-generated', 'example'], image: 'design-fixtures/mona-lisa-duotone.webp', rights: 'Design preview only', verified: '2026-12-05',
  },
  {
    id: 'fixture-embed', artwork: 'mona-lisa', example: true, display: 'embed', sourceType: 'collected',
    title: { en: 'Fixture: official platform embed', zh: '预览样例：平台官方嵌入' },
    commentary: { en: 'Design-preview entry showing the frame around an official X, Instagram or Reddit embed.', zh: '设计预览样例，展示 X、Instagram 或 Reddit 官方嵌入外面的框。' },
    creator: 'Design fixture', url: 'https://github.com/Leeuwenhook/awesome-classical-art-remixes', platform: 'Reddit',
    tags: ['ai-generated', 'example'], embedSrc: 'design-fixtures/embed.html', rights: 'Design preview only', verified: '2026-12-05',
  },
];
