import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishApi, verifyApi } from '../tools/lib/api-v1.mjs';
import { createClient } from '../app/client-v1.js';
import { decodeV1, defaults, older } from '../app/contract-v1.js';
import seed from '../app/seed-v1.js';

const stable = { channel: 'stable', tag: 'v1.0.0', commit: 'a'.repeat(40) };
function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'rankings-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = join(folder, 'v1');
  const config = structuredClone(defaults);
  const brief = {
    day: seed.day,
    version: seed.version,
    labels: { ...seed.labels },
    archive: [],
    items: [],
    picks: [],
    markets: { apple: ['cn', 'gb', 'ae'] },
  };
  for (const group of ['early', 'ai', 'new', 'gap']) {
    const item = {
      id: group + '-demo',
      key: group,
      group,
      title: group,
      source: 'source',
      url: 'https://example.org/' + group,
      summary: '',
      proof: 'test',
      tags: [],
      links: [],
      related: [],
    };
    if (group === 'gap') item.cc = 'cn';
    brief.items.push(item);
    brief.picks.push(item.id);
  }
  const build = (distribution = stable) => publishApi({ root, brief, config, distribution });
  const file = (path) => readFileSync(join(root, path), 'utf8');
  const read = async (url) => file(new URL(url).pathname.slice('/api/v1/'.length));
  const store = {
    value: null,
    getItem() {
      return this.value;
    },
    setItem(_, v) {
      this.value = v;
    },
  };
  const client = (opts = {}) =>
    createClient({ base: 'https://test.invalid/api/v1', store, seed, read, ...opts });
  return { root, config, brief, build, file, read, store, client };
}
const offline = () => {
  throw Error('offline');
};

