import { useMemo, useState } from 'react';
import { View, StatusBar } from 'react-native';
import { AnalyticsProvider, useScreenTracking } from '@zentra-sh/react-native';
import { CartProvider } from './store';
import {
  Header,
  TabBar,
  STATUSBAR_PAD,
  type Nav,
  type TabId,
  type ShopScreen,
} from './navigation';
import CatalogScreen from './screens/CatalogScreen';
import ProductScreen from './screens/ProductScreen';
import CartScreen from './screens/CartScreen';
import CheckoutScreen from './screens/CheckoutScreen';
import ActivityScreen from './screens/ActivityScreen';
import ProfileScreen from './screens/ProfileScreen';
import { C } from './ui';

/**
 * Thicket Outfitters — full demo store wired to the analytics SDK.
 *
 * One provider initializes the SDK + auto-captures taps. `useScreenTracking`
 * auto-captures screen views as the user moves around. Every screen fires
 * realistic typed events, so the dashboard (Live, Sessions, Screens, Events,
 * Revenue, Errors) fills with real, accurate data.
 */
const SHOP_TITLES: Record<ShopScreen, string> = {
  Catalog: 'Thicket Outfitters',
  Product: 'Product',
  Cart: 'Your cart',
  Checkout: 'Checkout',
};

function Root() {
  const [tab, setTab] = useState<TabId>('Shop');
  const [stack, setStack] = useState<
    { screen: ShopScreen; params?: Record<string, unknown> }[]
  >([{ screen: 'Catalog' }]);
  const top = stack[stack.length - 1]!;

  const nav: Nav = useMemo(
    () => ({
      navigate: (screen, params) => {
        setTab('Shop');
        setStack((s) => [...s, { screen, params }]);
      },
      goBack: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
      switchTab: (t) => setTab(t),
      home: () => {
        setTab('Shop');
        setStack([{ screen: 'Catalog' }]);
      },
    }),
    []
  );

  // Current screen name → auto screen-view tracking (router-agnostic SDK hook).
  const currentName = tab === 'Shop' ? top.screen : tab;
  useScreenTracking(currentName);

  let content: React.ReactNode;
  if (tab === 'Shop') {
    content =
      top.screen === 'Catalog' ? (
        <CatalogScreen nav={nav} />
      ) : top.screen === 'Product' ? (
        <ProductScreen nav={nav} params={top.params} />
      ) : top.screen === 'Cart' ? (
        <CartScreen nav={nav} />
      ) : (
        <CheckoutScreen nav={nav} />
      );
  } else if (tab === 'Activity') {
    content = <ActivityScreen />;
  } else {
    content = <ProfileScreen />;
  }

  const canGoBack = tab === 'Shop' && stack.length > 1;
  const title = tab === 'Shop' ? SHOP_TITLES[top.screen] : tab;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: STATUSBAR_PAD }}>
      <Header title={title} canGoBack={canGoBack} onBack={nav.goBack} />
      <View style={{ flex: 1 }}>{content}</View>
      <TabBar tab={tab} onSelect={setTab} />
    </View>
  );
}

export default function App() {
  return (
    <>
      <StatusBar barStyle="light-content" backgroundColor={C.surface} />
      <AnalyticsProvider
        // Put your own key here, or set ZENTRA_API_KEY in the environment.
        // NEVER commit a real key: this file previously hardcoded a live ingest
        // key, which would have been readable by anyone once this repo is public.
        apiKey={process.env.ZENTRA_API_KEY ?? 'zen_replace_me'}
        config={{
          debug: true,
          appName: 'Thicket Outfitters',
          appVersion: '1.2.0',
          appBuild: '42',
          appNamespace: 'com.thicket.outfitters',
          // @internal override — the published SDK defaults to the hosted
          // endpoint and app developers never set this. Point it at your own
          // backend for local work, e.g. the Android emulator host:
          //   baseUrl: 'http://10.0.2.2:3001/api/v1'
          ...(process.env.ZENTRA_BASE_URL
            ? { baseUrl: process.env.ZENTRA_BASE_URL }
            : {}),
        }}
      >
        <CartProvider>
          <Root />
        </CartProvider>
      </AnalyticsProvider>
    </>
  );
}
