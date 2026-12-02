import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTree, createSourceAuditor, sourceUnavailable } from '../tools/lib/repo-source.mjs';

const tree = (...paths) => ({ tree: paths.map((path) => ({ path, type: 'blob', size: 100 })) });

test('recognizes implementation, content skills and README-only repositories separately', () => {
  assert.equal(classifyTree(tree('README.md', 'src/main.rs')).status, 'source-present');
  assert.equal(classifyTree(tree('README.md', 'proof.lean')).status, 'source-present');
  assert.equal(classifyTree(tree('README.md', 'shader.frag')).status, 'source-present');
  assert.equal(classifyTree(tree('README.md', 'skills/research/SKILL.md')).status, 'content-only');
  assert.equal(classifyTree(tree('README.zh-CN.md', 'LICENSE', '.github/workflows/test.yml')).status, 'no-source');
  assert.equal(classifyTree(tree('vendor/main.py', 'README.md')).status, 'no-source');
  assert.equal(classifyTree({ tree: [{ path: 'main.py', type: 'blob', size: 0 }] }).status, 'no-source');
  assert.equal(classifyTree({ ...tree('README.md'), truncated: true }).status, 'unknown');
});

test('rate limiting and server failures are not classified as missing source', async () => {
  for (const status of [403, 429, 500]) {
    const audit = createSourceAuditor({ request: async () => { throw Object.assign(new Error(), { status }); } });
    const result = await audit({ full_name: 'owner/repo' });
    assert.equal(result.status, 'unknown');
    assert.equal(sourceUnavailable(result), false);
  }
});

test('404 is inaccessible without claiming deleted rather than private', async () => {
  const audit = createSourceAuditor({ request: async () => { throw Object.assign(new Error(), { status: 404 }); } });
  const result = await audit({ full_name: 'owner/repo' });
  assert.equal(result.status, 'inaccessible');
  assert.equal(sourceUnavailable(result), true);
});

test('checks live metadata and tree; deduplicates and refreshes stale or changed cache', async () => {
  let calls = 0;
  const cache = {};
  const now = () => '2026-12-02T10:00:00Z';
  const request = async (url) => {
    calls++;
    return url.includes('/git/trees/') ? { ...tree('src/main.py'), sha: 'commit' } : { default_branch: 'main', size: 1 };
  };
  const repo = { full_name: 'owner/repo', pushed_at: '2026-12-01T00:00:00Z' };
  const audit = createSourceAuditor({ cache, now, request });
  const results = await Promise.all([audit(repo), audit(repo)]);
  assert.equal(calls, 2);
  assert.equal(results[0].commit, 'commit');
  await createSourceAuditor({ cache, now, request })(repo);
  assert.equal(calls, 2);
  await createSourceAuditor({ cache, now, request })({ ...repo, pushed_at: '2026-12-02T00:00:00Z' });
  assert.equal(calls, 4);
  await createSourceAuditor({ cache, now: () => '2026-12-04T00:00:00Z', request })(repo);
  assert.equal(calls, 6);
});

test('budget exhaustion is unknown and does not drop a candidate', async () => {
  const audit = createSourceAuditor({ maxChecks: 0, request: () => assert.fail('must not request') });
  const result = await audit({ full_name: 'owner/repo' });
  assert.equal(result.reason, 'check-budget-exhausted');
  assert.equal(sourceUnavailable(result), false);
});
