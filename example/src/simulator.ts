/**
 * Demo event simulator — fires a realistic shopping journey through the REAL
 * SDK (the typed `analytics` facade), so the dashboard fills with accurate,
 * end-to-end data without you tapping every button. Taps are synthesized via
 * the internal tap emitter so heatmaps fill too.
 *
 * This is a test/demo aid that lives in the example app only — real apps never
 * do this.
 */
import { Analytics } from '@zentra-sh/react-native';
import { analytics } from './analytics';
import { PRODUCTS, type Product } from './store';

const PROMOS = ['TRAIL10', 'SUMMIT20'];
const SEARCHES = ['tent', 'boots', 'lamp', 'stove', 'pack', 'bottle'];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

/** Synthesize a tap on the given screen so the per-screen heatmap fills. */
function tap(screen: string): void {
  try {
    Analytics.getInstance()._emitTapEvent('tap', {
      screen_name: screen,
      element_id: 'sim',
      coords_normalized: [Math.random(), Math.random()],
      orientation: 'portrait',
    });
  } catch {
    // SDK not ready yet — ignore
  }
}

// ─── Journey state (one looping "session" of shopping) ────────────────────
let cart: Product[] = [];
let last: Product | null = null;
let step = 0;

const STEPS: Array<() => string> = [
  () => {
    analytics.screen('Catalog');
    tap('Catalog');
    return 'viewed Catalog';
  },
  () => {
    const q = pick(SEARCHES);
    analytics.track('search_performed', {
      query: q,
      results: 1 + Math.floor(Math.random() * 6),
    });
    tap('Catalog');
    return `searched "${q}"`;
  },
  () => {
    last = pick(PRODUCTS);
    analytics.screen('Product');
    analytics.track('product_viewed', {
      product_id: last.id,
      name: last.name,
      price: last.price,
      category: last.category,
    });
    tap('Product');
    return `viewed ${last.name}`;
  },
  () => {
    if (last) {
      cart.push(last);
      analytics.track('add_to_cart', {
        product_id: last.id,
        name: last.name,
        price: last.price,
        quantity: 1,
      });
    }
    tap('Product');
    return 'added to cart';
  },
  () => {
    analytics.screen('Cart');
    if (Math.random() < 0.5) {
      analytics.track('promo_applied', {
        code: pick(PROMOS),
        discount_pct: 10,
      });
    }
    tap('Cart');
    return 'viewed Cart';
  },
  () => {
    const total = cart.reduce((s, p) => s + p.price, 0) || 49;
    analytics.track('checkout_started', {
      cart_value: Number(total.toFixed(2)),
      item_count: cart.length || 1,
      currency: 'USD',
    });
    analytics.screen('Checkout');
    tap('Checkout');
    return 'started checkout';
  },
  () => {
    const total = cart.reduce((s, p) => s + p.price, 0) || 49;
    analytics.track('purchase_completed', {
      revenue: Number(total.toFixed(2)),
      currency: 'USD',
      item_count: cart.length || 1,
      plan_type: 'one_time',
    });
    void analytics.flush();
    cart = [];
    return `purchased $${total.toFixed(2)}`;
  },
  () => {
    analytics.screen('Profile');
    if (Math.random() < 0.4) {
      analytics.identify(`user_${Math.floor(100 + Math.random() * 900)}`, {
        plan: 'pro',
      });
      return 'identified user';
    }
    return 'viewed Profile';
  },
  () => {
    if (Math.random() < 0.3) {
      analytics.captureException(
        new Error('Simulated checkout glitch'),
        { where: 'simulator' },
        { level: 'warning' }
      );
      return 'reported an error';
    }
    analytics.track('app_rated', { stars: 4 + Math.round(Math.random()) });
    return 'rated the app';
  },
];

/** Fire one step of the journey; returns a short human label of what it did. */
export function simStep(): string {
  const fn = STEPS[step % STEPS.length]!;
  step++;
  return fn();
}

/** Fire many steps at once to populate the dashboard quickly. */
export function simBurst(n = 20): void {
  for (let i = 0; i < n; i++) simStep();
}
