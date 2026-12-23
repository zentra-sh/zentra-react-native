/**
 * App-wide typed analytics facade. Define the event catalogue once and every
 * `analytics.track(...)` call across the app is autocompleted + type-checked.
 */
import { createAnalytics } from '@zentra-sh/react-native';

export type AppEvents = {
  search_performed: { query: string; results: number };
  product_viewed: {
    product_id: string;
    name: string;
    price: number;
    category: string;
  };
  add_to_cart: {
    product_id: string;
    name: string;
    price: number;
    quantity: number;
  };
  remove_from_cart: { product_id: string; name: string };
  promo_applied: { code: string; discount_pct: number };
  checkout_started: {
    cart_value: number;
    item_count: number;
    currency: string;
  };
  purchase_completed: {
    revenue: number;
    currency: string;
    item_count: number;
    plan_type: string;
  };
  subscription_renewed: {
    revenue: number;
    currency: string;
    product_id: string;
    period: string;
  };
  app_rated: { stars: number };
  button_pressed: { location: string; label: string };
};

export const analytics = createAnalytics<AppEvents>();
