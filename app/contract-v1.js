// v1 is additive. Keep the reader independent of Node and of the collector's data model.
export const appVersion = '1.0.0';
// Release of the publisher, independent of the native app version and daily batch.
export const stableBuild = (d) =>
  d?.channel === 'stable' &&
  typeof d.tag === 'string' &&
  /^v1\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(d.tag) &&
  typeof d.commit === 'string' &&
  /^[0-9a-f]{40}$/.test(d.commit);
export function sameBuild(a, b) {
  return a?.channel === b?.channel && a?.tag === b?.tag && a?.commit === b?.commit;
}
export function canAdvance(from, to) {
  if (!stableBuild(to)) return false;
  if (!from) return true;
  return stableBuild(from) && (sameBuild(from, to) || older(from.tag.slice(1), to.tag.slice(1)));
}
export const defaults = {
  schemaVersion: 1,
  minimumAppVersion: '1.0.0',
  latestAppVersion: '1.0.0',
  features: { github: true, apps: true, opportunities: true, ai: true },
};
export const isText = (v) => typeof v === 'string' && v.trim().length > 0;
export const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const isDay = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
export const isVersion = (v) =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?Z$/.test(v) &&
  Number.isFinite(Date.parse(v));
export const isAppVersion = (v) => typeof v === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v);
const reserved = new Set([
  'daily',
  'following',
  'saved',
  'archive',
  'sources',
  'hidden',
  'search',
  'feed',
  'constructor',
  'prototype',
  '__proto__',
]);
export const isGroup = (k) => typeof k === 'string' && /^[a-z][a-z0-9_-]*$/.test(k) && !reserved.has(k);
export const isId = (k) => typeof k === 'string' && /^[\w:.-]+$/.test(k) && !Object.hasOwn(Object.prototype, k);
export const isUrl = (u) => {
  try {
    return typeof u === 'string' && /^https?:\/\//i.test(u) && !!new URL(u).hostname;
  } catch {
    return false;
  }
};
export function older(a, b) {
  const rhs = b.split('.').map(Number);
  return (
    (a
      .split('.')
      .map((x, i) => Number(x) - rhs[i])
      .find(Boolean) || 0) < 0
  );
}
const array = (x) => (Array.isArray(x) ? x : []);
const count = (x) => Number.isSafeInteger(x) && x >= 0;
const link = (p) => Array.isArray(p) && isText(p[0]) && isUrl(p[1]);
const point = (p) => Array.isArray(p) && isDay(p[0]) && Number.isFinite(p[1]);
export const itemOK = (x) =>
  isObject(x) && isId(x.id) && isId(x.key) && isGroup(x.group) && isText(x.title) && isUrl(x.url);
