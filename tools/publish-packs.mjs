// Upload new immutable, content-addressed assets before exposing their manifest.
// Existing files are never overwritten. A retry can resume after the first upload.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { ROOT, sha } from './lib/util.mjs';
import { verifyPacks, packFile } from './lib/packs.mjs';
import { assetName, fetchBytes } from '../app/pack-v1.js';
import { stableBuild } from '../app/contract-v1.js';
import { releaseOK } from '../app/client-v1.js';

const root = join(ROOT, 'api/v1');
const { current } = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const repo = process.env.GITHUB_REPOSITORY;
assert(/^[a-z\d._-]+\/[a-z\d._-]+$/i.test(repo), 'missing repository');
assert(releaseOK(current) && stableBuild(current.distribution), 'stable releases only');
const { tag, commit } = current.distribution;
assert.equal(tag, process.env.RELEASE_TAG);
assert.equal(commit, process.env.RELEASE_COMMIT);
const dir = join(root, dirname(current.path));
verifyPacks(dir, current.bundles);
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const release = JSON.parse(gh('api', 'repos/' + repo + '/releases/tags/' + tag));
assert.equal(release.tag_name, tag);
assert(!release.draft && !release.prerelease, 'draft or pre-release');
if (release.assets.length >= 900)
  console.warn('::warning::Release has 900+ assets. Publish the next stable tag soon.');
const tmp = mkdtempSync(join(tmpdir(), 'rankings-assets-'));
try {
  for (const codec of ['br', 'gz']) {
    const meta = current.bundles[codec];
    const name = assetName(meta, codec);
    const existing = release.assets.find((x) => x.name === name);
    if (existing) {
      assert(
        existing.size === meta.bytes && existing.state === 'uploaded',
        'incomplete existing release asset',
      );
      if (existing.digest) assert.equal(existing.digest, 'sha256:' + meta.sha256);
    } else {
      const local = join(tmp, name);
      copyFileSync(packFile(dir, codec), local);
      gh('release', 'upload', tag, local, '--repo', repo);
    }
    const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const payload = await fetchBytes(url, 12000, meta.bytes);
        assert(payload.length === meta.bytes && sha(payload) === meta.sha256, 'asset digest');
        console.log(existing ? 'Reused' : 'Published', name, meta.bytes);
        break;
      } catch (error) {
        if (attempt === 5) throw error;
        await wait(4000);
      }
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
