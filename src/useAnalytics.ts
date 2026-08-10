/**
 * useAnalytics() — the React way to reach the SDK from a component.
 *
 *   function CheckoutButton() {
 *     const analytics = useAnalytics();
 *     return <Button onPress={() => analytics.track('checkout_started')} />;
 *   }
 *
 * Returns the same stable `analytics` facade (safe before init — calls buffer
 * and replay), so there's no provider-context plumbing and the reference never
 * changes between renders.
 */

import { analytics, type AnalyticsApi } from './api';
import type { EventMap, TypedAnalytics } from './typed';

/** Loose facade (untyped events). */
export function useAnalytics(): AnalyticsApi;
/** Typed facade — pass your event catalogue: `useAnalytics<MyEvents>()`. */
export function useAnalytics<Events extends EventMap>(): TypedAnalytics<Events>;
export function useAnalytics(): AnalyticsApi {
  return analytics;
}