test('v1 keeps immutable releases and aliases, rotates once per change and retains two', (t) => {
  const { build, root, config, brief, file } = fixture(t);
  const a = build();
  assert.equal(a.previous, null);
  assert.deepEqual(build(), a);
  config.features.ai = false;
  const b = build();
  assert.equal(b.current.revision, 2);
  assert.deepEqual(b.previous, a.current);
  assert.notEqual(b.current.id, a.current.id);
  assert.deepEqual(build(), b);
  assert.equal(JSON.parse(file('config.json')).features.ai, false);
  assert.equal(JSON.parse(file('regions.json')).regions.CN, '中国大陆');
  assert.equal(JSON.parse(file('regions.json')).regions.GB, '英国');
  brief.archive.push({ day: '2026-01-01', items: [brief.items[0]] });
  const c = build();
  assert.deepEqual(c.previous, b.current);
  assert.deepEqual(JSON.parse(file('history/index.json')).days, [brief.day, '2026-01-01']);
  assert.deepEqual(readdirSync(join(root, 'releases')).sort(), [c.current.id, b.current.id].sort());
  assert.deepEqual(verifyApi(root, brief, config), c);
});
test('bad, empty, mismatched or unsafe batches fail closed and leave the published tree intact', (t) => {
  const { brief, config, build, file, root } = fixture(t);
  build();
  const before = file('manifest.json');
  for (const change of [
    (b) => (b.items = []),
    (b) => (b.picks = ['missing']),
    (b) => b.items.push(b.items[0]),
    (b) => (b.items[0].url = 'javascript:foo'),
    (b) => (b.items[0].source = 17),
    (b) => (b.items[0].related = ['bad']),
    (b) => (b.items[0].tags = {}),
    (b) => (b.items[0].summary = null),
    (b) => (b.labels['../oops'] = 'invalid'),
    (b) => delete b.labels.ai,
    (b) => (b.day = '2026-02-31'),
    (b) => (b.archive = [{ day: '../foo', items: [] }]),
  ]) {
    const copy = structuredClone(brief);
    change(copy);
    assert.throws(() => publishApi({ root, brief: copy, config }));
    assert.equal(file('manifest.json'), before);
  }
  const olderData = { ...brief, day: '2025-01-01', version: '2025-01-01T00:00Z' };
  assert.throws(() => publishApi({ root, brief: olderData, config }), /older data/);
  config.features.apps = 'yes';
  assert.throws(build);
  assert.throws(() =>
    publishApi({ root, brief, config: defaults, previous: join(root, 'missing'), requirePrevious: true }),
  );
  assert.equal(file('manifest.json'), before);
});
test('truncated and mixed release files, including aliases, block publication', (t) => {
  const { brief, root, config, build, file } = fixture(t);
  const a = build();
  const path = join(root, 'home.json'),
    text = file('home.json');
  writeFileSync(path, '{}');
  assert.throws(() => verifyApi(root, brief, config), /stale alias/);
  writeFileSync(path, text);
  writeFileSync(join(root, 'releases', a.current.id, 'details/ai.json'), '{');
  assert.throws(build, /integrity/);
});
test('first-launch fallback, old client, malformed optional fields, new group, one bad item', async (t) => {
  const { client, brief } = fixture(t);
  const sample = await client({ read: offline }).refresh();
  assert.equal(sample.source, 'seed');
  assert(sample.db.items.length > 0);
  const data = { ...brief, schemaVersion: 1, config: { features: { ai: 'unknown' } }, newField: 'x' };
  data.labels.experiment = '实验';
  data.items.push(
    {
      ...data.items[0],
      id: 'exp',
      group: 'experiment',
      tags: null,
      links: 'bad',
      cc: 42,
      reviews: {},
      series: [null],
      related: ['missing'],
    },
    null,
  );
  const { db, degraded } = decodeV1(data);
  assert(degraded);
  assert.equal(db.labels.experiment, '实验');
  assert.deepEqual(db.items.at(-1).tags, []);
  assert.deepEqual(db.items.at(-1).related, []);
  assert.equal(db.items.at(-1).reviews, undefined);
  assert.equal(db.config.features.ai, true);
  assert.throws(() => decodeV1({ ...data, schemaVersion: 2 }), /schema/);
  assert.throws(() => decodeV1({ ...data, items: [null] }), /empty/);
  assert(older('1.2.10', '1.10.0'));
  assert(!older('1.11.0', '1.2.9'));
});
test('cache-first restart, unchanged refresh fetches only manifest, parallel callers coalesce', async (t) => {
  const { build, client, read } = fixture(t);
  build();
  const calls = [];
  const c = client({
    read: (url) => {
      calls.push(url);
      return read(url);
    },
  });
  const [a, b] = await Promise.all([c.refresh(), c.refresh()]);
  assert.equal(a.source, 'live');
  assert.equal(b.release.id, a.release.id);
  assert.equal(calls.length, 3);
  assert.equal((await c.refresh()).source, 'live');
  assert.equal(calls.length, 4);
  const next = client({ read: offline });
  assert.equal((await next.restore()).source, 'cache');
  assert.deepEqual((await next.refresh()).db.items, a.db.items);
});
test('digest or format failure does not overwrite last good cache, even after restart', async (t) => {
  const { build, client, read, brief, store } = fixture(t);
  build();
  const good = await client().refresh(),
    cache = store.value;
  brief.items[0].title = 'new';
  build();
  for (const bad of [
    (url) => (url.endsWith('snapshot.json') ? '{}' : read(url)),
    (url) => (url.endsWith('index.json') ? 'oops' : read(url)),
    () => JSON.stringify({ schemaVersion: 2 }),
    () => '{}',
    offline,
  ]) {
    const r = await client({ read: bad }).refresh();
    assert.equal(r.source, 'cache');
    assert.equal(r.release.id, good.release.id);
    assert.equal(store.value, cache);
  }
  const p = JSON.parse(store.value);
  p.body = p.body.replace('source', 'wrong');
  store.value = JSON.stringify(p);
  assert.equal((await client({ read: offline }).refresh()).source, 'seed');
});
test('cold install can recover previous release when the latest is only partially distributed', async (t) => {
  const { build, client, read, brief } = fixture(t);
  const a = build();
  brief.items[0].title = 'update';
  const b = build();
  const c = client({ read: (url) => (url.includes(b.current.id) ? offline() : read(url)) });
  const result = await c.refresh();
  assert.equal(result.source, 'previous');
  assert.equal(result.release.id, a.current.id);
  assert.equal((await client().refresh()).release.id, b.current.id);
});
test('a stale manifest cannot silently downgrade a healthy client', async (t) => {
  const { build, client, brief, read } = fixture(t);
  const a = build();
  brief.items[0].title = 'changed';
  const b = build();
  await client().refresh();
  const r = await client({
    read: (url) => (url.endsWith('manifest.json') ? JSON.stringify(a) : read(url)),
  }).refresh();
  assert.equal(r.reason, 'stale');
  assert.equal(r.release.id, b.current.id);
});
test('minimum version is enforced, optional updates and module switches do not require reinstall', async (t) => {
  const { build, client, config, store } = fixture(t);
  build();
  await client().refresh();
  config.features.ai = false;
  config.features.apps = false;
  config.latestAppVersion = '1.2.0';
  build();
  const r = await client().refresh();
  assert.equal(r.source, 'live');
  assert.deepEqual(r.db.items.map((x) => x.group).sort(), ['early', 'new']);
  assert(!r.db.labels.ai && !r.db.labels.gap);
  assert.equal(r.db.config.latestAppVersion, '1.2.0');
  const cache = store.value;
  config.minimumAppVersion = '1.1.0';
  build();
  const old = await client().refresh();
  assert.equal(old.reason, 'upgrade');
  assert.equal(old.source, 'cache');
  assert.equal(store.value, cache);
  assert.equal((await client({ version: '1.2.0' }).refresh()).source, 'live');
});
test('storage quota failures keep current online data and the old on-disk copy', async (t) => {
  const { build, client, brief, store } = fixture(t);
  build();
  await client().refresh();
  const prior = store.value;
  brief.items[0].title = 'new';
  build();
  store.setItem = () => {
    throw Error('quota');
  };
  const r = await client().refresh();
  assert.equal(r.persisted, false);
  assert.equal(r.db.items[0].title, 'new');
  assert.equal(store.value, prior);
});

