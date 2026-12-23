# @zentra-sh/react-native — Full SDK Reference

Everything the SDK can do, how to do it, and a copy-paste snippet for each.
Core tracking runs in JavaScript. Native crash and device details require a native build.

---

## Table of contents
1. [Install](#1-install)
2. [Initialize](#2-initialize)
3. [Configuration](#3-configuration-all-options)
4. [What's captured automatically](#4-whats-captured-automatically)
5. [Manual API](#5-manual-api)
   - [track](#track) · [screen](#screen) · [identify](#identify) · [alias](#alias) · [setUserProperties](#setuserproperties) · [reset](#reset)
   - [captureException](#captureexception) · [addBreadcrumb](#addbreadcrumb)
   - [setConsent / optIn / optOut](#consent) · [flush](#flush) · [shutdown](#shutdown) · [getUserId / getAnonymousId](#identity-getters)
6. [Revenue tracking](#6-revenue-tracking)
7. [The event contract](#7-the-event-contract-what-goes-on-the-wire)
8. [The context block](#8-the-context-block-attached-to-every-event)
9. [Privacy: PII masking & consent](#9-privacy-pii-masking--consent)
10. [Transport & reliability](#10-transport--reliability)
11. [Remote config](#11-remote-config)
12. [What's NOT in v1](#12-whats-not-in-v1)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. Install

```sh
npm install @zentra-sh/react-native @react-native-async-storage/async-storage
# optional, for network context (connection type / cellular generation):
npm install @react-native-community/netinfo
```

Both peer deps are **optional**:
- without `async-storage`, IDs and the event queue don't persist across launches;
- without `netinfo`, network type stays `"unknown"`.

**Expo:** the JS SDK (events, sessions, screens, taps, JS errors, revenue) runs in
**Expo Go**. Native enrichment + native crash capture need a **dev build / prebuild**
(`npx expo run:android` / `eas build`) — Expo Go can't load custom native modules.
Autolinking picks the module up; no config plugin required. See the Expo Router
screen-tracking hook in §4.

---

## 2. Initialize

Do it once, as early as possible. Two equivalent ways.

### Option A — `AnalyticsProvider` (recommended)

One wrapper does both jobs: it initialises the SDK **and** auto-captures taps
across your whole tree (powers heatmaps). No separate touch handler needed.

```tsx
import { AnalyticsProvider } from '@zentra-sh/react-native';

export default function App() {
  return (
    <AnalyticsProvider
      apiKey="<YOUR_API_KEY>"
      config={{
        appName: 'MyApp',
        appVersion: '1.0.0',
        debug: __DEV__,
      }}
    >
      <RootNavigator />
    </AnalyticsProvider>
  );
}
```

### Option B — `Analytics.init`

Use this if you'd rather not mount a provider. (You then add
`<AnalyticsTouchHandler>` yourself if you want tap heatmaps — see §4.)

```ts
import Analytics, { analytics } from '@zentra-sh/react-native';

await Analytics.init({ apiKey: '<YOUR_API_KEY>' });

// Use the `analytics` facade anywhere afterwards (see §5):
analytics.track('app_ready');
```

> The SDK already points at the hosted backend — you don't configure a URL.
> Local development against your own server uses the `@internal` `baseUrl`
> option (see §3).

---

## 3. Configuration

Pass to `Analytics.init({...})` or `<AnalyticsProvider config={{...}}>`. The
surface is intentionally small — batching, session timeout, sampling and other
tuning are managed server-side (remote `/config`), not in your app.

| Option | Type / default | What it does |
|---|---|---|
| `apiKey` | `string` · **required** | Project API key. |
| `debug` | `boolean` = `false` | Verbose logging. Pair with `__DEV__`. |
| `appName` / `appVersion` / `appBuild` / `appNamespace` / `releaseId` | `string` | App metadata → `context.app` + version breakdowns. |
| `enableAutoCapture` | `boolean` = `true` | Screen/tap/lifecycle/deep-link/orientation/time-on-screen capture. |
| `enableErrorTracking` | `boolean` = `true` | Global JS error + unhandled-rejection capture. |
| `enableNetworkMonitoring` | `boolean` = `false` | Auto-capture `fetch`/XHR as `http_request` (URLs can be sensitive — opt-in). |
| `consentRequired` | `boolean` = `false` | If `true`, nothing sends until `setConsent(true)`. |
| `piiMaskingRules` | `(RegExp \| string)[]` | Extra property keys to redact (beyond defaults). |
| `onError` | `(err: Error) => void` | Hook for SDK/captured errors. |
| `onIdentify` | `(userId: string) => void` | Hook after `identify()`. |

**`AnalyticsProvider`** also takes `captureTouches?: boolean` (defaults to
`enableAutoCapture`) to opt the built-in tap capture out.

<details>
<summary><code>@internal</code> — local dev / self-host only</summary>

| Option | Type | What it does |
|---|---|---|
| `baseUrl` | `string` | Override the ingest URL, e.g. `http://10.0.2.2:3001/api/v1` for an Android emulator hitting a local server. Production apps never set this. |

</details>

---

## 4. What's captured automatically

With `enableAutoCapture` on (default), no code needed beyond setup:

| Event | Fires when |
|---|---|
| `session_start` | cold start, or resume after an idle gap (≈5 min) |
| `heartbeat` | every ≈30s while foregrounded (liveness only) |
| `app_foreground` / `app_background` | app returns / leaves foreground |
| `app_open` | each cold launch |
| `app_install` | first launch ever |
| `app_update` | app version changed since last launch |
| `screen_view` | route change (see screen tracking below) |
| `time_on_screen` | leaving a screen / backgrounding — `{ screen_name, duration_ms }` |
| `tap` / `long_press` / `swipe` | anywhere — captured by `AnalyticsProvider` |
| `deep_link_opened` | initial URL + every `Linking` open |
| `orientation_changed` | portrait ⇄ landscape |
| `connectivity_changed` | network type changes (needs NetInfo) |
| error events | uncaught JS errors + unhandled promise rejections |
| `http_request` | every `fetch`/XHR — **only if** `enableNetworkMonitoring: true` |

### Automatic screen tracking (React Navigation)

```tsx
import { NavigationContainer } from '@react-navigation/native';
import { useAnalyticsNavigation } from '@zentra-sh/react-native';

function Root() {
  const navRef = useAnalyticsNavigation(); // attach to the container
  return <NavigationContainer ref={navRef}>{/* ...screens... */}</NavigationContainer>;
}
```
Captures screen `name`, `params`, `route_path`, and `previous_screen` automatically.

### Automatic screen tracking (Expo Router)

Drop one hook into your root `app/_layout.tsx`:

```tsx
import { usePathname, useGlobalSearchParams } from 'expo-router';
import { useScreenTracking } from '@zentra-sh/react-native';

export default function RootLayout() {
  useScreenTracking(usePathname(), useGlobalSearchParams());
  return <Stack />;
}
```
`useScreenTracking(screen, params?)` is router-agnostic — pass whatever string
identifies the current screen and it emits a `screen` view (with
`previous_screen`) on every change. Works with any router, not just Expo.

### Automatic tap / heatmap capture

If you use `AnalyticsProvider` (Option A), tap capture is **already on** — nothing
to add. It emits `tap` / `long_press` with normalized coordinates + orientation,
and tags each with the screen you last tracked → tap heatmaps.

Only if you init with `Analytics.init` (Option B) do you mount the handler yourself:

```tsx
import { AnalyticsTouchHandler } from '@zentra-sh/react-native';

<AnalyticsTouchHandler>
  <App />
</AnalyticsTouchHandler>
```

### Auto network-request capture (opt-in)

```ts
await Analytics.init({
  apiKey: '<YOUR_API_KEY>',
  enableNetworkMonitoring: true, // patches fetch + XHR → http_request
});
```
Records `{ url, method, status, duration_ms }` per request. The SDK's own ingest calls
are skipped and query strings are stripped.

---

## 5. Manual API

Reach the SDK through the **`analytics` facade** — no `getInstance()`, and calls
made before init are buffered and replayed, so they never throw:

```ts
import { analytics } from '@zentra-sh/react-native';
analytics.track('checkout_started', { cart_value: 49 });
```

In components, the **`useAnalytics()`** hook returns the same object:

```tsx
import { useAnalytics } from '@zentra-sh/react-native';

function BuyButton() {
  const analytics = useAnalytics();
  return <Button onPress={() => analytics.track('buy_tapped')} />;
}
```

(`Analytics.getInstance()` still exists and returns the underlying instance, but
throws if called before init — prefer the facade.) The examples below use it.

### track
Custom event with optional properties.
```ts
analytics.track('checkout_started', {
  cart_value: 49.0,
  item_count: 3,
  currency: 'USD',
});
```

#### Type-safe events (optional)
Define your event catalogue once to get autocomplete on names **and** compile-time
checks on each event's properties. `createAnalytics` returns the same runtime
facade — it only adds types.
```ts
import { createAnalytics } from '@zentra-sh/react-native';

type Events = {
  checkout_started: { cart_value: number; item_count: number };
  purchase_completed: { revenue: number; currency: string };
  app_rated: void;                       // no properties
};

export const analytics = createAnalytics<Events>();

analytics.track('checkout_started', { cart_value: 49, item_count: 3 }); // ✓
analytics.track('checkout_started', { cart_value: 49 });   // ✗ missing item_count
analytics.track('chekout_strated', {});                    // ✗ unknown event
analytics.track('app_rated');                              // ✓ no props
```
The hook is generic too: `const analytics = useAnalytics<Events>()`.

### screen
Manual screen view (auto-capture is preferred). Also emits `time_on_screen` for the
previous screen and a `screen_load` timing.
```ts
analytics.screen('Catalog', { category: 'shoes' });
```

### identify
Attach your user id + traits (call after login). Flushes immediately.
```ts
analytics.identify('user_42', { plan: 'pro', signup_date: '2026-01-12' });
```

### alias
Link pre-login (anonymous) activity to the now-identified user.
```ts
analytics.alias(previousAnonymousId);
```

### setUserProperties
Merge traits without changing identity.
```ts
analytics.setUserProperties({ plan: 'enterprise' });
```

### reset
Call on logout — flushes, then clears identity + queue and starts a fresh anonymous id.
```ts
analytics.reset();
```

### captureException
Manual error report. Auto-attaches the current screen + the recent breadcrumb
trail (navigation, taps, network) so you see what led up to it.
```ts
try {
  await risky();
} catch (err) {
  analytics.captureException(err as Error, { where: 'checkout' });
}
```
Optional third arg for severity, grouping, and handled/unhandled:
```ts
analytics.captureException(err as Error,
  { order_id: '123' },                       // extra context (PII-masked)
  { level: 'fatal', fingerprint: 'checkout-timeout', handled: false }
);
```

### addBreadcrumb
Append to the rolling 50-item breadcrumb buffer (attached to errors).
```ts
analytics.addBreadcrumb({
  message: 'Applied coupon',
  category: 'custom',   // navigation | tap | network | custom | system | error
  level: 'info',        // debug | info | warning | error
  data: { code: 'SAVE10' },
});
```

### Consent
```ts
const a = analytics;
a.setConsent(true);             // grant (scope defaults to 'all')
a.setConsent(false, 'replay');  // revoke a single scope: 'analytics' | 'replay' | 'all'
a.optOut();                     // shortcut → setConsent(false, 'all')
a.optIn();                      // shortcut → setConsent(true, 'all')
```

### flush
Force-send the queue now (returns a Promise).
```ts
await analytics.flush();
```

### shutdown
Stop timers, final flush, dispose (e.g. on teardown).
```ts
await analytics.shutdown();
```

### Identity getters
```ts
const uid = analytics.getUserId();        // string | null
const anon = analytics.getAnonymousId();  // string
```

---

## 6. Revenue tracking

Revenue is tracked from your app's own purchase events — no third-party billing
integration. The **Revenue** metric sums `purchase_completed` + `subscription_renewed`
(both must carry a numeric `revenue`).

```ts
import { analytics } from '@zentra-sh/react-native';

// One-time purchase or first subscription charge
analytics.track('purchase_completed', {
  product_id: 'pro_monthly',
  revenue: 9.99,
  currency: 'USD',
  store: 'app_store',         // app_store | play_store | web
  plan_type: 'subscription',  // subscription | lifetime
  period: 'monthly',          // monthly | annual | null
  is_trial_conversion: false,
});

// Every recurring renewal (keeps MRR alive)
analytics.track('subscription_renewed', {
  product_id: 'pro_monthly', revenue: 9.99, currency: 'USD',
  store: 'app_store', period: 'monthly', renewal_number: 3,
});
```

Full revenue vocabulary (only `purchase_completed` + `subscription_renewed` carry money):
`purchase_started`, `purchase_completed`, `purchase_failed`, `purchase_restored`,
`trial_started`, `subscription_renewed`, `subscription_cancelled`, `subscription_expired`.

---

## 7. The event contract (what goes on the wire)

Every event shares this envelope; batches POST to `<baseUrl>/ingest/batch`.

```jsonc
{
  "events": [
    {
      "id": "01J...",                 // ULID, dedup key
      "type": "screen",               // session|screen|custom|tap|gesture|error|crash|anr|performance|network|system
      "event": "screen_view",         // the specific name
      "timestamp": "2026-06-21T10:00:00.000Z",
      "session_id": "uuid",
      "anonymous_id": "uuid",
      "user_id": "user_42",          // or null
      "properties": { /* per-event */ },
      "context": { /* see §8 — attached to EVERY event */ }
    }
  ],
  "sent_at": "2026-06-21T10:00:01.000Z"
}
```

Headers: `Authorization: Bearer <apiKey>`, `X-SDK-Name`, `X-SDK-Version`, `X-SDK-Platform`.

---

## 8. The context block (attached to every event)

```jsonc
{
  "app":     { "name", "version", "build", "release_id", "namespace" },
  "device":  { "model", "model_name", "brand", "manufacturer", "type",
               "os": { "name", "version" },
               "screen": { "width", "height", "density" },
               "locale", "timezone", "carrier", "is_emulator" },
  "network": { "type", "cellular_generation" },
  "sdk":     { "name", "version", "platform" },
  "install": { "install_id", "first_seen_at", "source", "referrer",
               "utm": { "source", "medium", "campaign", "term", "content" } }
}
```
Real today (JS): app, OS, screen, locale, timezone, Android model/brand/manufacturer,
network (with NetInfo). Filled by the future native module: `carrier`, `is_emulator`,
iOS marketing model, install `referrer`.

---

## 9. Privacy: PII masking & consent

**PII masking** runs on-device for ordinary events. Identification traits bypass masking. Only pass fields intended for collection. Property values whose keys match are
replaced with `[redacted]`. Defaults cover: email, phone, password, `*_token`, ssn,
credit card, cvv, auth, api_key. Add your own:
```ts
await Analytics.init({
  apiKey: '<YOUR_API_KEY>',
  piiMaskingRules: ['zipcode', /^ssn$/i], // string = case-insensitive substring; or RegExp
});
```

**Consent gate** — require opt-in before any collection:
```ts
await Analytics.init({ apiKey: '...', consentRequired: true });
// later, after the user agrees:
analytics.setConsent(true);
```
Consent persists across launches. Control events (identify, opt-in/out, reset) are always allowed.

---

## 10. Transport & reliability

These are handled for you (and tunable server-side via remote config — §11), not init options:

- **Batching:** sends about every 30s, or early when the queue fills (~100 events).
- **Offline:** the queue persists to AsyncStorage and survives process death (bounded; FIFO drop on overflow).
- **Retries:** exponential backoff `1s → 2s → 5s → 15s → 60s`; respects `429 Retry-After`; splits batches on `413`.
- **Idempotency:** each event has a ULID `id`; the backend dedupes resends.
- **Time skew:** every batch carries `sent_at` so the server can correct clock drift.
- `401/403` suspends sending until the key/remote-config clears.

---

## 11. Remote config

The SDK fetches `<baseUrl>/config` on init and every hour. The server can change
behaviour without an app release: `sampling_rate`, `session_timeout_minutes`,
`killswitch`, `max_breadcrumbs`, `flush_interval_ms`, `max_batch_size`, `max_queue_size`,
and replay/performance toggles. No code needed on your side.

---

## 12. What's NOT in v1

These need the native module (a later phase) and are **not** captured yet:
- Complete native crash coverage, ANR, app hang, OOM
- True cold/warm start, FPS / slow & frozen frames
- `carrier`, `is_emulator`, iOS marketing model name
- Play Install Referrer / iOS install attribution
- In-app purchase auto-capture (you fire revenue events manually for now)
- Session replay

---

## 13. Troubleshooting

- **No events on the dashboard?** Check the API key is valid and the device has network.
  Enable `debug: true` to see logs. (Hitting a local server? Set the `@internal` `baseUrl`
  — e.g. `http://10.0.2.2:3001/api/v1` on an Android emulator.)
- **`getInstance()` throws "SDK not initialised".** Use the `analytics` facade (or
  `useAnalytics()`) instead — it buffers pre-init calls. The raw `getInstance()` needs
  `Analytics.init(...)` / `<AnalyticsProvider>` to have run first.
- **Network type shows `unknown`.** Install `@react-native-community/netinfo`.
- **Device model shows generic on iOS.** Expected in v1 — iOS marketing model needs the native module.
- **Nothing sends.** If `consentRequired: true`, call `setConsent(true)` first.
```
