/**
 * <AnalyticsProvider> — the one wrapper you need. It initialises the SDK on
 * mount AND captures taps/long-presses across the whole tree.
 *
 *   <AnalyticsProvider apiKey="pk_prod_xxx" config={{ appName: 'MyApp' }}>
 *     <App />
 *   </AnalyticsProvider>
 *
 * Touch capture is on by default (it rides on `config.enableAutoCapture`). Set
 * `captureTouches={false}` to mount as a plain passthrough — e.g. if you wrap
 * `<AnalyticsTouchHandler>` somewhere more specific yourself.
 *
 * Strict-Mode safe: a `didInit` ref dedupes the double-mount that React
 * runs in development. We never call `shutdown()` in the effect cleanup —
 * cleanup fires on Strict Mode's first-mount unmount too, and calling
 * shutdown there would tear down the freshly-booted SDK seconds after
 * starting it (visible as a second `New session …` log immediately after
 * `SDK ready`).
 *
 * The SDK is a process-wide singleton; React unmounting <AnalyticsProvider>
 * does not mean the app is shutting down. If you genuinely need to dispose,
 * call `Analytics.getInstance().shutdown()` yourself.
 */

import { useEffect, useRef, type PropsWithChildren } from 'react';
import { Analytics } from './Analytics';
import { AnalyticsTouchHandler } from './capture/TapAutocapture';
import type { AnalyticsConfig } from './types';

interface Props extends PropsWithChildren {
  apiKey: string;
  config?: Omit<AnalyticsConfig, 'apiKey'>;
  /**
   * Capture taps/long-presses app-wide. Defaults to `config.enableAutoCapture`
   * (which itself defaults to true). Pass `false` to opt out here specifically.
   */
  captureTouches?: boolean;
}

export function AnalyticsProvider({
  apiKey,
  config,
  captureTouches,
  children,
}: Props) {
  const didInit = useRef(false);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;

    void Analytics.init({ apiKey, ...(config ?? {}) }).catch((err) => {
      // Analytics already logs; swallow here so SDK init failure can't
      // crash the host app.

      console.warn('[Analytics] Provider init failed:', err);
    });
    // We intentionally only re-run if the apiKey changes, not on config
    // object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  const touchEnabled = captureTouches ?? config?.enableAutoCapture ?? true;

  return (
    <AnalyticsTouchHandler enabled={touchEnabled}>
      {children}
    </AnalyticsTouchHandler>
  );
}
