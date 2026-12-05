import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remixSchema, embedUrl } from './data.mjs';

const example = { id: 'fixture', artwork: 'kiss', title: { en: 'Title', zh: '标题' }, commentary: { en: 'Note', zh: '短评' }, creator: 'Artist', url: 'https://example.org/post', platform: 'Example', sourceType: 'collected', tags: ['unknown'], display: 'link-only', rights: 'No permission', verified: '2026-12-05' };
test('unknown creation method remains valid without claiming AI or human authorship', () => {
  assert.equal(remixSchema.safeParse(example).success, true);
  assert.equal(remixSchema.safeParse({ ...example, tags: ['unknown', 'ai-generated'] }).success, false);
  assert.equal(remixSchema.safeParse({ ...example, sourceType: 'self-generated' }).success, false);
  assert.equal(remixSchema.safeParse({ ...example, sourceType: 'self-generated', tags: ['ai-generated'] }).success, false);
  assert.equal(remixSchema.safeParse({ ...example, url: 'not-a-url', display: 'embed' }).success, false);
});
test('human work requires permission and a displayed image', () => {
  const human = { ...example, tags: ['human-made'], example: false };
  assert.equal(remixSchema.safeParse(human).success, false);
  const permitted = { ...human, display: 'self-hosted', image: 'https://example.org/image.webp', permission: { evidence: 'https://example.org/permission', date: '2026-12-05' } };
  assert.equal(remixSchema.safeParse(permitted).success, true);
  assert.equal(remixSchema.safeParse({ ...permitted, image: undefined, image_source_url: 'https://example.org/image.jpg' }).success, true);
  assert.equal(remixSchema.safeParse({ ...permitted, permission: undefined }).success, false);
});
test('official embeds accept only supported post URLs', () => {
  assert.equal(embedUrl('https://x.com/artist/status/123', 'X'), 'https://platform.twitter.com/embed/Tweet.html?id=123');
  assert.equal(embedUrl('https://x.com/i/web/status/123', 'X'), 'https://platform.twitter.com/embed/Tweet.html?id=123');
  assert.match(embedUrl('https://www.instagram.com/p/ABC/', 'Instagram'), /^https:\/\/www\.instagram\.com\/p\/ABC\/embed\//);
  assert.match(embedUrl('https://www.reddit.com/r/art/comments/abc/title/', 'Reddit'), /^https:\/\/www\.redditmedia\.com\/r\/art\/comments\/abc\//);
  assert.equal(embedUrl('https://evil.example/status/123', 'X'), null);
});

test('collected image sources require HTTPS and collected authorship', () => {
  assert.equal(remixSchema.safeParse({ ...example, image_source_url: 'https://example.org/image.jpg' }).success, true);
  assert.equal(remixSchema.safeParse({ ...example, image_source_url: 'http://example.org/image.jpg' }).success, false);
});
