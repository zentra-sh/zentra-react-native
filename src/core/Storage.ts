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

function getBackend(): AsyncStorageLike {
  if (backend) return backend;

  try {
    // Require dynamically so the SDK builds + loads even without the peer dep.
    const mod = require('@react-native-async-storage/async-storage') as
      | { default?: AsyncStorageLike }
      | AsyncStorageLike;
    backend = ((mod as { default?: AsyncStorageLike }).default ??
      mod) as AsyncStorageLike;
    return backend;
  } catch {
    if (!warned) {
      console.warn(
        '[Analytics] @react-native-async-storage/async-storage is not installed. ' +
          'IDs and the event queue will not persist across app launches. ' +
          'Install it with: npm install @react-native-async-storage/async-storage'
      );
      warned = true;
    }
    backend = makeMemoryBackend();
    return backend;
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
  const raw = await getBackend().getItem(key);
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
  await getBackend().setItem(key, JSON.stringify(value));
}

export async function getString(key: string): Promise<string | null> {
  return getBackend().getItem(key);
}

export async function setString(key: string, value: string): Promise<void> {
  await getBackend().setItem(key, value);
}

export async function removeKey(key: string): Promise<void> {
  await getBackend().removeItem(key);
}

export async function removeKeys(keys: string[]): Promise<void> {
  await getBackend().multiRemove(keys);
}
