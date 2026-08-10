# @zentra-sh/react-native

Analytics for React Native apps — screens, sessions, custom events, crashes, and
revenue in one dashboard. Works with Expo.

**[zentra.sh](https://zentra.sh)** · [React Native analytics](https://zentra.sh/react-native-analytics) · [Docs](https://zentra.sh/docs) · [Quickstart](https://zentra.sh/docs/quickstart)

Full API reference: [`SDK_REFERENCE.md`](./SDK_REFERENCE.md).

---

## Install

```sh
npm install @zentra-sh/react-native @react-native-async-storage/async-storage
# or
yarn add @zentra-sh/react-native @react-native-async-storage/async-storage
```

`@react-native-async-storage/async-storage` is an **optional peer dep**. Without it the SDK still runs but IDs and the event queue don't persist across launches (a one-time console warning surfaces).

`@react-native-community/netinfo` is also an **optional peer dep** — install it to fill the network context (connection type / cellular generation) and emit `connectivity_changed`. Without it, network stays `unknown`.

---

## Usage

```tsx
import { AnalyticsProvider } from '@zentra-sh/react-native';

export default function App() {
  return (
    <AnalyticsProvider
      apiKey="pk_prod_xxxxx"
      config={{
        appName: 'Acme',
        appVersion: '2.4.1',
        appBuild: '218',
        appNamespace: 'com.acme.app',
        debug: __DEV__,
      }}
    >
      <YourApp />
    </AnalyticsProvider>
  );
}
```

That's the whole setup — the provider initialises the SDK **and** auto-captures
taps app-wide (for heatmaps). No URL to configure; the SDK ships pointing at the
hosted backend.

Then anywhere in your app, use the `analytics` facade — no `getInstance()`, and
calls made before init are buffered, so they never throw:

```ts
import { analytics } from '@zentra-sh/react-native';

analytics.track('checkout_started', { cart_value: 49 });
analytics.screen('Catalog');
analytics.identify('user_42', { plan: 'pro' });
analytics.captureException(error);
```

Inside components, `useAnalytics()` returns the same object:

```tsx
import { useAnalytics } from '@zentra-sh/react-native';

function BuyButton() {
  const analytics = useAnalytics();
  return <Button onPress={() => analytics.track('buy_tapped')} />;
}
```

### Auto screen tracking (React Navigation)

```tsx
import { NavigationContainer } from '@react-navigation/native';
import { useAnalyticsNavigation } from '@zentra-sh/react-native';

function Root() {
  const ref = useAnalyticsNavigation();
  return <NavigationContainer ref={ref}>{/* ... */}</NavigationContainer>;
}
```

---

## What ships in v1

- **Identity** — anonymous_id + install_id persisted, `identify`, `alias`, `setUserProperties`, `reset`
- **Sessions** — `session_start` on cold start (or resume within 5min), `heartbeat` every 30s while foreground, best-effort `app_foreground` / `app_background`
- **Events** — `track(name, props)` for custom, `screen(name, props)` for manual screens, auto-capture via `useAnalyticsNavigation` and the provider's built-in tap handler
- **Auto-capture (zero code)** — app lifecycle (`app_open` / foreground / background), screen views (React Navigation), taps & gestures, **time-on-screen**, **deep links** (`deep_link_opened`), **orientation changes**, and connection type (with NetInfo). Opt-in **auto network-request capture** (`fetch`/XHR → `http_request`) via `enableNetworkMonitoring`.
- **Errors** — global JS handler + `unhandledrejection` + `captureException()`, with a rolling 50-event breadcrumb buffer attached
- **Transport** — persisted FIFO queue (1000 cap, FIFO drop on overflow), batched HTTP every 30s or 100 events, exponential backoff retry (1/2/5/15/60s), ULID dedup, 413-split, 429 `Retry-After` respect
- **Remote config** — fetched on init + every hour. Killswitch, sampling rate, batch tuning, max breadcrumbs all overridable without an SDK release
- **Privacy** — PII auto-masking on property keys matching `/email/i`, `/phone/i`, `/_token$/i`, etc. Custom rules via `piiMaskingRules`. `setConsent(false)` drops all events
- **Time correction** — every batch carries `sent_at` so the server can adjust for clock skew

## What's NOT in v1 yet

- Native crash capture (`crash`), ANR, app hang, OOM
- Cold start, FPS sampling, network monitoring
- Session replay (`replay_frame`)
- Install referrer + UTM attribution from native side
- Native module enrichment of `context.device` (real model name, carrier, is_emulator)

These are the next SDK phases per `SDK_CONTRACT.md` §12.

---

## API reference

Call these on the **`analytics` facade** (or the `useAnalytics()` hook) — both
safe before init.

| Call | Purpose |
|---|---|
| `analytics.track(name, props?)` | Emit a custom event. |
| `analytics.screen(name, props?)` | Manual screen view (auto-capture is preferred). |
| `analytics.identify(userId, traits?)` | Set the current `user_id` and merge traits. Flushes immediately. |
| `analytics.alias(previousId)` | Link a prior anonymous id to the current user. |
| `analytics.setUserProperties(props)` | Merge into stored user properties. |
| `analytics.reset()` | Best-effort flush, then wipe identity + queue + breadcrumbs. New anonymous_id. |
| `analytics.setConsent(granted, scope?)` | scope = `'analytics' \| 'replay' \| 'all'` (default `'all'`). |
| `analytics.optOut()` / `analytics.optIn()` | Shortcuts for `setConsent(false/true, 'all')`. |
| `analytics.captureException(err, ctx?)` | Manual error report. Carries breadcrumbs. |
| `analytics.addBreadcrumb({ message, category, data, level })` | Append to the rolling buffer. |
| `analytics.flush()` | Force a batch send now. Returns a Promise. |
| `analytics.getUserId()` / `analytics.getAnonymousId()` | Read-only (null before init). |
| `analytics.isReady()` | True once init has completed. |

Lower-level entry points: `Analytics.init(config)` (the Provider calls it for
you), `Analytics.getInstance()` (raw instance — throws before init; adds
`.shutdown()`).

## Config (init options)

The surface is intentionally small — batching, session timeout and sampling are
managed server-side (remote config), not in your app. See `AnalyticsConfig` in
`src/types/index.ts` for the full type and doc comments.

```ts
{
  apiKey: 'pk_prod_xxx',         // required
  appName, appVersion, appBuild, appNamespace, releaseId,
  debug: __DEV__,
  enableAutoCapture: true,       // screens/taps/lifecycle/deep-links/orientation
  enableErrorTracking: true,     // uncaught JS errors + unhandled rejections
  enableNetworkMonitoring: false,// opt-in: fetch/XHR → http_request
  consentRequired: false,        // true = drop everything until setConsent(true)
  piiMaskingRules: [/zipcode/i], // extra patterns beyond the defaults
}
```

> `baseUrl` exists but is `@internal` — for local dev / self-host only (e.g.
> `http://10.0.2.2:3001/api/v1` against an emulator). Production apps never set it.

---

## Demo app

`example/src/App.tsx` is a one-screen demo with buttons for every public API.

```sh
yarn install
yarn example start
yarn example android   # or: yarn example ios
```

Replace `pk_dev_replace_me` with a real key from your backend before running.

---

## Storage layout

Persisted to AsyncStorage under the `@analytics:*` namespace:

| Key | Purpose |
|---|---|
| `anonymous_id` | Device-level identity. Cleared on `reset()` or uninstall. |
| `user_id` | After `identify()`. Cleared on `reset()`. |
| `install_id` | Generated once on first launch ever. |
| `first_seen_at` | ISO timestamp of first launch ever. |
| `session_id` / `last_heartbeat_at` | Used to resume sessions within 5min. |
| `user_properties` | Merged traits + setUserProperties. |
| `consent_state` | `{ analytics: bool, replay: bool }`. |
| `queue` | Persisted event queue (FIFO). |
| `remote_config` | Last-fetched `/v1/config` response. |

---

## License

MIT
