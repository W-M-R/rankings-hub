const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createLimiter(perSecond) {
  const interval = 1000 / Math.max(0.01, perSecond);
  let next = Date.now();
  return async function gate() {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + interval;
    if (at > now) await sleep(at - now);
  };
}

// Public GitHub Search and core API requests have separate budgets.
const blockedUntil = new Map();
export function githubWait(headers, now = Date.now()) {
  const retry = Number(headers.get('retry-after')) * 1000;
  const reset =
    headers.get('x-ratelimit-remaining') === '0'
      ? Number(headers.get('x-ratelimit-reset')) * 1000 - now + 1000
      : 0;
  return Math.max(retry || 0, reset || 0, 0) || 60000;
}
export function githubHeaders(token = process.env.GITHUB_TOKEN) {
  return {
    'user-agent': 'rankings-hub',
    accept: 'application/vnd.github+json',
    ...(token ? { authorization: 'Bearer ' + token } : {}),
  };
}
export async function getJson(url, { retries = 4, timeoutMs = 12000, headers = {} } = {}) {
  const github = String(url).startsWith('https://api.github.com/');
  const bucket = String(url).startsWith('https://api.github.com/search/') ? 'search' : 'core';
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (github) {
      const delay = (blockedUntil.get(bucket) || 0) - Date.now();
      if (delay > 0 && (bucket === 'core' || delay > 90000)) {
        const limited = new Error('GitHub ' + bucket + ' budget exhausted');
        limited.status = 403;
        throw limited;
      }
      if (delay > 0) await sleep(delay);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: github
          ? { ...githubHeaders(''), ...headers }
          : { 'user-agent': UA, accept: 'application/json', ...headers },
      });
      if (
        github &&
        (res.status === 429 || res.status === 403 || res.headers.get('x-ratelimit-remaining') === '0')
      ) {
        const until = Date.now() + githubWait(res.headers);
        blockedUntil.set(bucket, Math.max(until, blockedUntil.get(bucket) || 0));
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} ${url}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      clearTimeout(timer);
      const rateLimited = err?.status === 403 || err?.status === 429;
      if (github && rateLimited) continue;
      if (attempt < retries) await sleep((rateLimited ? 1500 : 400) * 2 ** attempt);
      continue;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error(`fetch failed ${url}`);
}

export async function getText(url, opts = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': UA, ...(opts.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export { sleep, UA };
