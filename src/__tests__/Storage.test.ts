/**
 * Storage degradation tests.
 *
 * Regression cover for a shipping blocker found by installing the packed
 * tarball into a fresh Expo app: AsyncStorage was installed (so `require`
 * succeeded) but its native module was null, so every call threw
 * "Native module is null, cannot access legacy storage". Only the `require`
 * was guarded, so the rejection escaped and killed SDK init — even though the
 * docs promise AsyncStorage is optional.
 */

describe('Storage degradation', () => {
  const MODULE = '@react-native-async-storage/async-storage';

  beforeEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();
  });

  it('falls back to memory when async-storage is not installed at all', async () => {
    jest.doMock(
      MODULE,
      () => {
        throw new Error('Cannot find module');
      },
      { virtual: true }
    );
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const Storage = require('../core/Storage');

    await Storage.setString('k', 'v');
    expect(await Storage.getString('k')).toBe('v'); // memory backend works
    expect(warn).toHaveBeenCalled();
  });

  it('survives an installed-but-unlinked native module (the reported bug)', async () => {
    const nativeNull = () => {
      throw new Error('Native module is null, cannot access legacy storage');
    };
    jest.doMock(
      MODULE,
      () => ({
        __esModule: true,
        default: {
          getItem: nativeNull,
          setItem: nativeNull,
          removeItem: nativeNull,
          multiRemove: nativeNull,
        },
      }),
      { virtual: true }
    );
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const Storage = require('../core/Storage');

    // Must not reject — this is precisely what broke init before.
    await expect(Storage.setString('k', 'v')).resolves.toBeUndefined();
    await expect(Storage.getString('k')).resolves.toBe('v');
    await expect(Storage.getJson('missing')).resolves.toBeNull();
    await expect(Storage.removeKey('k')).resolves.toBeUndefined();
    await expect(Storage.removeKeys(['a', 'b'])).resolves.toBeUndefined();
  });

  it('degrades when the module resolves without a usable API', async () => {
    jest.doMock(MODULE, () => ({ __esModule: true, default: {} }));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const Storage = require('../core/Storage');

    await expect(Storage.setString('k', 'v')).resolves.toBeUndefined();
    expect(await Storage.getString('k')).toBe('v');
  });

  it('uses the real backend when async-storage works', async () => {
    const store = new Map<string, string>();
    jest.doMock(
      MODULE,
      () => ({
        __esModule: true,
        default: {
          getItem: async (k: string) => store.get(k) ?? null,
          setItem: async (k: string, v: string) => void store.set(k, v),
          removeItem: async (k: string) => void store.delete(k),
          multiRemove: async (ks: string[]) =>
            ks.forEach((k) => store.delete(k)),
        },
      }),
      { virtual: true }
    );
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const Storage = require('../core/Storage');

    await Storage.setJson('cfg', { a: 1 });
    expect(await Storage.getJson('cfg')).toEqual({ a: 1 });
    expect(store.has('cfg')).toBe(true); // went to the real backend
    expect(warn).not.toHaveBeenCalled(); // no spurious degradation warning
  });
});
