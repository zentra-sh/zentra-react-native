/**
 * The `analytics` facade — the ergonomic way to use the SDK.
 *
 *   import { analytics } from '@zentra-sh/react-native';
 *   analytics.track('checkout_started', { value: 49 });
 *
 * No `getInstance()`, and no "SDK not initialised" crash: a call made before
 * `init()` finishes (e.g. at module scope, or before <AnalyticsProvider>
 * mounts) is buffered and replayed automatically once the SDK is ready. The
 * same object is returned by the `useAnalytics()` hook.
 */

import { Analytics } from './Analytics';
import type { Breadcrumb, ConsentScope } from './types';

/** Cap the pre-init buffer so a misconfigured app can't grow it unbounded. */
const MAX_PREINIT_CALLS = 200;

const preInitBuffer: Array<(a: Analytics) => void> = [];
let overflowWarned = false;
let drainHooked = false;

function hookDrain(): void {
  if (drainHooked) return;
  drainHooked = true;
  Analytics.onReady((a) => {
    const pending = preInitBuffer.splice(0);
    for (const fn of pending) {
      try {
        fn(a);
      } catch {
        // a replayed call must never crash init
      }
    }
  });
}

/** Run now if ready, else buffer until init (fire-and-forget). */
function run(fn: (a: Analytics) => void): void {
  const inst = Analytics.maybeInstance();
  if (inst) {
    fn(inst);
    return;
  }
  hookDrain();
  if (preInitBuffer.length < MAX_PREINIT_CALLS) {
    preInitBuffer.push(fn);
  } else if (!overflowWarned) {
    overflowWarned = true;

    console.warn(
      '[Analytics] 200+ calls before init() — dropping the overflow. ' +
        'Mount <AnalyticsProvider> (or call Analytics.init()) at app startup.'
    );
  }
}

/** Async variant — resolves immediately when buffered. */
function runAsync(fn: (a: Analytics) => Promise<void>): Promise<void> {
  const inst = Analytics.maybeInstance();
  if (inst) return fn(inst);
  run((a) => {
    void fn(a);
  });
  return Promise.resolve();
}

export const analytics = {
  /** Emit a custom event. */
  track(event: string, properties?: Record<string, unknown>): void {
    run((a) => a.track(event, properties));
  },

  /** Record a manual screen view (auto-capture is usually enough). */
  screen(name: string, properties?: Record<string, unknown>): void {
    run((a) => a.screen(name, properties));
  },

  /** Attach a user id + traits (call after login). */
  identify(userId: string, traits?: Record<string, unknown>): Promise<void> {
    return runAsync((a) => a.identify(userId, traits));
  },

  /** Link prior anonymous activity to the identified user. */
  alias(previousId: string): Promise<void> {
    return runAsync((a) => a.alias(previousId));
  },

  /** Merge traits without changing identity. */
  setUserProperties(properties: Record<string, unknown>): Promise<void> {
    return runAsync((a) => a.setUserProperties(properties));
  },

  /** Wipe identity + queue, start fresh (call on logout). */
  reset(): Promise<void> {
    return runAsync((a) => a.reset());
  },

  /** Grant/revoke consent. Scope defaults to `'all'`. */
  setConsent(granted: boolean, scope?: ConsentScope): Promise<void> {
    return runAsync((a) => a.setConsent(granted, scope));
  },

  /** Shortcut for `setConsent(false, 'all')`. */
  optOut(): Promise<void> {
    return runAsync((a) => a.optOut());
  },

  /** Shortcut for `setConsent(true, 'all')`. */
  optIn(): Promise<void> {
    return runAsync((a) => a.optIn());
  },

  /** Report a handled error. Carries the current screen + breadcrumb trail. */
  captureException(
    error: Error,
    context?: Record<string, unknown>,
    options?: {
      level?: 'warning' | 'error' | 'fatal';
      fingerprint?: string;
      handled?: boolean;
    }
  ): void {
    run((a) => a.captureException(error, context, options));
  },

  /** Append to the rolling breadcrumb buffer. */
  addBreadcrumb(input: {
    message: string;
    category?: Breadcrumb['category'];
    data?: Record<string, unknown>;
    level?: Breadcrumb['level'];
  }): void {
    run((a) => a.addBreadcrumb(input));
  },

  /** Force-send the queue now. */
  flush(): Promise<void> {
    return runAsync((a) => a.flush());
  },

  /** The current user id, or null (also null before init). */
  getUserId(): string | null {
    return Analytics.maybeInstance()?.getUserId() ?? null;
  },

  /** The anonymous id, or null before init completes. */
  getAnonymousId(): string | null {
    return Analytics.maybeInstance()?.getAnonymousId() ?? null;
  },

  /** True once the SDK has finished initialising. */
  isReady(): boolean {
    return Analytics.maybeInstance() !== null;
  },
};

export type AnalyticsApi = typeof analytics;
