import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ROOT, readJson, writeJson, sha, byteLength } from './lib/util.mjs';
import { http, unique, dayAgo, identity } from './lib/radar-utils.mjs';
import {
  makeItem,
  leaders,
  seriesForApp,
  sustained,
  changes,
  followup,
  spread,
  crossPlatform,
  opportunity,
} from './lib/insights.mjs';
import { selection, enrich, rss, labels, guide } from './lib/briefing.mjs';
import { snapshotSeries } from './charts.mjs';

const data = (p) => readJson(join(ROOT, 'data', p));
const state = (p) => readJson(join(ROOT, 'state', p));
const manifest = data('manifest.json');
const day = manifest.generatedAt.slice(0, 10);
const load = (prefix) => manifest.shards.filter((x) => x.path.startsWith(prefix)).map((x) => data(x.path));
const extra = readJson(join(ROOT, 'raw/signals.json'), { items: [], entries: [], reviews: {} });
const validSignals = extra.date === day;
const signals = validSignals ? extra.items : [];
const groups = Object.fromEntries(Object.keys(labels).map((k) => [k, []]));
const add = (g, row) => {
  const item = makeItem({ ...row, group: g });
  if (item && groups[g]) groups[g].push(item);
};
const snap = snapshotSeries();
const stars = new Map();
for (const [name, seq] of Object.entries(snap)) {
  if (seq.at(-1)?.[0] !== day) continue;
  stars.set(name.toLowerCase(), {
    title: name,
    url: 'https://github.com/' + name,
    stars: seq.at(-1)[1],
    stats: changes(seq, day),
    series: seq.slice(-16),
    unit: 'Star',
  });
}
for (const r of validSignals ? extra.metadata || [] : []) {
  const key = r.title.toLowerCase();
  const meta = { ...stars.get(key), ...r, source: 'GitHub' };
  stars.set(key, meta);
  stars.set(r.ref, meta);
}
const repos = unique(
  load('github/').flatMap((x) => x.items),
  (x) => x.fullName,
)
  .filter(
    (r) =>
      !/(premium-.*free|1password-individual-|autoloader|trainer-mod|activation-key|exploit|keygen|free-crack|cheat-menu)/i.test(
        r.fullName + ' ' + r.description,
      ),
  )
  .map((r) => {
    const name = r.fullName.toLowerCase();
    const row = {
      ...stars.get(name),
      title: r.fullName,
      url: r.url,
      source: 'GitHub',
      summary: r.description,
      unit: 'Star',
      series: r.spark.slice(-16),
      stats: changes(r.spark, day),
      stars: r.stars,
      license: r.license,
      language: r.language,
      pushed: r.pushedAt?.slice(0, 10),
      date: r.createdAt?.slice(0, 10),
      proof: r.stars + ' ★ · ' + (r.language || 'GitHub'),
      links: [
        ['版本记录', r.url + '/releases'],
        ['用户反馈', r.url + '/issues'],
      ],
    };
    stars.set(name, row);
    return row;
  });
const { early, steady } = leaders(repos, day);
early.forEach((x) => add('early', x));
const regional = load('rising/'),
  apps = [],
  countries = new Map(),
  onChart = new Map();
