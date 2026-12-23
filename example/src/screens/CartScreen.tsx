import { useState } from 'react';
import { View, Text, TextInput, ScrollView, StyleSheet } from 'react-native';
import type { Nav } from '../navigation';
import { analytics } from '../analytics';
import { useCart } from '../store';
import { C, money, Button, Card, Row } from '../ui';

export default function CartScreen({ nav }: { nav: Nav }) {
  const cart = useCart();
  const [promo, setPromo] = useState('');

  const applyPromo = () => {
    const code = promo.trim();
    if (!code) return;
    const pct = cart.applyPromo(code);
    analytics.track('promo_applied', {
      code: code.toUpperCase(),
      discount_pct: pct,
    });
  };

  const checkout = () => {
    analytics.track('checkout_started', {
      cart_value: cart.total, // discounted total — matches purchase_completed
      item_count: cart.count,
      currency: 'USD',
    });
    nav.navigate('Checkout');
  };

  if (cart.lines.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={{ fontSize: 56 }}>🛒</Text>
        <Text style={styles.emptyText}>Your cart is empty</Text>
        <Button
          title="Browse gear"
          variant="secondary"
          onPress={() => nav.home()}
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      {cart.lines.map((l) => (
        <Card key={l.product.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row style={{ flex: 1 }}>
              <Text style={{ fontSize: 30 }}>{l.product.emoji}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{l.product.name}</Text>
                <Text style={styles.muted}>
                  {l.qty} × {money(l.product.price)}
                </Text>
              </View>
            </Row>
            <Button
              title="Remove"
              variant="ghost"
              onPress={() => {
                analytics.track('remove_from_cart', {
                  product_id: l.product.id,
                  name: l.product.name,
                });
                cart.remove(l.product.id);
              }}
            />
          </Row>
        </Card>
      ))}

      <Card>
        <Text style={styles.promoLabel}>Promo code (try TRAIL10)</Text>
        <Row>
          <TextInput
            value={promo}
            onChangeText={setPromo}
            autoCapitalize="characters"
            placeholder="CODE"
            placeholderTextColor={C.muted}
            style={styles.input}
          />
          <Button title="Apply" variant="secondary" onPress={applyPromo} />
        </Row>
        {cart.discountPct > 0 && (
          <Text style={styles.saved}>✓ {cart.discountPct}% off applied</Text>
        )}
      </Card>

      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <Text style={styles.totalLabel}>Total</Text>
        <Text style={styles.total}>{money(cart.total)}</Text>
      </Row>
      <Button title="Checkout" onPress={checkout} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  empty: {
    flex: 1,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  emptyText: { color: C.muted, fontSize: 16, fontWeight: '600' },
  name: { color: C.text, fontSize: 15, fontWeight: '700' },
  muted: { color: C.muted, fontSize: 13, marginTop: 2 },
  promoLabel: {
    color: C.muted,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  input: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    backgroundColor: C.surface2,
    borderWidth: 1,
    borderColor: C.border,
    color: C.text,
  },
  saved: { color: C.success, fontSize: 13, fontWeight: '700', marginTop: 8 },
  totalLabel: { color: C.text, fontSize: 18, fontWeight: '700' },
  total: { color: C.text, fontSize: 22, fontWeight: '900' },
});