test('stable reader refuses preview data even when all files and digests match', async (t) => {
  const { build, client, store } = fixture(t);
  build({ channel: 'preview' });
  const result = await client().refresh();
  assert.equal(result.source, 'seed');
  assert.equal(result.reason, 'channel');
  assert.equal(store.value, null);
  assert.equal((await client({ allowPreview: true }).refresh()).source, 'live');
  assert.equal((await client({ read: offline }).restore()).source, 'seed');
});
test('different feed URLs and preview mode do not share caches', async (t) => {
  const { build, client } = fixture(t);
  build();
  const values = new Map();
  const store = { getItem: (key) => values.get(key), setItem: (key, v) => values.set(key, v) };
  const a = client({ store, base: 'https://staging.invalid/api/v1/' });
  await a.refresh();
  assert.equal((await client({ store, read: offline }).refresh()).source, 'seed');
  await client({ store, allowPreview: true }).refresh();
  assert.equal((await client({ store, read: offline }).refresh()).source, 'seed');
  assert.equal((await client({ store }).refresh()).source, 'live');
  assert.equal(values.size, 3);
  assert.equal((await client({ store, read: offline }).restore()).source, 'cache');
});
test('only stable v1 releases can advance, never rewrite tags or downgrade', (t) => {
  const { build, file } = fixture(t);
  const a = build();
  for (const tag of ['main', 'v1.2.3-rc.1', 'v1.3.2-beta', 'v1.1.1+preview', 'v1.0.01', 'v2.0.0', 'v1.0']) {
    assert.throws(() => build({ ...stable, tag }), /invalid channel/);
  }
  assert.throws(() => build({ ...stable, commit: 'b'.repeat(40) }), /tag moved/);
  const b = build({ ...stable, tag: 'v1.1.0', commit: 'c'.repeat(40) });
  assert.equal(b.current.revision, a.current.revision + 1);
  assert.notEqual(a.current.id, b.current.id);
  assert.throws(() => build(), /downgrade/);
  assert.deepEqual(JSON.parse(file('manifest.json')), b);
});
test('publishing a release preserves its commit pin when daily data changes', async (t) => {
  const { build, brief, client } = fixture(t);
  const a = build();
  brief.items[0].title = 'fresh data';
  const b = build();
  assert.deepEqual(a.current.distribution, b.current.distribution);
  const r = await client().refresh();
  assert.deepEqual(r.db.distribution, stable);
  assert.equal(r.db.items[0].title, 'fresh data');
  assert.equal(r.release.revision, 2);
});
test('reader rejects a changed release label on a genuine index or a rollback with a larger revision', async (t) => {
  const { build, client, read } = fixture(t);
  const m = build();
  const fake = structuredClone(m);
  fake.current.distribution.tag = 'v1.0.1';
  const altered = () =>
    client({ read: (url) => (url.endsWith('manifest.json') ? JSON.stringify(fake) : read(url)) }).refresh();
  assert.equal((await altered()).reason, 'channel');
  const newer = build({ ...stable, tag: 'v1.1.0', commit: 'c'.repeat(40) });
  await client().refresh();
  fake.current.revision = 123;
  const result = await altered();
  assert.equal(result.source, 'cache');
  assert.equal(result.release.id, newer.current.id);
  assert.equal(result.reason, 'channel');
});
test('a delayed tab cannot overwrite newer data saved by another tab', async (t) => {
  const { build, brief, client, read } = fixture(t);
  build();
  const { promise: seen, resolve: signal } = Promise.withResolvers();
  const { promise: pause, resolve: resume } = Promise.withResolvers();
  const slow = client({
    read: async (url) => {
      const text = await read(url);
      if (url.endsWith('snapshot.json')) {
        signal();
        await pause;
      }
      return text;
    },
  }).refresh();
  await seen;
  brief.items[0].title = 'newer in tab two';
  build();
  const newer = await client().refresh();
  resume();
  const late = await slow;
  assert.equal(late.source, 'cache');
  assert.equal(late.reason, 'stale');
  assert.equal(late.release.id, newer.release.id);
  assert.equal((await client({ read: offline }).restore()).db.items[0].title, 'newer in tab two');
});
test('corrupt cached revision does not block future refreshes', async (t) => {
  const { build, client, store } = fixture(t);
  const release = build();
  await client().refresh();
  const altered = JSON.parse(store.value);
  altered.release.revision = 999999;
  store.value = JSON.stringify(altered);
  const recovered = await client().refresh();
  assert.equal(recovered.source, 'live');
  assert.equal(recovered.release.revision, release.current.revision);
});

