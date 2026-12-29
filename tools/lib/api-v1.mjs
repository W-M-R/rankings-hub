import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, cpSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeJson, sha, byteLength } from './util.mjs';
import {
  decodeV1,
  stableBuild,
  sameBuild,
  canAdvance,
  defaults,
  isDay,
  isGroup,
  isText,
  isAppVersion,
  itemOK,
  isUrl,
  older,
} from '../../app/contract-v1.js';
import { makePacks, verifyPacks, makeDelta, verifyDelta, deltaName } from './packs.mjs';
import { releaseOK } from '../../app/client-v1.js';
const read = (p) => readFileSync(p, 'utf8');
const json = (p) => JSON.parse(read(p));
const meta = (text) => ({ bytes: byteLength(text), sha256: sha(text) });
const coreGroups =
  'early steady cross revival gap geo paid pain alt ai new dev free money design trends'.split(' ');
const codes = new Intl.DisplayNames(['zh-Hans'], { type: 'region' });
function regionNames(brief) {
  const codesUsed = new Set(
    [
      ...Object.values(brief.markets || {}).flat(),
      ...brief.items.flatMap((x) => [x.cc, ...(x.markets || [])]),
    ]
      .filter(Boolean)
      .map((c) => c.toUpperCase()),
  );
  const zh = { CN: '中国大陆', HK: '中国香港', MO: '中国澳门', TW: '中国台湾' };
  return Object.fromEntries(
    [...codesUsed].sort().map((c) => {
      assert.match(c, /^[A-Z]{2}$/);
      return [c, zh[c] || codes.of(c) || c];
    }),
  );
}
function configCheck(config) {
  assert.equal(config?.schemaVersion, 1);
  assert(
    isAppVersion(config.minimumAppVersion) && isAppVersion(config.latestAppVersion),
    'invalid app version',
  );
  assert(!older(config.latestAppVersion, config.minimumAppVersion), 'minimum exceeds latest');
  for (const feature of Object.keys(defaults.features))
    assert.equal(typeof config.features?.[feature], 'boolean', feature);
}
function validateSnapshot(data) {
  configCheck(data.config);
  const decoded = decodeV1(data, data.config.latestAppVersion);
  assert(!decoded.degraded, 'invalid item, label, or pick');
  assert.equal(new Set(data.picks).size, data.picks.length, 'duplicate picks');
  for (const group of coreGroups) assert(isText(data.labels[group]), 'lost v1 category ' + group);
  for (const name of Object.keys(data.labels)) assert(isGroup(name));
  const ids = new Set(data.items.map((x) => x.id));
  for (const x of data.items) {
    assert(
      isText(x.source) && typeof x.proof === 'string' && typeof x.summary === 'string',
      'invalid card ' + x.id,
    );
    assert(Array.isArray(x.tags) && x.tags.every(isText), 'invalid tags ' + x.id);
    assert(
      Array.isArray(x.links) && x.links.every((p) => Array.isArray(p) && isText(p[0]) && isUrl(p[1])),
      'invalid links ' + x.id,
    );
    assert(Array.isArray(x.related) && x.related.every((id) => ids.has(id)), 'broken relation ' + x.id);
    if (x.cc != null)
      assert(/^[a-z]{2}$/.test(x.cc) && isText(data.regions[x.cc.toUpperCase()]), 'region ' + x.id);
    if (x.series != null)
      assert(
        Array.isArray(x.series) &&
          x.series.every((p) => Array.isArray(p) && isDay(p[0]) && Number.isFinite(p[1])),
        'invalid series',
      );
    if (x.group === 'steady')
      assert(
        [3, 7, 14].includes(x.window) &&
          Number.isFinite(x.stats?.[x.window]?.delta) &&
          Number.isInteger(x.stats[x.window].up),
        'invalid trend',
      );
  }
  const history = new Set([data.day]);
  for (const a of data.archive) {
    assert(
      isDay(a.day) &&
        a.day < data.day &&
        !history.has(a.day) &&
        Array.isArray(a.items) &&
        a.items.every(itemOK),
      'invalid history',
    );
    history.add(a.day);
  }
}
function card({ id, key, group, title, source, url, proof, tags, cc, window }) {
  return {
    id,
    key,
    group,
    title,
    source,
    url,
    proof,
    tags,
    ...(cc ? { cc } : {}),
    ...(window ? { window } : {}),
  };
}
function filesFor(snapshot) {
  const { items, labels, picks, day, config, regions, archive } = snapshot;
  const byId = new Map(items.map((x) => [x.id, x]));
  const featured = picks.map((id) => card(byId.get(id)));
  const files = {
    'config.json': config,
    'regions.json': { regions },
    'home.json': { day, items: featured },
    'snapshot.json': snapshot,
  };
  const categories = [];
  for (const [id, title] of Object.entries(labels)) {
    const group = items.filter((x) => x.group === id);
    const ranking = 'rankings/' + id + '.json',
      detail = 'details/' + id + '.json';
    categories.push({ id, title, count: group.length, ranking, detail });
    files[ranking] = { group: id, items: group.map(card) };
    files[detail] = { group: id, items: group };
  }
  files['categories.json'] = { categories };
  const history = [{ day, items: featured }, ...archive];
  files['history/index.json'] = { days: history.map((a) => a.day) };
  for (const a of history) files['history/' + a.day + '.json'] = a;
  return files;
}
function plan(brief, config, distribution) {
  assert(stableBuild(distribution) || distribution?.channel === 'preview', 'invalid channel or release tag');
  const snapshot = { ...brief, schemaVersion: 1, distribution, config, regions: regionNames(brief) };
  validateSnapshot(snapshot);
  const payloads = filesFor(snapshot);
  // Include every generated view and config in the ID, even for a same-minute rebuild.
  const id = sha(JSON.stringify(payloads)),
    version = brief.version;
  const files = Object.fromEntries(
    Object.entries(payloads).map(([path, v]) => [
      path,
      { ...v, schemaVersion: 1, version, releaseId: id, distribution },
    ]),
  );
  return { id, version, files };
}
function inspectRelease(root, r, aliases = false) {
  assert(releaseOK(r), 'invalid release descriptor');
  const indexText = read(join(root, r.path));
  assert.deepEqual(meta(indexText), { bytes: r.bytes, sha256: r.sha256 }, 'index integrity');
  const doc = JSON.parse(indexText),
    paths = Object.keys(doc.files);
  const header = (v) =>
    assert(
      v.schemaVersion === 1 &&
        v.releaseId === r.id &&
        v.version === r.version &&
        sameBuild(v.distribution, r.distribution),
      'mixed releases',
    );
  header(doc);
  assert(paths.includes('snapshot.json'), 'no snapshot');
  const payloads = {};
  for (const path of paths) {
    assert(/^(?:(?:rankings|details|history)\/)?[a-z0-9_-]+\.json$/.test(path), 'unsafe path');
    const text = read(join(root, dirname(r.path), path));
    assert.deepEqual(meta(text), doc.files[path], 'integrity ' + path);
    if (aliases) assert(read(join(root, path)) === text, 'stale alias ' + path);
    payloads[path] = JSON.parse(text);
    header(payloads[path]);
  }
  if (r.bundles) verifyPacks(join(root, dirname(r.path)), r.bundles);
  validateSnapshot(payloads['snapshot.json']);
  return payloads;
}
export function verifyApi(root, brief, config, expectedBuild) {
  const m = json(join(root, 'manifest.json'));
  assert.equal(m.schemaVersion, 1);
  assert.deepEqual(
    json(join(root, 'latest.json')),
    { revision: m.current.revision, id: m.current.id },
    'stale refresh hint',
  );
  const payloads = inspectRelease(root, m.current, true);
  assert.equal(m.current.bundles?.format, 1, 'missing packed snapshot');
  if (expectedBuild) assert(sameBuild(m.current.distribution, expectedBuild), 'unexpected build');
  const expected = plan(brief, config, m.current.distribution);
  assert.equal(m.current.id, expected.id, 'stale release');
  assert.deepEqual(payloads, expected.files, 'views differ from source');
  if (m.current.delta) assert(m.previous, 'delta requires a base');
  if (m.previous !== null) {
    assert(m.previous.revision < m.current.revision && m.previous.id !== m.current.id, 'invalid rollback');
    const old = inspectRelease(root, m.previous);
    if (m.current.delta)
      verifyDelta(join(root, dirname(m.current.path)), m.current.delta, old['snapshot.json']);
  }
  return m;
}
export function publishApi({
  root,
  brief,
  config,
  previous = root,
  requirePrevious = false,
  distribution = { channel: 'preview' },
}) {
  const { id, version, files } = plan(brief, config, distribution);
  const file = join(previous, 'manifest.json');
  const prior = existsSync(file) ? json(file) : null;
  if (requirePrevious || existsSync(previous)) assert(prior?.schemaVersion === 1, 'previous v1 unavailable');
  if (prior) {
    inspectRelease(previous, prior.current, true);
    if (stableBuild(distribution))
      assert(
        canAdvance(prior.current.distribution, distribution),
        'release downgrade, preview promotion or tag moved',
      );
    assert(Number.isSafeInteger(prior.current.revision + 1), 'invalid revision');
    assert(Date.parse(version) >= Date.parse(prior.current.version), 'refusing to publish older data');
  }
  const same = prior?.current.id === id;
  const rollback = same ? prior.previous : (prior?.current ?? null);
  const revision = same ? prior.current.revision : (prior?.current.revision ?? 0) + 1;
  const stage = mkdtempSync(join(dirname(root), '.api-stage-'));
  const next = join(stage, 'next'),
    backup = join(stage, 'old');
  try {
    const path = 'releases/' + id + '/index.json';
    const index = { schemaVersion: 1, releaseId: id, version, distribution, files: {} };
    for (const [name, body] of Object.entries(files)) {
      const text = writeJson(join(next, dirname(path), name), body);
      index.files[name] = meta(text);
      writeJson(join(next, name), body);
    }
    const indexText = writeJson(join(next, path), index);
    const dir = join(next, dirname(path));
    let bundles;
    if (same && prior.current.bundles) {
      // Preserve already published bytes across changes to the system compression library.
      bundles = prior.current.bundles;
      for (const codec of ['br', 'gz']) {
        const name = 'bundle-v1.' + codec + '.bin';
        cpSync(join(previous, dirname(path), name), join(dir, name));
      }
    } else bundles = makePacks(dir, indexText, files['snapshot.json']);
    const current = { id, path, revision, version, distribution, ...meta(indexText), bundles };
    if (rollback) {
      assert(releaseOK(rollback));
      const older = dirname(rollback.path);
      cpSync(join(previous, older), join(next, older), { recursive: true });
      if (same && prior.current.delta) {
        current.delta = prior.current.delta;
        for (const codec of ['br', 'gz']) {
          const name = deltaName(rollback.id, codec);
          cpSync(join(previous, dirname(path), name), join(dir, name));
        }
      } else if (!same) {
        const delta = makeDelta(
          dir,
          indexText,
          files['snapshot.json'],
          json(join(next, older, 'snapshot.json')),
          bundles,
        );
        if (delta) current.delta = delta;
      }
    }
    writeJson(join(next, 'latest.json'), { revision: current.revision, id: current.id });
    writeJson(join(next, 'manifest.json'), { schemaVersion: 1, current, previous: rollback }, true);
    const verified = verifyApi(next, brief, config);
    if (existsSync(root)) renameSync(root, backup);
    try {
      renameSync(next, root);
    } catch (e) {
      if (existsSync(backup)) renameSync(backup, root);
      throw e;
    }
    return verified;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
