import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueUrl, submitRemixUrl, takedownUrl } from '../src/lib/issues.mjs';

const repo = 'https://github.com/Leeuwenhook/awesome-classical-art-remixes';
test('issue form links encode non-ASCII titles and spaces', () => {
  const url = submitRemixUrl({ title: { en: 'Mona Lisa', zh: '蒙娜丽莎' } });
  assert.equal(url, `${repo}/issues/new?template=submit-remix.yml&title=%5BSubmission%5D%20Mona%20Lisa&original=Mona%20Lisa%20%E2%80%94%20%E8%92%99%E5%A8%9C%E4%B8%BD%E8%8E%8E`);
  assert.equal(new URL(url).searchParams.get('original'), 'Mona Lisa — 蒙娜丽莎');
  assert.equal(issueUrl('takedown.yml'), `${repo}/issues/new?template=takedown.yml`);
});
test('takedown links prefill the live compare page and the remix id', () => {
  const params = new URL(takedownUrl('zh', 'mona-lisa', 'mona-lisa-reddit-x5u5nn')).searchParams;
  assert.equal(params.get('template'), 'takedown.yml');
  assert.equal(params.get('entry'), 'https://leeuwenhook.github.io/awesome-classical-art-remixes/zh/hall/mona-lisa/compare/mona-lisa-reddit-x5u5nn/');
  assert.equal(params.get('title'), '[Correction or removal] mona-lisa-reddit-x5u5nn');
});
