// Browser and JS app reference reader. No Node APIs or DOM dependencies.
import { appVersion, decodeV1, isVersion, stableBuild, sameBuild, canAdvance } from './contract-v1.js';
const prefix = 'rankings-hub/api/v1';
function withLock(name, task) {
  return globalThis.navigator?.locks?.request ? navigator.locks.request(name, task) : task();
}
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
  allowPreview = false,
  lock = withLock,
}) {
  const root = new URL(base);
  if (!root.pathname.endsWith('/')) root.pathname += '/';
  root.search = '';
  root.hash = '';
  const key = prefix + '/' + (allowPreview ? 'local' : 'stable') + '/' + root.href;
  // Protect the locally stored revision and publisher metadata as well as the two downloaded files.
  const metadataDigest = (release) => digest(new TextEncoder().encode(JSON.stringify(release)));
  const accepts = (r) =>
    releaseOK(r) && (stableBuild(r.distribution) || (allowPreview && r.distribution?.channel === 'preview'));
  function compare(previous, next) {
    if (!previous) return;
    if (next.revision < previous.revision) throw Error('stale');
    if (!allowPreview && !canAdvance(previous.distribution, next.distribution)) throw Error('channel');
    if (
      next.revision === previous.revision &&
      (previous.id !== next.id ||
        previous.sha256 !== next.sha256 ||
        previous.bytes !== next.bytes ||
        previous.version !== next.version ||
        !sameBuild(previous.distribution, next.distribution))
    )
      throw Error('conflict');
  }
  async function checked(text, meta, release) {
    const bytes = new TextEncoder().encode(text);
    if (!hashOK(meta?.sha256) || bytes.length !== meta.bytes || (await digest(bytes)) !== meta.sha256)
      throw Error('integrity');
    const parsed = JSON.parse(text);
    if (parsed?.schemaVersion !== 1 || parsed.releaseId !== release.id || parsed.version !== release.version)
      throw Error('schema');
    if (!sameBuild(parsed.distribution, release.distribution)) throw Error('channel');
    return parsed;
  }
  async function unpack({ release, index, body }) {
    if (!accepts(release)) throw Error('channel');
    const listing = await checked(index, release, release);
    const data = await checked(body, listing.files?.['snapshot.json'], release);
    return { ...decodeV1(data, version), release };
  }
  let last = null,
    pending = null;
  async function loadNewer() {
    try {
      const packet = JSON.parse(await store.getItem(key));
      if (!packet || packet.origin !== root.href) return;
      if (last && packet.release?.revision <= last.release.revision) return;
      if (packet.checksum !== (await metadataDigest(packet.release))) return;
      const loaded = await unpack(packet);
      compare(last?.release, loaded.release);
      if (!loaded.degraded) last = { ...loaded, source: 'cache' };
    } catch {
      // Only fully verified packets from this feed can replace the in-memory copy.
    }
  }
  async function restore() {
    await loadNewer();
    return last || (seed ? { ...decodeV1(seed, version), source: 'seed' } : null);
  }
  async function download(release) {
    if (!accepts(release)) throw Error('channel');
    const url = new URL(release.path, root);
    const index = await read(url.href, timeout);
    const listing = await checked(index, release, release);
    if (!listing.files?.['snapshot.json']) throw Error('index');
    const body = await read(new URL('snapshot.json', url).href, timeout);
    const packet = { origin: root.href, release, checksum: await metadataDigest(release), index, body };
    const decoded = await unpack(packet);
    if (decoded.degraded) {
      if (last) throw Error('degraded');
      return { ...decoded, source: 'partial', reason: 'degraded' };
    }
    // A slower tab may still be fetching when another tab commits a newer release.
    return lock(key, async () => {
      await loadNewer();
      compare(last?.release, release);
      let persisted = false;
      try {
        await store.setItem(key, JSON.stringify(packet));
        persisted = true;
      } catch {
        /* keep the in-memory result */
      }
      last = { ...decoded, persisted, source: 'cache' };
      return { ...last, source: 'live' };
    });
  }
  async function sync() {
    const fallback = await restore();
    try {
      const manifest = JSON.parse(await read(new URL('manifest.json', root).href, timeout));
      if (manifest?.schemaVersion !== 1) throw Error('schema');
      const { current, previous } = manifest;
      if (!releaseOK(current)) throw Error('manifest');
      if (!accepts(current)) throw Error('channel');
      compare(last?.release, current);
      if (last && current.revision === last.release.revision) return { ...last, source: 'live' };
      try {
        return await download(current);
      } catch (e) {
        if (last || e.message === 'upgrade' || !accepts(previous) || previous.revision >= current.revision)
          throw e;
        const result = await download(previous);
        return { ...result, source: 'previous', reason: e.message };
      }
    } catch (e) {
      if (!last && !fallback) throw e;
      return { ...(last || fallback), reason: e.message };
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
