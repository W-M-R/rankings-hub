import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/util.mjs';
import { publishApi, verifyApi } from './lib/api-v1.mjs';
import { buildShell } from './lib/shell.mjs';
const input = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const brief = input('data/radar/brief.json'),
  config = input('content/app-config.json');
const root = join(ROOT, 'api/v1');
mkdirSync(join(ROOT, 'api'), { recursive: true });
const previous = process.env.PREVIOUS_API;
const m = process.argv.includes('--check')
  ? verifyApi(root, brief, config)
  : publishApi({ root, brief, config, previous, requirePrevious: !!previous });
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
