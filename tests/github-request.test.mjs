import assert from 'node:assert/strict';
import test from 'node:test';
import { githubWait, githubHeaders, createLimiter, getJson } from '../tools/lib/http.mjs';

test('anonymous runs omit empty bearer credentials and identify the collector', async (t) => {
  assert.equal(githubHeaders('test').authorization, 'Bearer test');
  assert(!('authorization' in githubHeaders('')));
  const mock = t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    assert.equal(headers['user-agent'], 'rankings-hub');
    assert.equal(headers.accept, 'application/vnd.github+json');
    assert(!('authorization' in headers));
    return Response.json({ items: [] });
  });
  await getJson('https://api.github.com/search/repositories?q=example');
  assert.equal(mock.mock.callCount(), 1);
});
test('GitHub retries respect the later of the reset and Retry-After times', () => {
  const h = new Headers({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '137', 'retry-after': '20' });
  assert.equal(githubWait(h, 100000), 38000);
  h.set('retry-after', '60');
  assert.equal(githubWait(h, 100000), 60000);
  assert.equal(githubWait(new Headers(), 100000), 60000);
});
test('sub-hertz limits space search requests by multiple seconds', async (t) => {
  const delays = [];
  t.mock.method(Date, 'now', () => 1000);
  t.mock.method(globalThis, 'setTimeout', (cb, n) => {
    delays.push(n);
    cb();
  });
  const gate = createLimiter(0.15);
  await gate();
  await gate();
  assert(delays[0] >= 6600 && delays[0] < 6800);
});
