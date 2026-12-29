import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readJson, ROOT } from '../tools/lib/util.mjs';
import { parseAlternatives } from '../tools/lib/yaml-lite.mjs';
import { http, feed, identity, complaintGroups, repoOf } from '../tools/lib/radar-utils.mjs';
import {
  changes,
  sustained,
  leaders,
  followup,
  crossPlatform,
  seriesForApp,
  makeItem,
} from '../tools/lib/insights.mjs';
import { selectLists, scoreRisers } from '../tools/lib/score.mjs';
import { dailyMessage, sendDigest } from '../tools/notify.mjs';
import { rss, enrich, selection } from '../tools/lib/briefing.mjs';
import { checks } from '../tools/lib/radar-checks.mjs';
const day = '2026-01-02';
const seq = [
  ['2025-12-30', 4],
  ['2025-12-31', 5],
  ['2026-01-01', 8],
  ['2026-01-02', 20],
];
const x = {
  title: 'a & b',
  group: 'early',
  key: 'k',
  id: 'early-k',
  source: 'GitHub',
  summary: 'Small project',
  url: 'https://example.org/x?a=1&b=2',
  tags: [],
  links: [],
  related: [],
};
const data = { day, version: day, picks: [x.id], items: [x], labels: { early: '项目' } };

test('app history keeps dates across a year boundary and reverses rank polarity', () => {
  const points = seriesForApp(
    {
      spark: [
        ['12-30', 20],
        ['12-31', 12],
        ['01-01', 9],
        ['01-02', 7],
      ],
    },
    day,
  );
  assert.equal(points[0][0], '2025-12-30');
  const stats = changes(points, day, true);
  assert.deepEqual(stats[3], { delta: 13, up: 3, observed: 3 });
  assert(sustained(stats, 3));
  assert(!stats[7]);
});
test('missing dates are never treated as uninterrupted growth', () => {
  const stats = changes([seq[0], seq[1], seq[3]], day);
  assert.equal(stats[3].delta, 16);
  assert.equal(stats[1], undefined);
  assert.equal(sustained(stats, 3), false);
  assert.equal(sustained(changes(seq.slice(0, 3), day), 3), false);
});
test('positive momentum is required and an acceleration label needs the full window', () => {
  const r = { stats: changes(seq, day), pushed: day, stars: 70 };
  const result = leaders([r, { ...r, stars: 1200 }, { ...r, stats: changes(seq.slice(2), day) }], day);
  assert.deepEqual(
    result.early.map((x) => x.accel),
    [true, false],
  );
  assert.equal(result.steady.length, 2);
});
test('followup counts dropouts but excludes newly appearing apps; deduplicates across regions', () => {
  const sample = [
    { a: 21, b: 22, c: 50 },
    { a: 10, b: 12, c: 39, d: 1 },
    { a: 8, b: 40, d: 1 },
  ];
  assert.deepEqual(followup([sample, sample])[10], { counts: [2, 2, 2], apps: 3 });
});
test('Google Play first entries use catalogRank with no bestRank', () => {
  const app = {
    id: 'd',
    name: 'Fit',
    seller: 'Independent developer',
    isNew: true,
    catalogRank: 20,
    rankDelta: 0,
    ratingCount: 85,
  };
  const play = selectLists(scoreRisers([app, { ...app, id: 'v', name: 'Another VPN' }]), { smallOnly: false });
  assert.deepEqual(
    play.risingNow.map((x) => x.id),
    ['d'],
  );
});
test('all curated URLs survive YAML parsing', () => {
  const list = parseAlternatives(join(ROOT, 'content/alternatives.yml')).flatMap((x) => x.alternatives);
  assert(list.length > 20);
  for (const item of list) assert(http(item.url));
  assert.equal(list[0].url, 'https://immich.app');
});
test('normalizes public destinations without merging unrelated items', () => {
  assert.equal(repoOf('https://github.com/ABC/r.git/issues/1'), 'abc/r');
  assert.equal(repoOf('https://github.com.example.org/a/r'), '');
  assert.equal(repoOf('https://github.com/topics/ai'), '');
  assert.equal(
    identity('https://apps.apple.com/cn/app/one/id123'),
    identity('https://apps.apple.com/us/app/two/id123'),
  );
  assert.equal(
    identity('https://play.google.com/store/apps/details?id=com.example.test'),
    'play:com.example.test',
  );
  assert.equal(makeItem({ title: 'bad', url: 'javascript:alert(0)' }), null);
  assert.equal(http('https://user:password@example.org'), '');
});
test('source links connect Show HN to GitHub but GitHub mirrors do not corroborate themselves', () => {
  const row = {
    url: 'https://github.com/A/R',
    links: [['讨论', 'https://news.ycombinator.com/item?id=4']],
    source: 'Show HN',
  };
  const map = new Map([['a/r', { title: 'a/r', stars: 40, url: row.url }]]);
  assert.equal(crossPlatform([row, row], map)[0].mentions, 1);
  assert.equal(crossPlatform([{ ...row, source: 'GitHub Trending' }], map).length, 0);
  assert.equal(crossPlatform([row], new Map()).length, 0);
});
test('reviews retain aggregate themes, never the review or author', () => {
  const stats = complaintGroups([
    { text: 'private-text crashes login', stars: 1 },
    { text: '很好', stars: 5 },
    { text: '私密内容 退款', stars: 2 },
  ]);
  assert.equal(stats.total, 3);
  assert.equal(stats.low, 2);
  assert.equal(stats.groups.length, 3);
  assert.doesNotMatch(JSON.stringify(stats), /private-text|私密内容/);
});
test('RSS, Atom, CDATA and HTML decoding protect links and text', () => {
  const input =
    '<entry><title>A &amp; B</title><link rel="alternate" href="https://a.test/?x=1&amp;y=2"/><summary>&lt;p&gt;Hello&lt;/p&gt;</summary></entry><item><title><![CDATA[News]]></title><link>https://b.test/</link></item><item><title>Bad</title><link>javascript:alert(1)</link></item>';
  const rows = feed(input);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].summary, 'Hello');
  assert.equal(rows[0].title, 'A & B');
  assert.equal(rows[0].url, 'https://a.test/?x=1&y=2');
  assert.equal(rows[1].title, 'News');
  assert.match(rss([x], day, 'https://example.com'), /a &amp; b/);
});
test('digest is unique and unusable references fail validation', () => {
  assert.equal(selection([x, { ...x, group: 'steady' }]).length, 1);
  const m = { generatedAt: day, version: day };
  assert.deepEqual(checks(data, null, m, null), []);
  assert(checks({ ...data, items: [{ ...x, related: [null] }] }, null, m, null).length > 0);
  assert(checks(data, { items: [{ alternatives: [{ url: 'https: //bad' }] }] }, m, null).length > 0);
});
test('AI disabled by default and failures fall back to the original facts', async () => {
  const env = { RADAR_AI_TOKEN: 'fake', RADAR_AI_URL: 'https://test.invalid/chat', RADAR_AI_MODEL: 'test' };
  const testItem = { ...x };
  assert.equal(await enrich([testItem], {}, () => assert.fail()), 0);
  assert.equal(
    await enrich([testItem], env, async () => {
      throw Error('no network');
    }),
    0,
  );
  const reply = async () => ({
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            content: JSON.stringify([{ id: 0, summary: '这是摘要', next: '建议验证', plan: '先做原型' }]),
          },
        },
      ],
    }),
  });
  assert.equal(await enrich([testItem], env, reply), 1);
  assert.equal(testItem.analysis.summary, '这是摘要');
  assert.equal(testItem.title, x.title);
});
test('notification dry-run is filtered and network is strictly opt-in', async () => {
  assert.equal(dailyMessage(data, { RADAR_GROUPS: 'paid' }), '');
  assert.equal(dailyMessage(data, { RADAR_KEYWORDS: 'missing' }), '');
  assert.match(dailyMessage(data, { RADAR_KEYWORDS: 'GitHub' }), /#early\/early-k/);
  await sendDigest(data, {}, () => assert.fail());
  let sent;
  await sendDigest(
    data,
    { RADAR_WEBHOOK: 'https://example.invalid/', RADAR_CHANNEL: 'feishu' },
    async (url, config) => {
      sent = JSON.parse(config.body);
      return { ok: true, json: async () => ({ code: 0 }) };
    },
  );
  assert.equal(sent.msg_type, 'text');
  assert.match(sent.content.text, /a & b/);
});
test('public feed table is valid', () => {
  const feeds = readJson(join(ROOT, 'content/feeds.json'));
  assert(feeds.every(([k, name, url]) => name && k && http(url)));
  assert.equal(new Set(feeds.map((r) => r[1])).size, feeds.length);
});
