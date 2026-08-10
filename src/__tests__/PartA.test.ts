/**
 * V1_TEST_PLAN — Part A (SDK) unit + type-level AUTO cases that aren't already
 * covered by the other suites. Runtime behaviour is asserted by jest; the
 * compile-time cases (A8-*, A1-08) live in `_typeChecks` below and are verified
 * by `npx tsc --noEmit` (each `@ts-expect-error` must fire, or tsc fails).
 */

import { analytics } from '../api';
import { useAnalytics } from '../useAnalytics';
import { createAnalytics } from '../typed';
import { Analytics } from '../Analytics';
import { BreadcrumbBuffer } from '../core/BreadcrumbBuffer';
import { NativeBridge } from '../core/NativeBridge';
import { RETRY_BACKOFF_MS } from '../utils/constants';
import type { AnalyticsConfig } from '../types';

describe('A1-05 — apiKey is required', () => {
  beforeEach(() => Analytics._reset());
  it('rejects init() with an empty apiKey', async () => {
    // Type-valid ('' is a string) but the constructor rejects it at runtime.
    await expect(Analytics.init({ apiKey: '' })).rejects.toThrow(/apiKey/i);
  });
});

describe('A2-05 — useAnalytics() returns the stable facade', () => {
  it('is the same object as `analytics`, on every call', () => {
    expect(useAnalytics()).toBe(analytics);
    expect(useAnalytics()).toBe(useAnalytics());
  });
});

describe('A2-08 — pre-init buffer caps at 200 with a single warn', () => {
  it('warns exactly once when >200 calls happen before init', () => {
    Analytics._reset();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (let i = 0; i < 250; i++) analytics.track('e' + i);
      const overflow = warn.mock.calls.filter((c) =>
        String(c[0]).includes('before init')
      );
      expect(overflow.length).toBe(1);
    } finally {
      warn.mockRestore();
    }
  });
});

describe('A6-07 — breadcrumb buffer caps at its max size', () => {
  it('keeps only the most recent N and drops the oldest', () => {
    const b = new BreadcrumbBuffer(50);
    for (let i = 0; i < 60; i++)
      b.add({ category: 'custom', level: 'info', message: 'm' + i });
    const snap = b.snapshot();
    expect(snap.length).toBe(50);
    expect(snap[0]!.message).toBe('m10'); // first 10 dropped
    expect(snap[snap.length - 1]!.message).toBe('m59');
  });
});

describe('A7-04 — retry backoff schedule is 1/2/5/15/60s', () => {
  it('matches the contract schedule exactly', () => {
    expect(RETRY_BACKOFF_MS).toEqual([1000, 2000, 5000, 15000, 60000]);
  });
});

describe('A9-03 — NativeBridge degrades gracefully without the native module', () => {
  it('reports unavailable and returns null instead of throwing', async () => {
    expect(NativeBridge.isAvailable()).toBe(false);
    await expect(NativeBridge.getDeviceInfo()).resolves.toBeNull();
    await expect(NativeBridge.getPendingCrashes()).resolves.toBeNull();
    await expect(NativeBridge.markCrashesSent(['x'])).resolves.toBeUndefined();
  });
});

/**
 * Compile-time assertions — NOT run by jest (exported, never called). Verified by
 * `npx tsc --noEmit`: every `@ts-expect-error` must report an error or tsc fails.
 *   A8-01 valid typed call · A8-02 missing prop · A8-03 unknown event ·
 *   A8-04 void event takes no props · A1-08 internal tuning not on public config.
 */
type _TEvents = {
  checkout_started: { cart_value: number; item_count: number };
  app_rated: void;
};
export function _typeChecks(): void {
  const a = createAnalytics<_TEvents>();

  a.track('checkout_started', { cart_value: 49, item_count: 3 }); // A8-01 ✓
  a.track('app_rated'); // A8-04 ✓ (void event, no second arg)

  // @ts-expect-error A8-02 — missing required prop item_count
  a.track('checkout_started', { cart_value: 49 });

  // @ts-expect-error A8-03 — unknown event name
  a.track('chekout_strated', { cart_value: 1, item_count: 1 });

  const cfg: AnalyticsConfig = {
    apiKey: 'k',
    // @ts-expect-error A1-08 — flushIntervalMs is @internal, not a public config field
    flushIntervalMs: 1000,
  };
  void cfg;
}
