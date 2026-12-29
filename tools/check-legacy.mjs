// Frozen 1.0.0 consumer. Deliberately no shared types, defaults or code from the publisher.
// Keep this check intact for v1 when adding another reader.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const api = new URL('../api/v1/', import.meta.url);
const read = (path, base = api) => JSON.parse(readFileSync(new URL(path, base), 'utf8'));
const manifest = read('manifest.json');
assert.equal(manifest.schemaVersion, 1);
const expected = 'early steady cross revival gap geo paid pain alt ai new dev free money design trends'.split(
  ' ',
);
const string = (v) => assert(typeof v === 'string' && v.trim());
function card(x) {
  for (const key of ['id', 'key', 'group', 'title', 'source', 'url']) string(x[key]);
  assert.equal(typeof x.proof, 'string');
  assert(Array.isArray(x.tags) && x.tags.every((v) => typeof v === 'string'));
  if (x.cc !== undefined) assert.match(x.cc, /^[a-z]{2}$/);
  return x.id;
}
for (const release of [manifest.current, manifest.previous].filter(Boolean)) {
  assert.match(release.path, /^releases\/[a-f0-9]{64}\/index\.json$/);
  assert.equal(release.path, 'releases/' + release.id + '/index.json');
  assert(Number.isInteger(release.revision) && release.revision > 0);
  const base = new URL(release.path, api);
  const index = read(release.path);
  const get = (path) => {
    assert(Number.isInteger(index.files[path].bytes));
    assert.match(index.files[path].sha256, /^[a-f0-9]{64}$/);
    const body = read(path, base);
    assert.equal(body.schemaVersion, 1);
    assert.equal(body.releaseId, release.id);
    assert.equal(body.version, release.version);
    return body;
  };
  const data = get('snapshot.json');
  assert.match(data.day, /^\d{4}-\d{2}-\d{2}$/);
  const config = get('config.json');
  for (const k of ['minimumAppVersion', 'latestAppVersion']) {
    assert.match(config[k], /^\d+\.\d+\.\d+$/);
    assert.equal(data.config[k], config[k]);
  }
  for (const flag of ['github', 'apps', 'opportunities', 'ai'])
    assert.equal(typeof config.features[flag], 'boolean');
  const byId = new Map(data.items.map((x) => [card(x), x]));
  assert(byId.size && byId.size === data.items.length);
  const home = get('home.json');
  assert(home.items.length);
  assert.deepEqual(home.items.map(card), data.picks);
  for (const id of data.picks) assert(byId.has(id));
  const { regions } = get('regions.json');
  const { categories } = get('categories.json');
  for (const id of expected) {
    string(data.labels[id]);
    const cat = categories.find((x) => x.id === id);
    assert.equal(cat.title, data.labels[id]);
    assert.equal(cat.ranking, 'rankings/' + id + '.json');
    assert.equal(cat.detail, 'details/' + id + '.json');
    const list = get(cat.ranking).items.map(card);
    const items = get(cat.detail).items;
    assert.equal(cat.count, list.length);
    assert.deepEqual(list, items.map(card));
    assert.deepEqual(
      list,
      data.items.filter((x) => x.group === id).map((x) => x.id),
    );
    for (const item of items) {
      assert.equal(typeof item.summary, 'string');
      if (item.cc) string(regions[item.cc.toUpperCase()]);
      assert(
        Array.isArray(item.links) &&
          item.links.every((p) => typeof p[0] === 'string' && typeof p[1] === 'string'),
      );
      assert(Array.isArray(item.related) && item.related.every((id) => byId.has(id)));
    }
  }
  const { days } = get('history/index.json');
  assert.equal(days[0], data.day);
  for (const day of days) {
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
    const history = get('history/' + day + '.json');
    assert.equal(history.day, day);
    for (const row of history.items) for (const k of ['id', 'key', 'title', 'group', 'url']) string(row[k]);
  }
  console.log('v1.0.0 reader · revision', release.revision, '·', byId.size, 'items ·', days.length, 'days OK');
}
