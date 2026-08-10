/**
 * useScreenTracking — router-agnostic automatic screen views.
 *
 * Give it the current route (name or path) and, optionally, its params.
 * Whenever the value changes, the SDK emits a `screen` view with
 * `previous_screen` filled in for you. Uses the `analytics` facade, so it's
 * safe before init (calls buffer) — no try/catch, no readiness checks.
 *
 * Expo Router (drop into your root `app/_layout.tsx`):
 *   import { usePathname, useGlobalSearchParams } from 'expo-router';
 *   import { useScreenTracking } from '@zentra-sh/react-native';
 *
 *   export default function RootLayout() {
 *     useScreenTracking(usePathname(), useGlobalSearchParams());
 *     return <Stack />;
 *   }
 *
 * Any other router works the same way — pass whatever string identifies the
 * current screen. (For React Navigation, prefer `useAnalyticsNavigation()`,
 * which reads the active route off the container ref automatically.)
 */

import { useEffect, useRef } from 'react';
import { analytics } from '../api';

export function useScreenTracking(
  screen: string | null | undefined,
  params?: Record<string, unknown>
): void {
  const previous = useRef<string | null>(null);
  // Keep the latest params without making them a dependency — a screen change
  // is what drives the event, not a new params object identity each render.
  const latestParams = useRef<Record<string, unknown> | undefined>(params);
  latestParams.current = params;

  useEffect(() => {
    if (!screen || screen === previous.current) return;
    analytics.screen(screen, {
      previous_screen: previous.current,
      params: latestParams.current,
      route_path: screen,
    });
    previous.current = screen;
  }, [screen]);
}