const gRegions = [];
for (const d of regional) {
  const { platform, region: cc } = d;
  if (d.generatedAt.slice(0, 10) !== day) continue;
  const key = platform + '/' + cc + '/';
  const record = state(key + day + '.json');
  const index = platform === 'apple' ? 'all' : 'free';
  if (record?.[index]) {
    countries.set(platform, (countries.get(platform) || []).concat(cc));
    for (const id of Object.keys(record[index])) {
      const k = platform + ':' + id;
      if (!onChart.has(k)) onChart.set(k, []);
      onChart.get(k).push(cc);
    }
  }
  if (platform === 'google') {
    const sample = [8, 7, 0].map((n) => state(key + dayAgo(day, n) + '.json')?.free);
    if (sample.every((x) => x && Object.keys(x).length === 100)) gRegions.push(sample);
  }
  const list = unique([...d.risingNow, ...d.justLaunched, ...d.hiddenGems], (x) => x.id);
  for (const x of list) {
    if (!http(x.url) || !x.name) continue;
    const series = seriesForApp(x, day);
    const stats = changes(series, day, true);
    const ranks = x.bestRank ?? x.catalogRank;
    const row = {
      title: x.name,
      url: x.url,
      cc,
      platform,
      source: (platform === 'apple' ? 'App Store' : 'Google Play') + ' · ' + cc.toUpperCase(),
      unit: '名次',
      series: series.slice(-16),
      stats,
      genre: x.genre,
      age: x.ageDays,
      price: x.price,
      rating: x.rating,
      ratings: x.ratingCount,
      proof: [
        ranks ? '#' + ranks : '',
        x.rating ? x.rating + ' ★' : '',
        x.ratingCount != null ? x.ratingCount + ' 评分' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      summary: [x.genre, x.seller, x.ageDays != null ? '上线 ' + x.ageDays + ' 天' : '']
        .filter(Boolean)
        .join(' · '),
      links:
        platform === 'apple'
          ? [['商店评论', 'https://apps.apple.com/' + cc + '/app/id' + x.id + '?see-all=reviews']]
          : [],
    };
    if ([3, 7, 14].some((w) => sustained(stats, w))) steady.push(row);
    if (x.rating > 0 && x.rating < 3.9 && x.ratingCount >= 15 && x.rankDelta > 0) {
      const reviews = validSignals ? extra.reviews[cc + ':' + x.id] : null;
      add('gap', {
        ...row,
        reviews,
        delta: x.rankPerDay ?? x.rankDelta,
        proof: '日均 ↑' + (x.rankPerDay ?? x.rankDelta) + ' 名 · ' + row.proof,
      });
    }
    apps.push({ ...row, appID: x.id, delta: x.rankPerDay || 0 });
  }
}
// Include only regions actually sampled on this date. Missing a chart is not evidence of non-availability.
if (countries.get('apple')?.includes('cn')) {
  const locations = apps
    .filter((x) => x.platform === 'apple' && x.age != null && x.age <= 90 && x.cc !== 'cn')
    .map((x) => ({ ...x, markets: onChart.get('apple:' + x.appID) || [] }))
    .filter((x) => x.markets.length >= 3 && !x.markets.includes('cn'))
    .sort((a, b) => b.markets.length - a.markets.length || b.delta - a.delta);
  for (const x of unique(locations, (x) => x.appID).slice(0, 35)) {
    add('geo', {
      ...x,
      proof: x.markets.length + ' 区在榜 · 中国区样本未见 · ' + x.age + ' 天',
      links: [...x.links, ['中国区查找', 'https://apps.apple.com/cn/app/id' + x.appID]],
    });
  }
}
for (const w of [14, 7, 3]) {
  for (const unit of ['Star', '名次']) {
    const eligible = steady
      .filter((x) => x.unit === unit && sustained(x.stats, w))
      .sort((a, b) => b.stats[w].delta - a.stats[w].delta);
    for (const x of unique(eligible, (x) => identity(x.url)).slice(0, 24)) {
      add('steady', {
        ...x,
        window: w,
        proof:
          w +
          ' 天 ' +
          (unit === '名次' ? '↑' : '+') +
          x.stats[w].delta +
          ' ' +
          unit +
          ' · ' +
          x.stats[w].up +
          ' 天上升',
      });
    }
  }
}
groups.gap.sort((a, b) => Number(!!b.reviews) - Number(!!a.reviews) || b.delta - a.delta);
for (const x of signals) add(x.group, x);
const channel = {
  showhn: ['new', 'Show HN'],
  'launch-hn': ['new', 'Launch HN'],
  'hf-models': ['ai', 'HF Models'],
  'hf-spaces': ['ai', 'HF Spaces'],
  'crates-new': ['dev', 'Rust Crates'],
  'obsidian-new': ['dev', 'Obsidian'],
  'firefox-new': ['dev', 'Firefox'],
  'github-indie': ['new', 'GitHub Indie'],
  lobsters: ['new', 'Lobsters'],
  devto: ['dev', 'Dev.to'],
  selfhosted: ['alt', '自托管目录'],
  fdroid: ['free', 'F-Droid'],
  izzy: ['free', 'IzzyOnDroid'],
  producthunt: ['new', 'Product Hunt'],
};
for (const d of load('indie/')) {
  if (!channel[d.source]) continue;
  const [g, source] = channel[d.source];
  for (const x of d.items.slice(0, 20)) {
    if (x.url?.startsWith('https://github.com/') && x.sourceCheck?.status === 'no-source') continue;
    const proof = [
      x.stars != null ? x.stars + ' ★' : '',
      x.points != null ? x.points + ' 分' : '',
      x.comments != null ? x.comments + ' 条评论' : '',
      x.likes != null ? x.likes + ' 赞' : '',
      x.downloads != null ? x.downloads + ' 次下载' : '',
      x.sdk,
      x.category,
    ]
      .filter(Boolean)
      .join(' · ');
    add(g, {
      source,
      title: x.title || x.name,
      summary: x.summary || x.description,
      url: x.link || x.url,
      proof: proof || '来源榜 #' + x.rank,
      date: (x.addedAt || x.createdAt || x.updatedAt || '').slice(0, 10),
      links: [['讨论', x.hnUrl || (x.link ? x.url : '')]],
      license: x.license,
    });
  }
}
for (const c of data('alternatives.json').items) {
  const links = c.alternatives.map((a) => [a.name, a.url]);
  const a = c.alternatives[0];
  add('alt', {
    title: c.paid + ' → ' + c.alternatives.map((x) => x.name).join(' / '),
    url: a.url,
    source: '编辑选录',
    proof: c.category + ' · ' + links.length + ' 个替代选项',
    summary: c.alternatives
      .map((x) => [x.name, x.license, x.selfHosted ? '可自托管' : ''].filter(Boolean).join(' · '))
      .join(' ｜ '),
    links,
  });
}
for (const x of crossPlatform(Object.values(groups).flat(), stars)) add('cross', x);
const items = [];
for (const [g, rows] of Object.entries(groups)) {
  const key = (x) => x.key + (g === 'steady' ? ':' + x.window + ':' + (x.cc || '') : '');
  const shortlist = unique(rows, key).filter((x) => {
    if (
      g === 'pain' &&
      /^(P[0-2]|chore|Founder directive|\[Vitals Tracker\])|草莓|Christmas holiday|Christmas break/i.test(
        x.title,
      )
    )
      return false;
    return true;
  });
  const list = ['early', 'steady', 'cross', 'gap', 'geo', 'revival'].includes(g)
    ? shortlist.slice(0, g === 'steady' ? 145 : 42)
    : spread(shortlist, 105);
  items.push(...list);
}
const intent = (x) =>
  /推荐|有没有|有无|想法|求助|希望|想要|如何|怎么|痛点|替代|需要|wish|looking for|how do|tool for|anyone know|alternative|support for|add support|please add/i.test(
    x.title,
  );
const notes = readJson(join(ROOT, 'content/notes.json'), {});
const assigned = new Set();
for (const x of items) {
  if (x.group === 'pain') x.explicit = intent(x);
  x.id = x.group + '-' + x.key + (x.window ? '-' + x.window + '-' + (x.cc || 'gh') : '');
  if (assigned.has(x.id)) throw Error('Duplicate item ' + x.id);
  assigned.add(x.id);
  const [next, plan] = opportunity(x);
  x.next = next;
  x.plan = plan;
  if (typeof notes[x.key] === 'string') x.note = notes[x.key];
}
for (const x of items) {
  x.related = unique(
    items
      .filter((y) => x.key !== y.key && y.tags.some((t) => x.tags.includes(t)))
      .sort(
        (a, b) =>
          Number(b.group !== x.group) - Number(a.group !== x.group) ||
          b.tags.filter((t) => x.tags.includes(t)).length - a.tags.filter((t) => x.tags.includes(t)).length,
      ),
    (y) => y.group,
  )
    .slice(0, 5)
    .map((y) => y.id);
}
function preferred(x) {
  switch (x.group) {
    case 'pain':
      return x.explicit && x.source.includes('V2EX');
    case 'ai':
      return x.source === 'Agent Skills';
    case 'paid':
    case 'gap':
      return x.cc === 'cn';
    case 'new':
      return x.source === '少数派';
    case 'dev':
      return x.source === 'GitHub · 工具';
    case 'free':
      return x.source === 'GitHub · 资源库';
    default:
      return false;
  }
}
const picks = selection([...items.filter(preferred), ...items]);
const aiCount = await enrich(picks);
let semantic = 0,
  classified = 0;
if (process.env.RADAR_LOCAL === '1') {
  const raw = (file) => join(ROOT, 'raw', file);
  writeJson(raw('lang-in.json'), {
    ids: picks.map((x) => x.id),
    rows: spread(
      items.map((x) => ({
        key: x.key,
        id: x.id,
        title: x.title,
        description: x.summary,
        group: x.group,
        source: x.source,
      })),
      items.length,
    ),
  });
  writeJson(raw('lang-out.json'), {});
  const job = spawnSync(process.execPath, [join(ROOT, 'tools/language/run.mjs')], {
    stdio: 'inherit',
    timeout: 275000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
  if (job.status !== 0) console.warn('Local language worker unavailable, retaining partial results');
  const result = readJson(raw('lang-out.json'), {});
  for (const x of items) {
    const peers = result.nearby?.[x.key];
    const topic = result.topics?.[x.key];
    if (topic && !x.tags.includes(topic)) {
      x.tags.push(topic);
      [x.next, x.plan] = opportunity(x);
    }
    if (topic) {
      x.inferred = topic;
      classified++;
    }
    if (peers?.length) {
      x.related = peers;
      x.semantic = true;
      semantic++;
    }
  }
}
for (const x of items) if (!x.note && !x.analysis) x.guide = guide(x);
const base = items.filter((x) => x.group === 'pain' || x.group === 'gap');
const themes = [...new Set(base.flatMap((x) => x.tags))]
  .map((tag) => {
    const hits = base.filter((x) => x.tags.includes(tag));
    return { tag, count: hits.length, sources: new Set(hits.map((x) => x.source)).size };
  })
  .sort((a, b) => b.count - a.count);
const saved = readJson(join(ROOT, 'state/digests.json'), [])
  .filter((x) => x.day < day)
  .slice(0, 13);
const archive = [
  { day, items: picks.map(({ title, url, proof, group, id, key }) => ({ title, url, proof, group, id, key })) },
  ...saved,
];
writeJson(join(ROOT, 'state/digests.json'), archive);
const result = {
  day,
  directory: readJson(join(ROOT, 'content/directory.json'), []),
  version: manifest.version,
  labels,
  themes,
  items,
  picks: picks.map((x) => x.id),
  archive: saved,
  aiCount,
  classified,
  semantic,
  sources: [
    ...(validSignals ? extra.entries : []),
    ...load('indie/').map((x) => ({ source: 'Indie · ' + x.source, count: x.items.length })),
    ...[...countries].map(([platform, markets]) => ({ source: platform + ' · 地区', count: markets.length })),
    { source: 'GitHub · 上榜仓库', count: repos.length },
  ],
  markets: Object.fromEntries(countries),
  followup: { regions: gRegions.length, from: dayAgo(day, 7), values: followup(gRegions) },
};
const root = join(ROOT, 'data/radar');
mkdirSync(root, { recursive: true });
const site = (process.env.SITE_BASE || 'https://w-m-r.github.io/rankings-hub') + '/';
writeFileSync(join(root, 'feed.xml'), rss(picks, manifest.generatedAt, site));
for (const group of Object.keys(groups))
  writeFileSync(
    join(root, group + '.xml'),
    rss(items.filter((x) => x.group === group).slice(0, 16), manifest.generatedAt, site, labels[group]),
  );
const content = writeJson(join(root, 'brief.json'), result);
manifest.shards = manifest.shards.filter((s) => s.path !== 'radar/brief.json');
manifest.shards.push({
  path: 'radar/brief.json',
  count: items.length,
  bytes: byteLength(content),
  sha256: sha(content).slice(0, 16),
});
manifest.counts.shards = manifest.shards.length;
manifest.counts.radar = items.length;
manifest.budget.rawBytes = manifest.shards.reduce((a, b) => a + b.bytes, 0);
writeJson(join(ROOT, 'data/manifest.json'), manifest, true);
console.log(
  'Radar',
  day,
  'items',
  items.length,
  'ai',
  aiCount,
  'bytes',
  byteLength(content),
  'backtest regions',
  gRegions.length,
);
console.log(Object.fromEntries(Object.keys(groups).map((g) => [g, items.filter((x) => x.group === g).length])));
