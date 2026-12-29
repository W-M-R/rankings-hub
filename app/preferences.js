import { isGroup, isObject, itemOK, normalizeItem } from './contract-v1.js';

const lists = ['saved', 'follow', 'hidden'];
const format = 'rankings-hub/preferences/v1';
function check(value) {
  if (!value) throw Error('Invalid preferences');
}
export function exportPrefs(prefs) {
  const { groups, terms, gain, saved, follow, hidden } = prefs;
  return JSON.stringify({ format, groups, terms, gain, saved, follow, hidden });
}
function archived(value) {
  check(isObject(value));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      check(itemOK(item) && key === item.key && Array.isArray(item.tags));
      const x = normalizeItem(item);
      // A saved project may no longer appear in the latest feed.
      const clean = Object.fromEntries(
        Object.entries(x).filter(
          ([field, v]) =>
            [
              'id',
              'key',
              'source',
              'title',
              'url',
              'group',
              'summary',
              'unit',
              'proof',
              'note',
              'guide',
              'next',
              'plan',
              'date',
              'asOf',
              'language',
              'license',
              'genre',
              'cc',
            ].includes(field) && typeof v === 'string',
        ),
      );
      Object.assign(clean, {
        tags: x.tags,
        markets: x.markets,
        related: x.related,
        window: x.window,
        links: x.links.map(([title, url]) => [title, url]),
        series: x.series.map(([day, count, reviews]) =>
          Number.isFinite(reviews) ? [day, count, reviews] : [day, count],
        ),
        stats: Object.fromEntries(
          Object.entries(x.stats).map(([period, { up, delta }]) => [period, { up, delta }]),
        ),
      });
      if (x.reviews) {
        const { total, low, groups } = x.reviews;
        clean.reviews = { total, low, groups: groups.map(({ name, count }) => ({ name, count })) };
      }
      if (x.semantic === true) clean.semantic = true;
      if (isObject(x.analysis)) {
        clean.analysis = Object.fromEntries(
          Object.entries(x.analysis).filter(
            ([k, v]) => ['summary', 'next', 'plan'].includes(k) && typeof v === 'string',
          ),
        );
      }
      return [key, clean];
    }),
  );
}
export function mergePrefs(current, text) {
  const data = JSON.parse(text);
  check(data?.format === format && Array.isArray(data.groups) && data.groups.every(isGroup));
  check(typeof data.terms === 'string' && data.terms.length <= 220 && [5, 10, 20, 30].includes(data.gain));
  const terms = [
    ...new Set(
      [current.terms, data.terms]
        .join(',')
        .split(/[，,\n]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  const next = {
    groups: [...new Set([...current.groups, ...data.groups])],
    terms: terms.join('，'),
    gain: current.gain === 10 ? data.gain : current.gain,
  };
  if (next.terms.length > 220) throw Error('keywords');
  for (const key of lists) next[key] = { ...archived(data[key]), ...current[key] };
  return next;
}
