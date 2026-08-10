import { IdStore } from '../core/IdStore';
import { removeKeys } from '../core/Storage';
import { STORAGE_KEYS } from '../utils/constants';

describe('IdStore consent', () => {
  beforeEach(async () => {
    // Clear stored consent so each warmup starts from defaults.
    await removeKeys([STORAGE_KEYS.consentState]);
  });

  it('defaults to analytics ON when consent is not required', async () => {
    const store = new IdStore();
    await store.warmup(false);
    expect(store.hasConsent('analytics')).toBe(true);
    expect(store.consentState).toEqual({ analytics: true, replay: true });
  });

  it('defaults to all-OFF when consentRequired is true and nothing stored', async () => {
    const store = new IdStore();
    await store.warmup(true);
    expect(store.hasConsent('analytics')).toBe(false);
    expect(store.hasConsent('replay')).toBe(false);
  });

  it("setConsent('all', ...) toggles every scope", async () => {
    const store = new IdStore();
    await store.warmup(true);

    await store.setConsent('all', true);
    expect(store.hasConsent('analytics')).toBe(true);
    expect(store.hasConsent('replay')).toBe(true);

    await store.setConsent('all', false);
    expect(store.hasConsent('analytics')).toBe(false);
    expect(store.hasConsent('replay')).toBe(false);
  });

  it('setConsent on a single scope leaves the other untouched', async () => {
    const store = new IdStore();
    await store.warmup(false); // both true
    await store.setConsent('replay', false);
    expect(store.hasConsent('replay')).toBe(false);
    expect(store.hasConsent('analytics')).toBe(true);
  });

  it('persists consent so a later warmup restores it', async () => {
    const a = new IdStore();
    await a.warmup(false);
    await a.setConsent('all', false);

    const b = new IdStore();
    await b.warmup(false); // would default to true, but stored value wins
    expect(b.hasConsent('analytics')).toBe(false);
  });

  it('reset() rotates the anonymous id', async () => {
    const store = new IdStore();
    await store.warmup(false);
    const before = store.anonymousId;
    const { previousAnonymousId } = await store.reset();
    expect(previousAnonymousId).toBe(before);
    expect(store.anonymousId).not.toBe(before);
  });
});
