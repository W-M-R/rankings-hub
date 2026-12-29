import { join } from 'node:path';
import { renameSync } from 'node:fs';
import { readJson, sha, writeJson } from '../lib/util.mjs';

// Bounded to the latest successful run. Never publish titles, embeddings or the model cache.
export async function encodeCached({ inputs, directory, version, infer, width = 384 }) {
  const file = join(directory, 'vectors-v1.json');
  const previous = readJson(file, null);
  const warm = previous?.version === version ? previous.rows : null;
  const rows = Object.create(null);
  const keys = inputs.map((value) => sha(value));
  const missing = new Map();
  for (const [i, key] of keys.entries()) {
    const cached = warm?.[key];
    if (typeof cached === 'string' && cached.length === Math.ceil((width * 4) / 3) * 4) {
      const data = Buffer.from(cached, 'base64');
      if (data.length === width * 4) {
        const vector = new Float32Array(Uint8Array.from(data).buffer);
        if (vector.every(Number.isFinite)) rows[key] = vector;
      }
    }
    if (!rows[key]) missing.set(key, inputs[i]);
  }
  if (missing.size) {
    const computed = await infer([...missing.values()]);
    let i = 0;
    for (const key of missing.keys()) {
      const row = new Float32Array(computed[i++]);
      if (row.length !== width || !row.every(Number.isFinite)) throw Error('Invalid embedding');
      rows[key] = row;
    }
  }
  const encoded = Object.fromEntries(
    Object.entries(rows).map(([k, v]) => [k, Buffer.from(v.buffer).toString('base64')]),
  );
  try {
    const tmp = file + '.' + process.pid;
    writeJson(tmp, { version, rows: encoded });
    renameSync(tmp, file);
  } catch {
    console.warn('Embedding cache unavailable. Keeping computed results.');
  }
  return { vectors: keys.map((key) => rows[key]), computed: missing.size };
}
