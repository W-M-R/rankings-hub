// Browser and JS app reference reader. No Node APIs or DOM dependencies.
import { appVersion, decodeV1, isVersion, stableBuild, sameBuild, canAdvance } from './contract-v1.js';
import { assetName, fetchBytes, preferredCodec, inflatePack, readPack } from './pack-v1.js';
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
    const response = await fetch(url, {
      cache: url.endsWith('/latest.json') ? 'default' : 'no-cache',
      signal: controller.signal,
    });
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
  binary = read === request ? fetchBytes : null,
  codec = preferredCodec,
  httpBrotli = binary === fetchBytes && typeof window !== 'undefined' && globalThis.isSecureContext,
  inflate = inflatePack,
  transport = 'auto',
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
  let rawBody = null,
    last = null,
    pending = null;
  async function loadNewer() {
    try {
      const packet = JSON.parse(await store.getItem(key));
      if (!packet || packet.origin !== root.href) return;
      if (last && packet.release?.revision <= last.release.revision) return;
      if (packet.checksum !== (await metadataDigest(packet.release))) return;
      const loaded = await unpack(packet);
      compare(last?.release, loaded.release);
      if (!loaded.degraded) {
        rawBody = packet.body;
        last = { ...loaded, source: 'cache' };
      }
    } catch {
      // Only fully verified packets from this feed can replace the in-memory copy.
    }
  }
  async function restore() {
    await loadNewer();
    return last || (seed ? { ...decodeV1(seed, version), source: 'seed' } : null);
  }
  const useReleases =
    transport === 'release' ||
    (transport === 'auto' &&
      (globalThis.process?.versions?.node || globalThis.navigator?.product === 'ReactNative'));
  async function fetchSnapshot(release) {
    const url = new URL(release.path, root);
    const checksum = await metadataDigest(release);
    async function verify(parts, via) {
      const packet = { origin: root.href, release, checksum, ...parts };
      return { packet, decoded: await unpack(packet), via };
    }
    if (transport !== 'json' && binary && release.bundles?.format === 1 && ['br', 'gz'].includes(codec)) {
      // Deltas are optional, and can only refer to our verified immediate predecessor.
      // The decoded v1 JSON is checked by the same verifier as a fresh download.
      async function fromSite(meta, name, base) {
        const prefix = base ? 'delta-' : 'pages-';
        const args = { binary, inflate, timeout, digest, base };
        if (httpBrotli && meta.httpBr) {
          try {
            // Browser fetch decodes Content-Encoding before exposing the response stream.
            const href = new URL(name + '.br.http', url).href;
            const parts = await readPack({ ...args, url: href, codec: 'http', meta: meta.httpBr });
            return await verify(parts, prefix + 'http-br');
          } catch (error) {
            if (error.message === 'upgrade' || error.message === 'schema') throw error;
          }
        }
        const href = new URL(name + '.' + codec + '.bin', url).href;
        const parts = await readPack({ ...args, url: href, codec, meta: meta[codec] });
        return verify(parts, prefix + codec);
      }
      const github =
        useReleases &&
        stableBuild(release.distribution) &&
        root.href === 'https://w-m-r.github.io/rankings-hub/api/v1/';
      const delta = release.delta;
      if (
        !github &&
        rawBody &&
        last &&
        delta?.format === 1 &&
        delta.from === last.release.id &&
        release.revision > last.release.revision &&
        delta[codec]?.bytes < release.bundles[codec]?.bytes
      ) {
        try {
          return await fromSite(delta, 'delta-v1-' + last.release.id, JSON.parse(rawBody));
        } catch (error) {
          if (error.message === 'upgrade' || error.message === 'schema') throw error;
          // Missing or invalid delta: recover with a complete, independent pack.
        }
      }
      const meta = release.bundles[codec];
      try {
        // Only the fixed official origin may use the repository mirror. Never fetch an arbitrary URL from a manifest.
        if (!github) return await fromSite(release.bundles, 'bundle-v1');
        const href =
          'https://github.com/W-M-R/rankings-hub/releases/download/' +
          release.distribution.tag +
          '/' +
          assetName(meta, codec);
        const parts = await readPack({ url: href, codec, meta, binary, inflate, timeout, digest });
        return await verify(parts, 'release-' + codec);
      } catch (e) {
        if (e.message === 'upgrade' || e.message === 'schema') throw e;
        // A blocked mirror, unsupported decoder or bad bundle must not poison the cache.
        // Recover through the independently authenticated v1 JSON files.
      }
    }
    const index = await read(url.href, timeout);
    const listing = await checked(index, release, release);
    if (!listing.files?.['snapshot.json']) throw Error('index');
    const body = await read(new URL('snapshot.json', url).href, timeout);
    return verify({ index, body }, 'json');
  }
  async function download(release) {
    if (!accepts(release)) throw Error('channel');
    const { packet, decoded, via } = await fetchSnapshot(release);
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
      rawBody = packet.body;
      last = { ...decoded, persisted, source: 'cache' };
      return { ...last, source: 'live', via };
    });
  }
  async function sync() {
    const fallback = await restore();
    try {
      if (last?.release.bundles?.format === 1 && binary && transport !== 'json') {
        try {
          const tip = JSON.parse(await read(new URL('latest.json', root).href, timeout));
          // This hint can skip a request, but can never authorize a download or cache write.
          if (tip?.revision === last.release.revision && tip.id === last.release.id)
            return { ...last, source: 'live', via: 'unchanged' };
        } catch {
          /* older deployments may not have a hint */
        }
      }
      const manifest = JSON.parse(await read(new URL('manifest.json', root).href, timeout));
      if (manifest?.schemaVersion !== 1) throw Error('schema');
      const { current, previous } = manifest;
      if (!releaseOK(current)) throw Error('manifest');
      if (!accepts(current)) throw Error('channel');
      compare(last?.release, current);
      if (last && current.revision === last.release.revision)
        return { ...last, source: 'live', via: 'unchanged' };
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
