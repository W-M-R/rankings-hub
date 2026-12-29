// Wire format 1: plain v1 index, LF, then the snapshot with a columnar items table.
// Array-valued rows retain their original key order so v1 hashes still cover exact JSON bytes.
const maxPacked = 8 * 1024 * 1024;
export const maxPlain = 24 * 1024 * 1024;
const shaOK = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
export function assetName(meta, codec) {
  if (!['br', 'gz'].includes(codec) || !shaOK(meta?.sha256)) throw Error('pack name');
  return 'rankings-' + meta.sha256 + '.jsonl.' + codec;
}
export function expandPack(text) {
  const at = text.indexOf('\n');
  if (at < 1) throw Error('pack header');
  const data = JSON.parse(text.slice(at + 1));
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
    return new Uint8Array(await res.arrayBuffer());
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
export async function readPack({ url, codec, meta, binary, inflate, timeout, digest }) {
  if (!shaOK(meta?.sha256) || !Number.isSafeInteger(meta.bytes) || meta.bytes < 1 || meta.bytes > maxPacked)
    throw Error('pack metadata');
  const payload = await binary(url, timeout, meta.bytes);
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  if (bytes.byteLength !== meta.bytes || (await digest(bytes)) !== meta.sha256) throw Error('pack integrity');
  const plain = await inflate(bytes, codec, maxPlain);
  if (!plain?.byteLength || plain.byteLength > maxPlain) throw Error('pack output');
  return expandPack(new TextDecoder('utf-8', { fatal: true }).decode(plain));
}
