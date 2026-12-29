// Browser and JS app reference reader. No Node APIs or DOM dependencies.
import { appVersion, decodeV1, isVersion } from './contract-v1.js';
const key = 'rankings-hub/api/v1';
const hashOK = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
export const releaseOK = (r) =>
  hashOK(r?.id) &&
  isVersion(r.version) &&
  Number.isSafeInteger(r.revision) &&
  r.revision > 0 &&
  r.path === 'releases/' + r.id + '/index.json' &&
  hashOK(r.sha256) &&
  Number.isSafeInteger(r.bytes) &&
  r.bytes > 0;
async function sha256(bytes) {
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
async function request(url, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { cache: 'no-cache', signal: controller.signal });
    if (!response.ok) throw Error('http ' + response.status);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}
export function createClient({
  base,
  store,
  seed,
  version = appVersion,
  read = request,
  digest = sha256,
  timeout = 8000,
}) {
  const root = new URL(base);
  if (!root.pathname.endsWith('/')) root.pathname += '/';
  async function checked(text, meta, release) {
    const bytes = new TextEncoder().encode(text);
    if (!hashOK(meta?.sha256) || bytes.length !== meta.bytes || (await digest(bytes)) !== meta.sha256)
      throw Error('integrity');
    const parsed = JSON.parse(text);
    if (parsed?.schemaVersion !== 1 || parsed.releaseId !== release.id || parsed.version !== release.version)
      throw Error('schema');
    return parsed;
  }
  async function unpack({ release, index, body }) {
    if (!releaseOK(release)) throw Error('release');
    const listing = await checked(index, release, release);
    const data = await checked(body, listing.files?.['snapshot.json'], release);
    return { ...decodeV1(data, version), release };
  }
  let last = null,
    pending = null;
  async function restore() {
    if (last) return last;
    try {
      const loaded = await unpack(JSON.parse(await store.getItem(key)));
      if (!loaded.degraded) return (last = { ...loaded, source: 'cache' });
    } catch {
      /* Storage is optional, as is the bundled sample. */
    }
    return seed ? { ...decodeV1(seed, version), source: 'seed' } : null;
  }
  async function download(release) {
    if (!releaseOK(release)) throw Error('release');
    const url = new URL(release.path, root);
    const index = await read(url.href, timeout);
    const listing = await checked(index, release, release);
    if (!listing.files?.['snapshot.json']) throw Error('index');
    const body = await read(new URL('snapshot.json', url).href, timeout);
    const packet = { release, index, body };
    const decoded = await unpack(packet);
    if (decoded.degraded) {
      if (last) throw Error('degraded');
      return { ...decoded, source: 'partial', reason: 'degraded' };
    }
    // A single setItem commits the entire checked release. Never clear a good entry first.
    let persisted = false;
    try {
      await store.setItem(key, JSON.stringify(packet));
      persisted = true;
    } catch {
      /* keep the in-memory result */
    }
    last = { ...decoded, persisted, source: 'cache' };
    return { ...last, source: 'live' };
  }
  async function sync() {
    const fallback = await restore();
    try {
      const manifest = JSON.parse(await read(new URL('manifest.json', root).href, timeout));
      if (manifest?.schemaVersion !== 1) throw Error('schema');
      const { current, previous } = manifest;
      if (!releaseOK(current)) throw Error('manifest');
      if (last && current.revision < last.release.revision) throw Error('stale');
      if (last && current.revision === last.release.revision) {
        if (last.release.id !== current.id || last.release.sha256 !== current.sha256) throw Error('conflict');
        return { ...last, source: 'live' };
      }
      try {
        return await download(current);
      } catch (e) {
        if (last || e.message === 'upgrade' || !releaseOK(previous) || previous.revision >= current.revision)
          throw e;
        const result = await download(previous);
        return { ...result, source: 'previous', reason: e.message };
      }
    } catch (e) {
      if (!fallback) throw e;
      return { ...fallback, reason: e.message };
    }
  }
  return {
    restore,
    refresh: () =>
      (pending ??= sync().finally(() => {
        pending = null;
      })),
  };
}
