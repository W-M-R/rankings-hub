// End-to-end read of the public site with the same stable-only reader shipped to clients.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fetchBytes } from '../app/pack-v1.js';
import { createClient } from '../app/client-v1.js';

const site = new URL(
  (process.env.SITE_BASE || 'https://w-m-r.github.io/rankings-hub').replace(/\/$/, '') + '/',
);
const local = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const expected = JSON.parse(local('api/v1/manifest.json')).current;
assert.equal(expected.distribution.channel, 'stable');
for (let i = 1; i <= 6; i++) {
  try {
    const read = async (url) => {
      const path = new URL(url);
      path.searchParams.set('verify', expected.id + '-' + i);
      const response = await fetch(path, { signal: AbortSignal.timeout(12000) });
      assert(response.ok, 'HTTP ' + response.status + ' ' + path.pathname);
      return response.text();
    };
    const base = new URL('api/v1/', site);
    const client = createClient({ base, read, binary: fetchBytes });
    const result = await client.refresh();
    assert.equal(result.source, 'live');
    assert.deepEqual(result.release, expected);
    assert.equal(result.via, site.hostname === 'w-m-r.github.io' ? 'release-br' : 'pages-br');
    const web = await createClient({
      base,
      read,
      binary: fetchBytes,
      transport: 'pages',
      codec: 'gz',
    }).refresh();
    assert.equal(web.via, 'pages-gz');
    assert.equal(web.release.id, expected.id);
    assert.equal((await client.refresh()).via, 'unchanged');
    await Promise.all(
      [
        'index.html',
        'sw.js',
        'app/main.js',
        'app/client-v1.js',
        'app/pack-v1.js',
        'api/v1/latest.json',
        'app/contract-v1.js',
        'api/v1/config.json',
      ].map(async (p) => {
        assert((await read(new URL(p, site))) === local(p), 'stale asset ' + p);
      }),
    );
    console.log(
      'Pages verified',
      result.db.distribution.tag,
      'revision',
      expected.revision,
      result.db.items.length,
      'items',
    );
    break;
  } catch (e) {
    if (i === 6) throw e;
    console.warn('Waiting for Pages', e.message);
    await delay(8000);
  }
}
