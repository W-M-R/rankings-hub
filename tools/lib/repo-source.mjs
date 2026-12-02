import { getJson } from './http.mjs';

const SOURCE = /\.(?:[cm]?[jt]sx?|py|rs|go|c|h|cc|cpp|cxx|hpp|java|kt|kts|swift|m|mm|rb|php|cs|fs|fsx|scala|sh|bash|zsh|ps1|lua|pl|pm|ex|exs|erl|hrl|clj|cljs|dart|vue|svelte|html?|css|scss|sass|sql|r|jl|zig|nim|asm|s|v|sv|vhd|vhdl|ino|ipynb|wasm|tf|nix|lean|glsl|wgsl|vert|frag|hlsl|cu|cuh|hs|lhs|ml|mli|elm|f90|f95|f|pas|lisp|scm|rkt|sol|move|gd|tex|typ)$/i;
const EXCLUDED = /(^|\/)(?:\.github|node_modules|vendor|third_party|dist|build|coverage)(\/|$)/i;
const CONTENT = /\.(?:md|mdx|rst|txt)$/i;
const BOILERPLATE = /^(?:readme(?:\.[\w-]+)?|license|licence|copying|notice|changelog|contributing|code_of_conduct|security|agents|claude)(?:\.[\w-]+)?$/i;

export function classifyTree(result) {
  if (!Array.isArray(result?.tree)) return { status: 'unknown', reason: 'invalid-tree' };
  const files = result.tree.filter((f) => f.type === 'blob' && f.size !== 0 && !EXCLUDED.test(f.path));
  const source = files.find((f) => SOURCE.test(f.path));
  if (source) return { status: 'source-present', reason: 'source-file-found', evidence: source.path };
  if (result.truncated) return { status: 'unknown', reason: 'truncated-tree' };
  const content = files.find((f) => CONTENT.test(f.path) && !BOILERPLATE.test(f.path.split('/').at(-1)));
  if (content) return { status: 'content-only', reason: 'content-file-found', evidence: content.path };
  return { status: 'no-source', reason: 'no-recognized-source-or-content' };
}

export function createSourceAuditor({ cache = {}, request = getJson, maxChecks = 250, now = () => new Date().toISOString() } = {}) {
  const pending = new Map();
  let checks = 0;
  return async function audit(repo) {
    const name = repo.full_name ?? repo.fullName;
    if (!/^[\w.-]+\/[\w.-]+$/.test(name ?? '')) return { status: 'unknown', reason: 'invalid-repo' };
    if (pending.has(name)) return pending.get(name);
    const run = (async () => {
      const cached = cache[name];
      const age = Date.parse(now()) - Date.parse(cached?.checkedAt);
      if (cached && age >= 0 && age < 86400000 && cached.pushedAt === (repo.pushed_at ?? repo.pushedAt)) return cached;
      if (checks++ >= maxChecks) return { status: 'unknown', reason: 'check-budget-exhausted' };
      const headers = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
      let verdict;
      try {
        const meta = await request(`https://api.github.com/repos/${name}`, { headers, retries: 0 });
        if (!meta.default_branch || meta.size === 0) verdict = { status: 'no-source', reason: 'empty-repository' };
        else {
          const tree = await request(`https://api.github.com/repos/${name}/git/trees/${encodeURIComponent(meta.default_branch)}?recursive=1`, { headers, retries: 0 });
          verdict = classifyTree(tree);
          verdict.archived = !!meta.archived;
          verdict.commit = tree.sha;
        }
      } catch (error) {
        verdict = error.status === 404 || error.status === 451
          ? { status: 'inaccessible', reason: `http-${error.status}` }
          : { status: 'unknown', reason: error.status ? `http-${error.status}` : 'request-failed' };
      }
      const result = { ...verdict, checkedAt: now(), pushedAt: repo.pushed_at ?? repo.pushedAt ?? null };
      if (result.status !== 'unknown') cache[name] = result;
      return result;
    })();
    pending.set(name, run);
    return run;
  };
}

export const sourceUnavailable = (check) => ['no-source', 'inaccessible'].includes(check?.status);
