import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync, constants } from 'node:zlib';
import { sha } from './util.mjs';
import { expandPack, maxPlain } from '../../app/pack-v1.js';
export function compactItems(items) {
  const shapes = [],
    positions = new Map(),
    columns = Object.create(null);
  const ids = new Map(items.map((x, i) => [x.id, i]));
  const layout = items.map((row) => {
    const keys = Object.keys(row),
      signature = JSON.stringify(keys);
    if (!positions.has(signature)) positions.set(signature, shapes.push(keys) - 1);
    for (const key of keys) {
      let value = row[key];
      if (key === 'id' && value === row.group + '-' + row.key) value = null;
      if (key === 'related') value = value.map((id) => ids.get(id));
      (columns[key] ??= []).push(value);
    }
    return positions.get(signature);
  });
  return [shapes, layout, columns];
}
export const packFile = (dir, codec) => join(dir, 'bundle-v1.' + codec + '.bin');
export function makePacks(dir, index, snapshot) {
  const data = { ...snapshot, items: compactItems(snapshot.items) };
  const text = index + '\n' + JSON.stringify(data);
  const bundles = { format: 1 };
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
    const decoded = expandPack(packed);
    assert(decoded.index === index && decoded.body === body, codec + ' pack changed the original JSON');
  }
}
