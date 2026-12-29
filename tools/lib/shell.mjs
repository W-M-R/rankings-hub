import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sha } from './util.mjs';
function render() {
  const shell = [
    'index.html',
    'app/main.js',
    'app/ui.js',
    'app/preferences.js',
    'app/style.css',
    'app/mark.svg',
    'app/client-v1.js',
    'app/pack-v1.js',
    'app/contract-v1.js',
    'app/seed-v1.js',
  ];
  const read = (p) => readFileSync(join(ROOT, p), 'utf8');
  const template = read('tools/shell-template.js');
  const revision = sha(JSON.stringify([template, ...shell.map((name) => [name, sha(read(name))])]));
  return 'const revision=' + JSON.stringify(revision) + ',shell=' + JSON.stringify(shell) + ';\n' + template;
}
export function buildShell(check) {
  const path = join(ROOT, 'sw.js');
  if (!check) writeFileSync(path, render());
  if (readFileSync(path, 'utf8') !== render()) throw Error('stale service worker: run npm run api');
}