function packReader(f, options = {}) {
  const base = 'https://w-m-r.github.io/rankings-hub/api/v1/';
  const calls = [];
  const read = async (url) => {
    calls.push(url);
    return f.file(url.slice(base.length));
  };
  const binary = async (url) => {
    calls.push(url);
    const name = new URL(url).pathname.split('/').at(-1);
    const m = JSON.parse(f.file('manifest.json'));
    const release = [m.current, m.previous].find(
      (x) =>
        x && (url.includes(x.id) || url.includes(x.bundles.br.sha256) || url.includes(x.bundles.gz.sha256)),
    );
    const codec = name.endsWith('.br') || name.endsWith('br.bin') ? 'br' : 'gz';
    return readFileSync(join(f.root, 'releases', release.id, 'bundle-v1.' + codec + '.bin'));
  };
  return { client: f.client({ base, read, binary, ...options }), calls, read, binary };
}
test('Brotli app reads only the Pages manifest and the pinned GitHub attachment', async (t) => {
  const f = fixture(t);
  f.brief.items[0].related = [f.brief.items[2].id];
  f.brief.items[1].future = { unicode: '中文 🚀', list: [null, 2, 3] };
  const m = f.build();
  const { client, calls } = packReader(f);
  const result = await client.refresh();
  assert.equal(result.via, 'release-br');
  assert.equal(calls.length, 2);
  assert(calls[0].endsWith('/manifest.json'));
  assert.equal(
    calls[1],
    'https://github.com/W-M-R/rankings-hub/releases/download/v1.0.0/rankings-' +
      m.current.bundles.br.sha256 +
      '.jsonl.br',
  );
  assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
  assert.equal((await client.refresh()).via, 'unchanged');
  assert(calls.at(-1).endsWith('/latest.json'));
  assert.equal(calls.length, 3);
  f.brief.items[1].title = 'next day';
  f.build();
  assert.equal((await client.refresh()).db.items[1].title, 'next day');
  assert.equal(calls.length, 6);
});
test('browser downloads one same-origin gzip bundle and restores every byte', async (t) => {
  const f = fixture(t);
  f.build();
  const { client, calls } = packReader(f, { transport: 'pages', codec: 'gz' });
  assert.equal((await client.refresh()).via, 'pages-gz');
  assert(calls.every((url) => url.startsWith('https://w-m-r.github.io/rankings-hub/api/v1/')));
  assert(calls.at(-1).endsWith('/bundle-v1.gz.bin'));
  assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
  assert.equal(JSON.parse(f.store.value).index, f.file(JSON.parse(f.file('manifest.json')).current.path));
});
test('non-Node app adapters can request gzip assets instead of Brotli', async (t) => {
  const f = fixture(t);
  f.build();
  const { client, calls } = packReader(f, { transport: 'release', codec: 'gz' });
  assert.equal((await client.refresh()).via, 'release-gz');
  assert(calls.at(-1).endsWith('.jsonl.gz'));
});
test('unavailable or corrupt packs recover via checked JSON, never cache bad bytes', async (t) => {
  const f = fixture(t);
  f.build();
  for (const options of [
    { binary: offline },
    { binary: async () => new Uint8Array([1, 2, 3]) },
    { inflate: () => new Uint8Array([9, 9]) },
  ]) {
    f.store.value = null;
    const { client, calls } = packReader(f, options);
    const r = await client.refresh();
    assert.equal(r.via, 'json');
    assert(calls.at(-1).endsWith('/snapshot.json'));
    assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
  }
  const before = f.store.value;
  f.brief.items[0].title = 'bad next';
  f.build();
  const { read } = packReader(f);
  const { client } = packReader(f, {
    binary: offline,
    read: (url) => (url.endsWith('/snapshot.json') ? 'truncated' : read(url)),
  });
  assert.equal((await client.refresh()).source, 'cache');
  assert.equal(f.store.value, before);
});
test('invalid checksum blocks decompression and invalid hint cannot authorize a new cached release', async (t) => {
  const f = fixture(t);
  f.build();
  let inflated = false;
  const { binary, read } = packReader(f);
  const { client } = packReader(f, {
    binary: async (url) => {
      const bytes = await binary(url);
      bytes[0] ^= 1;
      return bytes;
    },
    inflate: () => {
      inflated = true;
      throw Error('invalid');
    },
    read: (url) => (url.endsWith('latest.json') ? '{"id":"bad","revision":9999}' : read(url)),
  });
  assert.equal((await client.refresh()).via, 'json');
  const before = f.store.value;
  assert.equal((await client.refresh()).via, 'unchanged');
  assert(!inflated);
  assert.equal(f.store.value, before);
});
test('bundle backup and stale hint corruption block publication', (t) => {
  const f = fixture(t);
  const m = f.build();
  const tip = join(f.root, 'latest.json');
  writeFileSync(tip, '{}');
  assert.throws(() => verifyApi(f.root, f.brief, f.config), /stale refresh/);
  f.build();
  writeFileSync(join(f.root, 'releases', m.current.id, 'bundle-v1.br.bin'), 'corrupt');
  assert.throws(f.build, /corrupt br/);
});

