import { analytics } from '../api';
import { createAnalytics } from '../typed';
import { Analytics } from '../Analytics';

describe('analytics facade — pre-init safety', () => {
  beforeEach(() => {
    // Ensure no singleton exists: every call below happens "before init".
    Analytics._reset();
  });

  it('reports not-ready and null identity before init', () => {
    expect(analytics.isReady()).toBe(false);
    expect(analytics.getUserId()).toBeNull();
    expect(analytics.getAnonymousId()).toBeNull();
  });

  it('never throws on fire-and-forget calls before init', () => {
    expect(() => analytics.track('app_open', { source: 'cold' })).not.toThrow();
    expect(() => analytics.screen('Home')).not.toThrow();
    expect(() =>
      analytics.addBreadcrumb({ message: 'tapped', category: 'tap' })
    ).not.toThrow();
    expect(() =>
      analytics.captureException(new Error('boom'), { where: 'x' })
    ).not.toThrow();
  });

  it('async calls resolve (not reject) before init', async () => {
    await expect(
      analytics.identify('u1', { plan: 'pro' })
    ).resolves.toBeUndefined();
    await expect(analytics.setConsent(true)).resolves.toBeUndefined();
    await expect(analytics.flush()).resolves.toBeUndefined();
    await expect(analytics.reset()).resolves.toBeUndefined();
  });
});

describe('createAnalytics', () => {
  it('returns the same runtime facade (types only)', () => {
    const typed = createAnalytics<{ checkout: { value: number } }>();
    expect(typed).toBe(analytics);
    expect(typeof typed.track).toBe('function');
  });
});
