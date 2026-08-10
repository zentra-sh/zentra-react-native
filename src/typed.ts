/**
 * Type-safe events (opt-in).
 *
 * Define your event catalogue once, then get autocomplete on event names and
 * compile-time checks on each event's properties:
 *
 *   import { createAnalytics } from '@zentra-sh/react-native';
 *
 *   type Events = {
 *     checkout_started: { cart_value: number; item_count: number };
 *     purchase_completed: { revenue: number; currency: string };
 *     app_rated: void;                 // no properties
 *   };
 *
 *   export const analytics = createAnalytics<Events>();
 *
 *   analytics.track('checkout_started', { cart_value: 49, item_count: 3 }); // ✓
 *   analytics.track('checkout_started', { cart_value: 49 });    // ✗ missing item_count
 *   analytics.track('chekout_strated', {});                     // ✗ unknown event
 *   analytics.track('app_rated');                               // ✓ no props needed
 *
 * It returns the SAME runtime object as the loose `analytics` facade — this is
 * purely a typing layer (zero runtime cost, still buffers before init).
 */

import { analytics, type AnalyticsApi } from './api';

/** A catalogue mapping each event name to its properties (`void` = none). */
export type EventMap = Record<string, Record<string, unknown> | void>;

/**
 * The `analytics` facade with a `track()` constrained to your {@link EventMap}.
 * Every other method is unchanged.
 */
export interface TypedAnalytics<Events extends EventMap>
  extends Omit<AnalyticsApi, 'track'> {
  track<K extends keyof Events & string>(
    event: K,
    // No second arg for `void` events; required + typed otherwise.
    ...args: Events[K] extends void ? [] : [properties: Events[K]]
  ): void;
}

/**
 * Wrap the singleton facade with your event catalogue. Export the result and
 * use it everywhere in place of the untyped `analytics`.
 */
export function createAnalytics<
  Events extends EventMap,
>(): TypedAnalytics<Events> {
  return analytics as unknown as TypedAnalytics<Events>;
}
