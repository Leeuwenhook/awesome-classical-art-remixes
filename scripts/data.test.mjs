import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { readFileSync } from 'node:fs';
import { remixSchema, embedUrl } from './data.mjs';

const example = parse(readFileSync('data/remixes/example.yaml', 'utf8'));
test('human work requires permission and a displayed image', () => {
  const human = { ...example, tags: ['human-made'], example: false };
  assert.equal(remixSchema.safeParse(human).success, false);
  const permitted = { ...human, display: 'self-hosted', image: 'https://example.org/image.webp', permission: { evidence: 'https://example.org/permission', date: '2026-12-05' } };
  assert.equal(remixSchema.safeParse(permitted).success, true);
  assert.equal(remixSchema.safeParse({ ...permitted, permission: undefined }).success, false);
});
test('official embeds accept only supported post URLs', () => {
  assert.equal(embedUrl('https://x.com/artist/status/123', 'X'), 'https://platform.twitter.com/embed/Tweet.html?id=123');
  assert.match(embedUrl('https://www.instagram.com/p/ABC/', 'Instagram'), /^https:\/\/www\.instagram\.com\/p\/ABC\/embed\//);
  assert.match(embedUrl('https://www.reddit.com/r/art/comments/abc/title/', 'Reddit'), /^https:\/\/www\.redditmedia\.com\/r\/art\/comments\/abc\//);
  assert.equal(embedUrl('https://evil.example/status/123', 'X'), null);
});
