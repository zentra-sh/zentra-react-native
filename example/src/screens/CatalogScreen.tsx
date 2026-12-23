import { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  StyleSheet,
} from 'react-native';
import type { Nav } from '../navigation';
import { analytics } from '../analytics';
import { PRODUCTS, useCart, type Product } from '../store';
import { C, money, Pill } from '../ui';

export default function CatalogScreen({ nav }: { nav: Nav }) {
  const [query, setQuery] = useState('');
  const cart = useCart();

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PRODUCTS;
    return PRODUCTS.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)
    );
  }, [query]);

  const onSearchSubmit = () => {
    const q = query.trim();
    if (!q) return;
    analytics.track('search_performed', { query: q, results: results.length });
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={styles.searchWrap}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={onSearchSubmit}
          returnKeyType="search"
          placeholder="Search gear…"
          placeholderTextColor={C.muted}
          style={styles.search}
        />
      </View>
      <FlatList
        data={results}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 12 }}
        ListHeaderComponent={
          <Text style={styles.heading}>
            Trail & Camp · {results.length} items
          </Text>
        }
        renderItem={({ item }) => (
          <ProductRow
            product={item}
            onPress={() => nav.navigate('Product', { id: item.id })}
          />
        )}
      />
      <Pressable style={styles.cartBar} onPress={() => nav.navigate('Cart')}>
        <Text style={styles.cartBarText}>🛒 View cart</Text>
        <Text style={styles.cartBarText}>
          {cart.count} item{cart.count === 1 ? '' : 's'} · {money(cart.total)}
        </Text>
      </Pressable>
    </View>
  );
}

function ProductRow({
  product,
  onPress,
}: {
  product: Product;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
      <Text style={styles.emoji}>{product.emoji}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.name}>{product.name}</Text>
        <Text style={styles.blurb} numberOfLines={1}>
          {product.blurb}
        </Text>
        <View style={{ marginTop: 6 }}>
          <Pill label={product.category} tone="primary" />
        </View>
      </View>
      <Text style={styles.price}>{money(product.price)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searchWrap: { padding: 16, paddingBottom: 6, backgroundColor: C.bg },
  search: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    color: C.text,
  },
  heading: { color: C.muted, fontSize: 13, fontWeight: '700', marginBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
  },
  emoji: { fontSize: 34 },
  name: { color: C.text, fontSize: 16, fontWeight: '700' },
  blurb: { color: C.muted, fontSize: 13, marginTop: 2 },
  price: { color: C.text, fontSize: 16, fontWeight: '800' },
  cartBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: C.primary,
  },
  cartBarText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
