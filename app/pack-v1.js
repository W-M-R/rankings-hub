// Wire format 1: plain v1 index, LF, then the snapshot with a columnar items table.
// Array-valued rows retain their original key order so v1 hashes still cover exact JSON bytes.
const maxPacked = 8 * 1024 * 1024;
export const maxPlain = 24 * 1024 * 1024;
const shaOK = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
export function assetName(meta, codec) {
  if (!['br', 'gz'].includes(codec) || !shaOK(meta?.sha256)) throw Error('pack name');
  return 'rankings-' + meta.sha256 + '.jsonl.' + codec;
}
// Reuse fields only from the verified, unfiltered snapshot. Keep the new key order
// so reconstructed snapshots have precisely the same bytes as the JSON endpoint.
function expandDelta({ from, fields, changed }, base) {
  if (
    !Array.isArray(base?.items) ||
    !shaOK(from) ||
    base.releaseId !== from ||
    !Array.isArray(fields) ||
    fields.length > 256
  )
    throw Error('delta header');
  const data = Object.create(null);
  for (const key of fields) {
    if (typeof key !== 'string' || Object.hasOwn(data, key)) throw Error('delta field');
    if (Object.hasOwn(changed, key)) data[key] = changed[key];
    else if (Object.hasOwn(base, key)) data[key] = base[key];
    else throw Error('delta absent');
  }
  if (Array.isArray(changed.archive)) {
    const used = new Set();
    data.archive = changed.archive.map((value) => {
      if (!Number.isInteger(value)) return value;
      if (used.has(value) || !base.archive?.[value]) throw Error('delta archive');
      used.add(value);
      return base.archive[value];
    });
  }
  if (data.items === base.items) return JSON.stringify(data);
  const [shapes, layout, columns, parents] = data.items;
  if (
    !Array.isArray(layout) ||
    !Array.isArray(parents) ||
    parents.length !== layout.length ||
    layout.length > 50000 ||
    !Array.isArray(shapes) ||
    !columns ||
    typeof columns !== 'object'
  )
    throw Error('delta layout');
  const seen = new Set(),
    cursor = Object.create(null);
  const items = layout.map((shape, i) => {
    const parent = parents[i],
      prev = base.items[parent];
    if (!Number.isInteger(parent) || (parent !== -1 && (!prev || seen.has(parent))))
      throw Error('delta base');
    if (parent !== -1) seen.add(parent);
    if (!Number.isInteger(shape) || !Array.isArray(shapes[shape])) throw Error('delta shape');
    const [keys, reuse] = shapes[shape];
    if (
      !Array.isArray(keys) ||
      keys.length > 256 ||
      typeof reuse !== 'string' ||
      reuse.length !== keys.length
    )
      throw Error('delta fields');
    const row = Object.create(null);
    for (let j = 0; j < keys.length; j++) {
      const key = keys[j];
      if (typeof key !== 'string' || Object.hasOwn(row, key)) throw Error('delta key');
      if (reuse[j] === '1') {
        if (!prev || !Object.hasOwn(prev, key)) throw Error('delta missing');
        row[key] = prev[key];
      } else {
        const pos = cursor[key] || 0;
        if (
          reuse[j] !== '0' ||
          !Object.hasOwn(columns, key) ||
          !Array.isArray(columns[key]) ||
          pos >= columns[key].length
        )
          throw Error('delta column');
        row[key] = columns[key][pos];
        cursor[key] = pos + 1;
      }
    }
    if (row.id === null) row.id = row.group + '-' + row.key;
    if (prev && row.id !== prev.id) throw Error('delta identity');
    return row;
  });
  for (const k of Object.keys(columns)) if (columns[k].length !== cursor[k]) throw Error('delta overflow');
  for (const item of items) {
    if (!Array.isArray(item.related)) throw Error('delta links');
    item.related = item.related.map((i) => {
      if (typeof i === 'string') return i;
      if (!Number.isInteger(i) || !items[i]) throw Error('delta link');
      return items[i].id;
    });
  }
  data.items = items;
  return JSON.stringify(data);
}
export function expandPack(text, base) {
  const at = text.indexOf('\n');
  if (at < 1) throw Error('pack header');
  const data = JSON.parse(text.slice(at + 1));
  if (base) return { index: text.slice(0, at), body: expandDelta(data, base) };
  const [shapes, layout, columns] = data.items;
  if (!Array.isArray(shapes) || !Array.isArray(layout) || layout.length > 50000) throw Error('pack rows');
  const cursor = Object.create(null);
  const items = layout.map((i) => {
    const keys = shapes[i];
    if (!Number.isInteger(i) || !Array.isArray(keys) || keys.length > 256) throw Error('pack shape');
    const row = Object.create(null);
    for (const k of keys) {
      if (typeof k !== 'string' || !Array.isArray(columns[k])) throw Error('pack column');
      const j = cursor[k] || 0;
      if (j >= columns[k].length) throw Error('short column');
      row[k] = columns[k][j];
      cursor[k] = j + 1;
    }
    if (row.id === null) row.id = row.group + '-' + row.key;
    return row;
  });
  for (const item of items) {
    item.related = item.related.map((i) => {
      if (!Number.isInteger(i) || !items[i]) throw Error('pack reference');
      return items[i].id;
    });
  }
  data.items = items;
  return { index: text.slice(0, at), body: JSON.stringify(data) };
}
async function limited(stream, limit) {
  const reader = stream.getReader(),
    parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw Error('pack size');
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}
export async function fetchBytes(url, timeout, bytes) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal, credentials: 'omit' });
    if (!res.ok) throw Error('pack http ' + res.status);
    if (res.body?.getReader) return await limited(res.body, bytes);
    if (Number(res.headers.get('content-length')) > bytes) throw Error('pack size');
    const result = new Uint8Array(await res.arrayBuffer());
    if (result.byteLength > bytes) throw Error('pack size');
    return result;
  } finally {
    clearTimeout(timer);
  }
}
const zlib = globalThis.process?.getBuiltinModule?.('node:zlib');
export const preferredCodec = zlib?.brotliDecompressSync ? 'br' : 'gz';
export async function inflatePack(bytes, codec, limit) {
  if (zlib) {
    const inflate = codec === 'br' ? zlib.brotliDecompressSync : zlib.gunzipSync;
    return inflate(bytes, { maxOutputLength: limit });
  }
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream(codec === 'gz' ? 'gzip' : 'brotli'));
  return limited(stream, limit);
}
export async function readPack({ url, codec, meta, binary, inflate, timeout, digest, base }) {
  if (
    !shaOK(meta?.sha256) ||
    !Number.isSafeInteger(meta.bytes) ||
    meta.bytes < 1 ||
    meta.bytes > (codec === 'http' ? maxPlain : maxPacked)
  )
    throw Error('pack metadata');
  const payload = await binary(url, timeout, meta.bytes);
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  if (bytes.byteLength !== meta.bytes || (await digest(bytes)) !== meta.sha256) throw Error('pack integrity');
  const plain = codec === 'http' ? bytes : await inflate(bytes, codec, maxPlain);
  if (!plain?.byteLength || plain.byteLength > maxPlain) throw Error('pack output');
  return expandPack(new TextDecoder('utf-8', { fatal: true }).decode(plain), base);
}
