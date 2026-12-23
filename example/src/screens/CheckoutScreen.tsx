import { useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import type { Nav } from '../navigation';
import { analytics } from '../analytics';
import { useCart } from '../store';
import { C, money, Button, Card, Row } from '../ui';

export default function CheckoutScreen({ nav }: { nav: Nav }) {
  const cart = useCart();
  const [done, setDone] = useState<string | null>(null);

  const pay = () => {
    const revenue = Number(cart.total.toFixed(2));
    analytics.track('purchase_completed', {
      revenue,
      currency: 'USD',
      item_count: cart.count,
      plan_type: 'one_time',
    });
    void analytics.flush(); // get revenue to the dashboard immediately
    cart.clear();
    setDone(`Paid ${money(revenue)} — thank you!`);
  };

  const subscribe = () => {
    analytics.track('subscription_renewed', {
      revenue: 9.99,
      currency: 'USD',
      product_id: 'pro_monthly',
      period: 'monthly',
    });
    void analytics.flush();
    setDone('Pro subscription active — $9.99/mo');
  };

  if (done) {
    return (
      <View style={styles.success}>
        <Text style={{ fontSize: 64 }}>✅</Text>
        <Text style={styles.successText}>{done}</Text>
        <Button title="Back to shop" onPress={() => nav.home()} />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 16 }}
    >
      <Card>
        <Text style={styles.section}>Order summary</Text>
        {cart.lines.map((l) => (
          <Row
            key={l.product.id}
            style={{ justifyContent: 'space-between', marginTop: 8 }}
          >
            <Text style={styles.item}>
              {l.qty} × {l.product.name}
            </Text>
            <Text style={styles.item}>{money(l.qty * l.product.price)}</Text>
          </Row>
        ))}
        {cart.discountPct > 0 && (
          <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <Text style={styles.discount}>
              Promo {cart.promoCode} (−{cart.discountPct}%)
            </Text>
            <Text style={styles.discount}>
              −{money(cart.subtotal - cart.total)}
            </Text>
          </Row>
        )}
        <View style={styles.divider} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={styles.total}>Total</Text>
          <Text style={styles.total}>{money(cart.total)}</Text>
        </Row>
      </Card>

      <Button
        title={`Pay ${money(cart.total)}`}
        variant="success"
        onPress={pay}
        disabled={cart.count === 0}
      />

      <Card>
        <Text style={styles.section}>Or go Pro</Text>
        <Text style={styles.muted}>
          Unlimited routes & offline maps — $9.99/mo. Fires a recurring revenue
          event.
        </Text>
        <View style={{ height: 12 }} />
        <Button
          title="Start Pro subscription"
          variant="secondary"
          onPress={subscribe}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  success: {
    flex: 1,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  successText: {
    color: C.text,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  section: {
    color: C.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  item: { color: C.text, fontSize: 15 },
  discount: { color: C.success, fontSize: 15, fontWeight: '600' },
  muted: { color: C.muted, fontSize: 14, lineHeight: 20, marginTop: 6 },
  divider: { height: 1, backgroundColor: C.border, marginVertical: 12 },
  total: { color: C.text, fontSize: 18, fontWeight: '900' },
});
