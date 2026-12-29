import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/util.mjs';
import { publishApi, verifyApi } from './lib/api-v1.mjs';
import { createClient } from '../app/client-v1.js';
import { stableBuild } from '../app/contract-v1.js';
import { buildShell } from './lib/shell.mjs';
const input = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const brief = input('data/radar/brief.json'),
  config = input('content/app-config.json');
const root = join(ROOT, 'api/v1');
mkdirSync(join(ROOT, 'api'), { recursive: true });
const previous = process.env.PREVIOUS_API;
const { RELEASE_TAG: tag, RELEASE_COMMIT: commit } = process.env;
const distribution = tag || commit ? { channel: 'stable', tag, commit } : undefined;
if ((distribution || process.env.REQUIRE_STABLE === '1') && !stableBuild(distribution))
  throw Error('Missing stable release or invalid tag');
if (distribution && 'v' + input('package.json').version !== tag)
  throw Error('Release tag must match package.json');
const m = process.argv.includes('--check')
  ? verifyApi(root, brief, config, distribution)
  : publishApi({ root, brief, config, distribution, previous, requirePrevious: !!previous });
console.log(
  'API v1 · revision',
  m.current.revision,
  '·',
  m.current.id.slice(0, 12),
  '·',
  brief.items.length,
  'items · previous',
  m.previous?.id.slice(0, 12) ?? '—',
);
buildShell(process.argv.includes('--check'));

// A minimum-version bump must not strand the web reader shipped with this build.
if (process.argv.includes('--check')) {
  const base = 'https://local.invalid/api/v1/';
  const client = createClient({
    base,
    allowPreview: m.current.distribution.channel === 'preview',
    read: (url) => {
      if (!url.startsWith(base)) throw Error('Unexpected URL');
      return readFileSync(join(root, url.slice(base.length)), 'utf8');
    },
  });
  const result = await client.refresh();
  if (result.source !== 'live' || result.release.id !== m.current.id)
    throw Error('Shipped client cannot open current release');
  console.log('Shipped client OK ·', m.current.distribution.tag || 'local preview');
}
