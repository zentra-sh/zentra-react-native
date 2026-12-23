/**
 * Demo product catalog + a tiny cart store (React context). No persistence —
 * it's a demo; the point is to generate realistic analytics events.
 */
import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

export type Product = {
  id: string;
  name: string;
  price: number;
  category: string;
  emoji: string;
  blurb: string;
};

export const PRODUCTS: Product[] = [
  {
    id: 'p_tent',
    name: 'Trailhead Tent',
    price: 189.0,
    category: 'Camping',
    emoji: '⛺️',
    blurb: '2-person, 3-season, 2.4kg packed.',
  },
  {
    id: 'p_bottle',
    name: 'Summit Bottle',
    price: 28.0,
    category: 'Hydration',
    emoji: '🧴',
    blurb: 'Insulated 750ml, 24h cold.',
  },
  {
    id: 'p_boots',
    name: 'Granite Boots',
    price: 145.0,
    category: 'Footwear',
    emoji: '🥾',
    blurb: 'Waterproof, vibram sole.',
  },
  {
    id: 'p_lamp',
    name: 'Halo Headlamp',
    price: 39.0,
    category: 'Lighting',
    emoji: '🔦',
    blurb: '400 lumens, USB-C, IPX7.',
  },
  {
    id: 'p_pack',
    name: 'Ridge Pack 45L',
    price: 220.0,
    category: 'Packs',
    emoji: '🎒',
    blurb: 'Ventilated back, rain cover.',
  },
  {
    id: 'p_stove',
    name: 'Ember Stove',
    price: 64.0,
    category: 'Cooking',
    emoji: '🔥',
    blurb: 'Folding, boils 1L in 3 min.',
  },
  {
    id: 'p_map',
    name: 'Topo Map Pack',
    price: 18.0,
    category: 'Navigation',
    emoji: '🗺️',
    blurb: 'Waterproof regional set.',
  },
  {
    id: 'p_chair',
    name: 'Basecamp Chair',
    price: 52.0,
    category: 'Camping',
    emoji: '🪑',
    blurb: 'Packs to 1L, holds 120kg.',
  },
];

export type CartLine = { product: Product; qty: number };

type CartCtx = {
  lines: CartLine[];
  add: (p: Product, qty: number) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** Apply a promo code; returns the discount % granted (0 if invalid). */
  applyPromo: (code: string) => number;
  count: number;
  subtotal: number;
  discountPct: number;
  promoCode: string | null;
  /** Subtotal after the promo discount — the amount actually charged. */
  total: number;
};

const Ctx = createContext<CartCtx | null>(null);

const PROMOS: Record<string, number> = { TRAIL10: 10, SUMMIT20: 20 };

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discountPct, setDiscountPct] = useState(0);
  const [promoCode, setPromoCode] = useState<string | null>(null);

  const add = useCallback((p: Product, qty: number) => {
    setLines((prev) => {
      const i = prev.findIndex((l) => l.product.id === p.id);
      if (i >= 0) {
        const next = [...prev];
        const cur = next[i]!;
        next[i] = { ...cur, qty: cur.qty + qty };
        return next;
      }
      return [...prev, { product: p, qty }];
    });
  }, []);

  const remove = useCallback((id: string) => {
    setLines((prev) => prev.filter((l) => l.product.id !== id));
  }, []);

  const clear = useCallback(() => {
    setLines([]);
    setDiscountPct(0);
    setPromoCode(null);
  }, []);

  const applyPromo = useCallback((code: string) => {
    const c = code.trim().toUpperCase();
    const pct = PROMOS[c] ?? 0;
    setDiscountPct(pct);
    setPromoCode(c || null);
    return pct;
  }, []);

  const value = useMemo<CartCtx>(() => {
    const count = lines.reduce((n, l) => n + l.qty, 0);
    const subtotal = lines.reduce((s, l) => s + l.qty * l.product.price, 0);
    // Single source of truth for what's charged — promo applied here, so every
    // revenue event (checkout_started, purchase_completed) stays consistent.
    const total = Number((subtotal * (1 - discountPct / 100)).toFixed(2));
    return {
      lines,
      add,
      remove,
      clear,
      applyPromo,
      count,
      subtotal,
      discountPct,
      promoCode,
      total,
    };
  }, [lines, add, remove, clear, applyPromo, discountPct, promoCode]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart must be used within CartProvider');
  return c;
}
