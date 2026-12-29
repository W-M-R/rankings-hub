import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync, constants } from 'node:zlib';
import { sha } from './util.mjs';
import { expandPack, maxPlain } from '../../app/pack-v1.js';
export function compactItems(items, previous) {
  const shapes = [],
    positions = new Map(),
    columns = Object.create(null);
  const ids = new Map(items.map((x, i) => [x.id, i]));
  const known = new Map((previous?.items ?? []).map((row, i) => [row.id, i]));
  const parents = [];
  const layout = items.map((row) => {
    const parent = known.get(row.id) ?? -1;
    const old = previous?.items[parent];
    parents.push(parent);
    const keys = Object.keys(row),
      reuse = keys
        .map((k) =>
          old && Object.hasOwn(old, k) && JSON.stringify(row[k]) === JSON.stringify(old[k]) ? '1' : '0',
        )
        .join(''),
      shape = previous ? [keys, reuse] : keys,
      signature = JSON.stringify(shape);
    if (!positions.has(signature)) positions.set(signature, shapes.push(shape) - 1);
    for (const [j, key] of keys.entries()) {
      if (reuse[j] === '1') continue;
      let value = row[key];
      if (key === 'id' && value === row.group + '-' + row.key) value = null;
      if (key === 'related') value = value.map((id) => ids.get(id));
      (columns[key] ??= []).push(value);
    }
    return positions.get(signature);
  });
  return previous ? [shapes, layout, columns, parents] : [shapes, layout, columns];
}
export const packFile = (dir, codec) => join(dir, 'bundle-v1.' + codec + '.bin');
const plainMeta = (text) => ({ bytes: Buffer.byteLength(text), sha256: sha(text) });
const encodeBrotli = (text, quality) =>
  brotliCompressSync(text, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: quality,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    },
  });
export function makePacks(dir, index, snapshot) {
  const data = { ...snapshot, items: compactItems(snapshot.items) };
  const text = index + '\n' + JSON.stringify(data);
  const bundles = { format: 1 };
  if (process.env.HUB_HTTP_BR === '1') bundles.httpBr = plainMeta(text);
  for (const codec of ['br', 'gz']) {
    const bytes =
      codec === 'br'
        ? brotliCompressSync(text, {
            params: {
              [constants.BROTLI_PARAM_QUALITY]: 11,
              [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
            },
          })
        : gzipSync(text, { level: 9 });
    assert(bytes.byteLength <= 8 * 1024 * 1024, 'compressed snapshot too large');
    writeFileSync(packFile(dir, codec), bytes);
    bundles[codec] = { bytes: bytes.byteLength, sha256: sha(bytes) };
  }
  return bundles;
}
export function verifyPacks(dir, bundles) {
  assert.equal(bundles?.format, 1, 'pack format');
  const index = readFileSync(join(dir, 'index.json'), 'utf8');
  const body = readFileSync(join(dir, 'snapshot.json'), 'utf8');
  for (const codec of ['br', 'gz']) {
    const data = readFileSync(packFile(dir, codec));
    assert.deepEqual({ bytes: data.length, sha256: sha(data) }, bundles[codec], 'corrupt ' + codec + ' pack');
    const inflate = codec === 'br' ? brotliDecompressSync : gunzipSync;
    const packed = inflate(data, { maxOutputLength: maxPlain }).toString('utf8');
    if (bundles.httpBr) assert.deepEqual(plainMeta(packed), bundles.httpBr);
    const decoded = expandPack(packed);
    assert(decoded.index === index && decoded.body === body, codec + ' pack changed the original JSON');
  }
}

export function deltaName(from, codec) {
  assert(/^[0-9a-f]{64}$/.test(from) && ['br', 'gz'].includes(codec));
  return 'delta-v1-' + from + '.' + codec + '.bin';
}
export function makeDelta(dir, index, snapshot, previous, bundles) {
  const from = previous.releaseId;
  const data = { from, fields: Object.keys(snapshot), changed: Object.create(null) };
  for (const key of data.fields) {
    const value = snapshot[key];
    if (JSON.stringify(previous[key]) === JSON.stringify(value)) continue;
    if (key === 'items') data.changed.items = compactItems(value, previous);
    else if (key === 'archive' && Array.isArray(value)) {
      const old = new Map((previous.archive || []).map((item, i) => [JSON.stringify(item), i]));
      data.changed.archive = value.map((item) => old.get(JSON.stringify(item)) ?? item);
    } else data.changed[key] = value;
  }
  const text = index + '\n' + JSON.stringify(data);
  if (Buffer.byteLength(text) > maxPlain) return null;
  const packed = { gz: gzipSync(text, { level: 9 }) };
  if (packed.gz.length >= bundles.gz.bytes * 0.9) return null;
  packed.br = encodeBrotli(text, 9);
  if (packed.br.length >= bundles.br.bytes * 0.9) return null;
  const delta = { format: 1, from };
  if (bundles.httpBr) delta.httpBr = plainMeta(text);
  for (const codec of ['br', 'gz']) {
    const bytes = packed[codec];
    writeFileSync(join(dir, deltaName(from, codec)), bytes);
    delta[codec] = { bytes: bytes.length, sha256: sha(bytes) };
  }
  return delta;
}
export function verifyDelta(dir, delta, previous) {
  assert.equal(delta.format, 1);
  assert.equal(delta.from, previous.releaseId);
  const body = readFileSync(join(dir, 'snapshot.json'), 'utf8');
  const index = readFileSync(join(dir, 'index.json'), 'utf8');
  for (const codec of ['br', 'gz']) {
    const packed = readFileSync(join(dir, deltaName(delta.from, codec)));
    assert.deepEqual({ bytes: packed.length, sha256: sha(packed) }, delta[codec], 'corrupt delta');
    const inflate = codec === 'br' ? brotliDecompressSync : gunzipSync;
    const text = inflate(packed, { maxOutputLength: maxPlain }).toString('utf8');
    if (delta.httpBr) assert.deepEqual(plainMeta(text), delta.httpBr);
    const result = expandPack(text, previous);
    assert(result.index === index && result.body === body, 'delta reconstruction mismatch');
  }
}
