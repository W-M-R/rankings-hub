import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportPrefs, mergePrefs } from '../app/preferences.js';

const blank = () => ({ terms: '', groups: [], gain: 10, saved: {}, follow: {}, hidden: {} });
const row = (name) => ({
  key: name,
  id: name,
  title: name,
  group: 'dev',
  tags: ['tools'],
  url: 'https://example.org/repo',
  asOf: '2026-12-29',
});
test('迁移备份只带用户偏好，合并可重复，已有同名记录优先', () => {
  const user = {
    ...blank(),
    terms: 'Apple,GitHub',
    groups: ['early'],
    saved: { x: row('x') },
    cache: 'omit',
  };
  const file = exportPrefs({
    ...blank(),
    terms: 'GitHub，效率',
    groups: ['dev', 'early'],
    gain: 30,
    saved: { x: { ...row('x'), title: 'older' }, y: row('y') },
    follow: { a: row('a') },
    hidden: { b: row('b') },
  });
  const copy = structuredClone(user);
  const merged = mergePrefs(user, file);
  assert.deepEqual(user, copy);
  assert.equal(merged.saved.x.title, 'x');
  assert.equal(merged.saved.y.asOf, '2026-12-29');
  assert.equal(merged.follow.a.title, 'a');
  assert.equal(merged.hidden.b.title, 'b');
  assert.equal(merged.gain, 30);
  assert.deepEqual(merged.groups, ['early', 'dev']);
  assert.equal(merged.terms, 'Apple，GitHub，效率');
  assert.deepEqual(mergePrefs(merged, file), merged);
  assert.equal(JSON.parse(exportPrefs(user)).cache, undefined);
});
test('无效备份和非法记录不会覆盖现有偏好', () => {
  const user = blank();
  for (const file of [
    '{',
    '{}',
    exportPrefs({ ...blank(), saved: { z: row('x') } }),
    exportPrefs({ ...blank(), follow: { a: { ...row('a'), url: 'javascript:foo' } } }),
    exportPrefs({ ...blank(), terms: 'x'.repeat(221) }),
    exportPrefs({ ...blank(), hidden: { constructor: row('constructor') } }),
  ]) {
    assert.throws(() => mergePrefs(user, file));
    assert.deepEqual(user, blank());
  }
});
test('已归档的条目保留有效历史，移除不支持的扩展', () => {
  const x = {
    ...row('x'),
    links: [
      ['ok', 'https://example.org'],
      ['bad', 'javascript:foo'],
    ],
    series: [
      ['today', 13],
      ['2026-12-29', 5],
    ],
    tags: ['test', {}],
    extra: 'omit',
  };
  const saved = mergePrefs(blank(), exportPrefs({ ...blank(), saved: { x } })).saved.x;
  assert.equal(saved.extra, undefined);
  assert.deepEqual(saved.tags, ['test']);
  assert.deepEqual(saved.links, [['ok', 'https://example.org']]);
  assert.deepEqual(saved.series, [['2026-12-29', 5]]);
});
