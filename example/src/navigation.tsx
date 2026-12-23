/**
 * Minimal built-in navigator — pure React state, no native deps. Avoids
 * react-native-screens / safe-area-context (which fight the Windows C++ build).
 * Screen views are tracked via the SDK's router-agnostic useScreenTracking().
 */
import {
  View,
  Text,
  Pressable,
  StatusBar,
  Platform,
  StyleSheet,
} from 'react-native';
import { C } from './ui';

export type TabId = 'Shop' | 'Activity' | 'Profile';
export type ShopScreen = 'Catalog' | 'Product' | 'Cart' | 'Checkout';

export type Nav = {
  navigate: (screen: ShopScreen, params?: Record<string, unknown>) => void;
  goBack: () => void;
  switchTab: (tab: TabId) => void;
  home: () => void;
};

export const STATUSBAR_PAD =
  Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 44;

export function Header({
  title,
  canGoBack,
  onBack,
}: {
  title: string;
  canGoBack: boolean;
  onBack: () => void;
}) {
  return (
    <View style={styles.header}>
      {canGoBack ? (
        <Pressable onPress={onBack} hitSlop={12} style={styles.side}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
      ) : (
        <View style={styles.side} />
      )}
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.side} />
    </View>
  );
}

const TABS: { id: TabId; icon: string; label: string }[] = [
  { id: 'Shop', icon: '🛍️', label: 'Shop' },
  { id: 'Activity', icon: '⚡️', label: 'Activity' },
  { id: 'Profile', icon: '👤', label: 'Profile' },
];

export function TabBar({
  tab,
  onSelect,
}: {
  tab: TabId;
  onSelect: (t: TabId) => void;
}) {
  return (
    <View style={styles.tabbar}>
      {TABS.map((t) => (
        <Pressable key={t.id} style={styles.tab} onPress={() => onSelect(t.id)}>
          <Text style={{ fontSize: 19, opacity: tab === t.id ? 1 : 0.45 }}>
            {t.icon}
          </Text>
          <Text
            style={[
              styles.tabLabel,
              { color: tab === t.id ? C.primary : C.muted },
            ]}
          >
            {t.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    backgroundColor: C.surface,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  side: { width: 56 },
  back: { color: C.primary, fontSize: 16, fontWeight: '700' },
  title: {
    color: C.text,
    fontSize: 17,
    fontWeight: '800',
    flex: 1,
    textAlign: 'center',
  },
  tabbar: {
    flexDirection: 'row',
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingBottom: 8,
    paddingTop: 8,
  },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { fontSize: 12, fontWeight: '700' },
});