function deltaReader(t, { codec = 'gz', httpBrotli = false, corrupt = false } = {}) {
  const f = fixture(t);
  // Stable, distinct strings make this fixture large enough for a useful patch.
  for (let i = 0; i < 92; i++) {
    f.brief.items.push({
      ...f.brief.items[0],
      id: 'early-key' + i,
      key: 'key' + i,
      title: '项目' + i,
      summary: Array.from({ length: 32 }, (_, j) =>
        String.fromCodePoint(0x4e00 + ((i * 997 + j * 199) % 16000)),
      ).join(''),
    });
  }
  const calls = [];
  const binary = async (url) => {
    const name = new URL(url).pathname.slice('/api/v1/'.length);
    calls.push(name);
    if (corrupt && name.includes('/delta-')) return new Uint8Array([1, 2]);
    const path = join(f.root, name.replace(/\.http$/, '.bin'));
    const data = readFileSync(path);
    if (name.endsWith('.http')) {
      const { brotliDecompressSync } = await import('node:zlib');
      return brotliDecompressSync(data);
    }
    return data;
  };
  const create = () => f.client({ binary, codec, httpBrotli });
  return { ...f, create, calls };
}

for (const codec of ['br', 'gz']) {
  test(
    'verified ' +
      codec +
      ' delta preserves original bytes and handles insertion, deletion, reordering and references',
    async (t) => {
      const f = deltaReader(t, { codec });
      f.brief.items[4].note = '可删除的扩展';
      const first = f.build();
      const cold = await f.create().refresh();
      assert.equal(cold.via, 'pages-' + codec);
      const rows = f.brief.items;
      rows[0].title = '更新 🚀';
      rows[0].related = [rows[5].id];
      rows[1].related = [rows[2].id];
      rows.splice(11, 1);
      delete rows[4].note;
      rows[6].newOptional = { list: [1, 2, null] };
      rows.push({ ...rows[7], id: 'early-other', key: 'other', related: [rows[5].id] });
      rows.reverse();
      const second = f.build();
      assert.equal(second.current.delta.from, first.current.id);
      assert.deepEqual(f.build(), second);
      const fresh = await f.create().refresh();
      assert.equal(fresh.via, 'delta-' + codec);
      assert.equal(f.calls.length, 2);
      assert(f.calls[1].endsWith('/delta-v1-' + first.current.id + '.' + codec + '.bin'));
      assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
      assert.equal((await f.create().refresh()).via, 'unchanged');
      assert.equal((await f.create().restore()).db.items.length, rows.length);
      assert.equal(f.calls.length, 2);
      writeFileSync(join(f.root, f.calls[1]), 'broken');
      assert.throws(() => verifyApi(f.root, f.brief, f.config));
    },
  );
}
test('invalid deltas fall back to the full pack and never replace the cache with partial data', async (t) => {
  const f = deltaReader(t, { corrupt: true });
  f.build();
  await f.create().refresh();
  f.brief.items[0].title = 'Changed';
  f.build();
  const next = await f.create().refresh();
  assert.equal(next.via, 'pages-gz');
  assert(f.calls[1].includes('/delta-'));
  assert(f.calls[2].endsWith('/bundle-v1.gz.bin'));
  assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
});
test('skipped generations download a full pack and never apply an unrelated delta', async (t) => {
  const f = deltaReader(t);
  f.build();
  await f.create().refresh();
  f.brief.items[0].title = 'b';
  f.build();
  f.brief.items[0].title = 'c';
  f.build();
  const result = await f.create().refresh();
  assert.equal(result.via, 'pages-gz');
  assert.equal(result.db.items[0].title, 'c');
  assert(!f.calls.some((x) => x.includes('delta-')));
});
test('HTTP decoded Brotli is authenticated before cache writes, including differential updates', async (t) => {
  const f = deltaReader(t, { httpBrotli: true });
  const saved = process.env.HUB_HTTP_BR;
  try {
    process.env.HUB_HTTP_BR = '1';
    f.build();
    assert.equal((await f.create().refresh()).via, 'pages-http-br');
    f.brief.items[0].title = 'new';
    f.build();
    assert.equal((await f.create().refresh()).via, 'delta-http-br');
    assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
    assert(f.calls.every((k) => k.endsWith('.br.http')));
    f.store.value = null;
    const client = f.client({
      httpBrotli: true,
      codec: 'gz',
      binary: async (url) => {
        if (url.endsWith('.http')) return new Uint8Array(100);
        return readFileSync(join(f.root, new URL(url).pathname.slice('/api/v1/'.length)));
      },
    });
    assert.equal((await client.refresh()).via, 'pages-gz');
  } finally {
    if (saved === undefined) delete process.env.HUB_HTTP_BR;
    else process.env.HUB_HTTP_BR = saved;
  }
});

test('daily archive changes reuse unchanged days even when the item table stays identical', async (t) => {
  const f = deltaReader(t);
  f.brief.archive = [{ day: '2024-01-01', items: [f.brief.items[0]] }];
  f.build();
  await f.create().refresh();
  f.brief.archive.unshift({ day: '2024-01-02', items: [f.brief.items[2]] });
  f.build();
  assert.equal((await f.create().refresh()).via, 'delta-gz');
  assert.equal(JSON.parse(f.store.value).body, f.file('snapshot.json'));
});
