/**
 * Typed AsyncStorage wrapper.
 *
 * AsyncStorage is a peer dependency — the app installs
 * `@react-native-async-storage/async-storage` once and we pick it up at
 * runtime. If it isn't installed we fall back to an in-memory map (with a
 * loud console warning once on init) so the SDK doesn't crash; the trade-off
 * is that IDs won't persist across launches.
 */

// CommonJS require is available at runtime in React Native (Metro bundler).
// TypeScript doesn't know about it by default without @types/node, so we
// declare a narrow signature.
declare const require: (id: string) => unknown;

type AsyncStorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
  multiRemove: (keys: string[]) => Promise<void>;
};

let backend: AsyncStorageLike | null = null;
let warned = false;
let degraded = false;

function warnOnce(message: string): void {
  if (warned) return;
  console.warn(message);
  warned = true;
}

/**
 * Permanently swap to the in-memory backend.
 *
 * Called both when the package is missing and when it is installed but
 * unusable at runtime. Analytics must never be the reason an app fails to
 * start, so every storage path ends here rather than throwing.
 */
function degradeToMemory(reason: string): AsyncStorageLike {
  if (!degraded) {
    warnOnce(
      '[Analytics] Storage unavailable — falling back to in-memory. IDs and ' +
        'the event queue will not persist across app launches. ' +
        `Reason: ${reason}`
    );
    degraded = true;
  }
  backend = makeMemoryBackend();
  return backend;
}

function getBackend(): AsyncStorageLike {
  if (backend) return backend;

  try {
    // Require dynamically so the SDK builds + loads even without the peer dep.
    const mod = require('@react-native-async-storage/async-storage') as
      | { default?: AsyncStorageLike }
      | AsyncStorageLike;
    const resolved = ((mod as { default?: AsyncStorageLike }).default ??
      mod) as AsyncStorageLike | undefined;

    // The module can resolve to something unusable — e.g. an ESM interop shape
    // we don't recognise. Check before trusting it.
    if (!resolved || typeof resolved.getItem !== 'function') {
      return degradeToMemory('async-storage did not export a usable API');
    }

    backend = resolved;
    return backend;
  } catch {
    warnOnce(
      '[Analytics] @react-native-async-storage/async-storage is not installed. ' +
        'IDs and the event queue will not persist across app launches. ' +
        'Install it with: npm install @react-native-async-storage/async-storage'
    );
    degraded = true;
    backend = makeMemoryBackend();
    return backend;
  }
}

/**
 * Run a storage operation, degrading to memory if the backend throws.
 *
 * This is the important one. `require` succeeding does NOT mean AsyncStorage
 * works: if the native module isn't linked (Expo Go with a mismatched version,
 * a dev build that wasn't rebuilt after adding the dep, bare RN without
 * `pod install`), the module imports fine and then every call throws
 * "Native module is null, cannot access legacy storage".
 *
 * Previously only the `require` was guarded, so that case escaped as an
 * unhandled rejection and took down SDK init entirely — despite the docs
 * promising AsyncStorage is optional.
 */
async function withBackend<T>(
  run: (b: AsyncStorageLike) => Promise<T>,
  fallback: T
): Promise<T> {
  try {
    return await run(getBackend());
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    try {
      return await run(degradeToMemory(reason));
    } catch {
      // Even the memory backend failed — nothing left to do but keep going.
      return fallback;
    }
  }
}

function makeMemoryBackend(): AsyncStorageLike {
  const store = new Map<string, string>();
  return {
    async getItem(k) {
      return store.has(k) ? (store.get(k) as string) : null;
    },
    async setItem(k, v) {
      store.set(k, v);
    },
    async removeItem(k) {
      store.delete(k);
    },
    async multiRemove(keys) {
      keys.forEach((k) => store.delete(k));
    },
  };
}

/**
 * Typed get — returns parsed JSON or null. Catches malformed entries.
 */
export async function getJson<T>(key: string): Promise<T | null> {
  const raw = await withBackend<string | null>((b) => b.getItem(key), null);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Typed set — JSON-serialised.
 */
export async function setJson<T>(key: string, value: T): Promise<void> {
  await withBackend((b) => b.setItem(key, JSON.stringify(value)), undefined);
}

export async function getString(key: string): Promise<string | null> {
  return withBackend<string | null>((b) => b.getItem(key), null);
}

export async function setString(key: string, value: string): Promise<void> {
  await withBackend((b) => b.setItem(key, value), undefined);
}

export async function removeKey(key: string): Promise<void> {
  await withBackend((b) => b.removeItem(key), undefined);
}

export async function removeKeys(keys: string[]): Promise<void> {
  await withBackend((b) => b.multiRemove(keys), undefined);
}
