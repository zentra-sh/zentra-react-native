/**
 * useAnalyticsNavigation — drop-in React Navigation auto-capture.
 *
 * Usage:
 *   function Root() {
 *     const ref = useAnalyticsNavigation();
 *     return <NavigationContainer ref={ref}>...</NavigationContainer>;
 *   }
 *
 * On every navigation state change we read the active route name + params
 * (filtered of PII via the SDK's PII pass when emitted as a screen event)
 * and call Analytics.screen(name, { previous_screen, params, route_path }).
 *
 * Implementation notes
 *  - We import the NavigationContainer's ref type by structural shape only,
 *    so we don't take a hard dependency on @react-navigation/native — the
 *    consumer already has it.
 *  - We track the *previous* screen by holding a ref between renders.
 */

import { useCallback, useEffect, useRef } from 'react';
import { analytics } from '../api';

// Minimal structural type matching @react-navigation/native's
// NavigationContainerRef — avoids the peer-dep at SDK level.
interface NavContainerLike {
  getCurrentRoute?: () =>
    | { name?: string; params?: Record<string, unknown>; path?: string }
    | undefined;
  addListener?: (event: 'state', cb: () => void) => () => void;
}

// React.MutableRefObject<NavContainerLike | null> equivalent without importing React types
type NavRef = { current: NavContainerLike | null };

export function useAnalyticsNavigation<
  T extends NavContainerLike = NavContainerLike,
>(): NavRef {
  // We accept generic T so the consumer can pass through their actual ref type
  // (NavigationContainerRef<RootStackParamList>) without losing type safety.
  const ref = useRef<T | null>(null) as { current: T | null };
  const previousScreen = useRef<string | null>(null);

  const handleStateChange = useCallback(() => {
    const route = ref.current?.getCurrentRoute?.();
    if (!route?.name) return;
    if (route.name === previousScreen.current) return; // de-dup

    // Facade buffers if init hasn't finished, so the first screen view (fired on
    // mount, possibly before AnalyticsProvider's init resolves) isn't dropped.
    analytics.screen(route.name, {
      previous_screen: previousScreen.current,
      params: route.params ?? undefined,
      route_path: route.path,
    });

    previousScreen.current = route.name;
  }, []);

  useEffect(() => {
    const container = ref.current;
    if (!container?.addListener) return undefined;
    const unsubscribe = container.addListener('state', handleStateChange);
    // Fire once for the initial route
    handleStateChange();
    return () => {
      unsubscribe?.();
    };
  }, [handleStateChange]);

  return ref as NavRef;
}
