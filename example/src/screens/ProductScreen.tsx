import { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import type { Nav } from '../navigation';
import { analytics } from '../analytics';
import { PRODUCTS, useCart } from '../store';
import { C, money, Button, Card, Pill, Row } from '../ui';

export default function ProductScreen({
  nav,
  params,
}: {
  nav: Nav;
  params?: Record<string, unknown>;
}) {
  const product = PRODUCTS.find((p) => p.id === params?.id) ?? PRODUCTS[0]!;
  const cart = useCart();
  const [qty, setQty] = useState(1);

  // Fire a typed product_viewed once when the screen opens. (The screen_view
  // itself is auto-captured by React Navigation — this adds rich context.)
  useEffect(() => {
    analytics.track('product_viewed', {
      product_id: product.id,
      name: product.name,
      price: product.price,
      category: product.category,
    });
  }, [product]);

  const addToCart = () => {
    cart.add(product, qty);
    analytics.track('add_to_cart', {
      product_id: product.id,
      name: product.name,
      price: product.price,
      quantity: qty,
    });
    nav.navigate('Cart');
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, gap: 16 }}
    >
      <Card style={{ alignItems: 'center', paddingVertical: 36 }}>
        <Text style={{ fontSize: 88 }}>{product.emoji}</Text>
      </Card>

      <View style={{ gap: 6 }}>
        <Pill label={product.category} tone="primary" />
        <Text style={styles.name}>{product.name}</Text>
        <Text style={styles.price}>{money(product.price)}</Text>
        <Text style={styles.blurb}>{product.blurb}</Text>
      </View>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={styles.qtyLabel}>Quantity</Text>
          <Row>
            <Button
              title="–"
              variant="secondary"
              onPress={() => setQty((q) => Math.max(1, q - 1))}
            />
            <Text style={styles.qty}>{qty}</Text>
            <Button
              title="+"
              variant="secondary"
              onPress={() => setQty((q) => q + 1)}
            />
          </Row>
        </Row>
      </Card>

      <Button
        title={`Add ${qty} to cart · ${money(product.price * qty)}`}
        onPress={addToCart}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  name: { color: C.text, fontSize: 24, fontWeight: '800' },
  price: { color: C.primary, fontSize: 20, fontWeight: '800' },
  blurb: { color: C.muted, fontSize: 15, lineHeight: 22, marginTop: 4 },
  qtyLabel: { color: C.text, fontSize: 15, fontWeight: '700' },
  qty: {
    color: C.text,
    fontSize: 18,
    fontWeight: '800',
    minWidth: 28,
    textAlign: 'center',
  },
});
