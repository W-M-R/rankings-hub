import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeCached } from '../tools/language/vector-cache.mjs';
test('only new inputs are embedded, in the right order, and model upgrades invalidate the cache', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'radar-vectors-'));
  t.after(() => rmSync(directory, { force: true, recursive: true }));
  const infer = async (list) => list.map((s) => [s.length, -s.length]);
  const encode = (inputs, version = 'a') => encodeCached({ directory, version, inputs, width: 2, infer });
  assert.equal((await encode(['x', 'xx', 'x'])).computed, 2);
  const second = await encode(['xx', 'xxx', 'x']);
  assert.equal(second.computed, 1);
  assert.deepEqual(
    second.vectors.map((v) => Array.from(v)),
    [
      [2, -2],
      [3, -3],
      [1, -1],
    ],
  );
  assert.equal((await encode(['x'], 'b')).computed, 1);
  writeFileSync(join(directory, 'vectors-v1.json'), '{');
  assert.equal((await encode(['x'], 'b')).computed, 1);
});