export function configFor(value) {
  if (value?.schemaVersion != null && value.schemaVersion !== 1) throw Error('schema');
  const config = { ...defaults, features: { ...defaults.features } };
  for (const field of ['minimumAppVersion', 'latestAppVersion']) {
    if (isAppVersion(value?.[field])) config[field] = value[field];
  }
  for (const k of Object.keys(defaults.features))
    if (typeof value?.features?.[k] === 'boolean') config.features[k] = value.features[k];
  return config;
}
function row(x) {
  const item = {
    ...x,
    summary: typeof x.summary === 'string' ? x.summary : '',
    source: isText(x.source) ? x.source : '其他来源',
    tags: array(x.tags).filter(isText),
    links: array(x.links).filter(link),
    related: array(x.related).filter(isId),
    series: array(x.series).filter(point),
    markets: Array.isArray(x.markets) ? x.markets.filter(isText) : undefined,
    cc: typeof x.cc === 'string' && /^[a-z]{2}$/i.test(x.cc) ? x.cc.toLowerCase() : undefined,
    window: [3, 7, 14].includes(x.window) ? x.window : undefined,
    stats: Object.fromEntries(
      Object.entries(isObject(x.stats) ? x.stats : {}).filter(
        ([, s]) => count(s?.up) && Number.isFinite(s?.delta),
      ),
    ),
  };
  const r = x.reviews;
  if (!(
    count(r?.total) &&
    count(r?.low) &&
    Array.isArray(r.groups) &&
    r.groups.every((g) => isText(g?.name) && count(g.count))
  ))
    delete item.reviews;
  return item;
}
function enabled(x, f) {
  if (x.group === 'ai') return f.ai;
  if (['early', 'revival', 'cross'].includes(x.group)) return f.github;
  if (x.group === 'steady') return x.cc ? f.apps : f.github;
  if (['gap', 'paid', 'geo'].includes(x.group)) return f.opportunities && f.apps;
  if (['pain', 'alt'].includes(x.group)) return f.opportunities;
  return true;
}
function followup(f) {
  return count(f?.regions) &&
    isDay(f.from) &&
    [5, 10, 20, 30].every((n) => {
      const v = f.values?.[n];
      return count(v?.apps) && Array.isArray(v.counts) && v.counts.length === 3 && v.counts.every(count);
    })
    ? f
    : {};
}
export function decodeV1(data, version = appVersion) {
  if (data?.schemaVersion !== 1) throw Error('schema');
  const config = configFor(data.config);
  if (!isAppVersion(version) || older(version, config.minimumAppVersion)) throw Error('upgrade');
  if (
    !isDay(data.day) ||
    !isVersion(data.version) ||
    !data.version.startsWith(data.day) ||
    !isObject(data.labels) ||
    !Array.isArray(data.items) ||
    !data.items.length ||
    !Array.isArray(data.picks) ||
    !data.picks.length
  )
    throw Error('snapshot');
  const allLabels = Object.fromEntries(Object.entries(data.labels).filter(([k, v]) => isGroup(k) && isText(v)));
  const ids = new Set();
  const valid = data.items.filter((x) => {
    if (!itemOK(x) || !Object.hasOwn(allLabels, x.group) || ids.has(x.id)) return false;
    ids.add(x.id);
    return true;
  });
  if (!valid.length || !data.picks.some((id) => ids.has(id))) throw Error('empty');
  const degraded =
    valid.length !== data.items.length ||
    data.picks.some((id) => !ids.has(id)) ||
    Object.keys(allLabels).length !== Object.keys(data.labels).length;
  const items = valid.filter((x) => enabled(x, config.features)).map(row);
  if (!items.length) throw Error('empty');
  const active = new Set(items.map((x) => x.id));
  for (const x of items) x.related = x.related.filter((id) => active.has(id));
  const groups = new Set(items.map((x) => x.group));
  const labels = Object.fromEntries(
    Object.entries(allLabels).filter(
      ([k]) =>
        groups.has(k) ||
        (k === 'steady'
          ? config.features.github || config.features.apps
          : enabled({ group: k }, config.features)),
    ),
  );
  const picks = data.picks.filter((id) => active.has(id));
  if (!picks.length) picks.push(items[0].id);
  const markets = {
    apple: array(data.markets?.apple).filter(isText),
    google: array(data.markets?.google).filter(isText),
  };
  const regions = Object.fromEntries(
    Object.entries(isObject(data.regions) ? data.regions : {}).filter(
      ([k, v]) => /^[A-Z]{2}$/.test(k) && isText(v),
    ),
  );
  const archive = array(data.archive)
    .filter((a) => isDay(a?.day))
    .map((a) => ({
      day: a.day,
      items: array(a.items).filter((x) => itemOK(x) && enabled(x, config.features)),
    }));
  const themes = config.features.opportunities
    ? array(data.themes).filter((t) => isText(t?.tag) && count(t.count))
    : [];
  const sources = array(data.sources).filter((s) => isText(s?.source));
  return {
    degraded,
    db: {
      ...data,
      config,
      items,
      picks,
      labels,
      allLabels,
      archive,
      themes,
      sources,
      markets,
      regions,
      directory: array(data.directory).filter(link),
      followup: config.features.apps ? followup(data.followup) : {},
      aiCount: items.filter((x) => x.analysis).length,
      translated: items.filter((x) => x.note && !x.analysis).length,
    },
  };
}

export { row as normalizeItem };
