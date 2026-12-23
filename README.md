# @zentra-sh/react-native

Analytics for React Native apps — screens, sessions, custom events, crashes, and
revenue in one dashboard. Works with Expo.

**[zentra.sh](https://zentra.sh)** · [React Native analytics](https://zentra.sh/react-native-analytics) · [Docs](https://zentra.sh/docs) · [Quickstart](https://zentra.sh/docs/quickstart)

See the [SDK reference](SDK_REFERENCE.md) for the complete API.

---

## Install

```sh
npm install @zentra-sh/react-native @react-native-async-storage/async-storage @react-native-community/netinfo
```

Expo — use `expo install` so the versions match your SDK release:

```sh
npx expo install @zentra-sh/react-native @react-native-async-storage/async-storage @react-native-community/netinfo
```

### About the two peer dependencies

Both are technically optional — the SDK never crashes without them — but they
are not equally optional.

**`@react-native-async-storage/async-storage` — install this one.**

It is what makes identity persist. Without it the SDK falls back to in-memory
storage, which means **a brand-new `anonymous_id` on every app launch**. The
consequences are not subtle:

- Every returning user is counted as a new user
- Retention is unmeasurable (nobody ever comes back)
- Queued events are lost if the app closes before a flush

The SDK will still run and still send events, but the numbers will be wrong in
a way that is easy to miss. Treat it as required unless you have a reason not
to.

**`@react-native-community/netinfo` — genuinely optional.**

It fills `context.network` on every event:

| Field | Without NetInfo | With NetInfo |
|---|---|---|
| `network.type` | `"unknown"` | `wifi` · `cellular` · `none` |
| `network.cellular_generation` | `null` | `2g` · `3g` · `4g` · `5g` |

It also lets the SDK emit `connectivity_changed` when the connection flips.
Useful for questions like "do users on cellular drop out of checkout more
often?" — and harmless to skip if you don't care.

> If you see `Storage unavailable — falling back to in-memory` in the logs, the
> package is installed but its native module isn't linked. On Expo, reinstall
> with `npx expo install` to get the matching version; on a development build,
> rebuild after adding it.

---

## Usage

```tsx
import { AnalyticsProvider } from '@zentra-sh/react-native';

export default function App() {
  return (
    <AnalyticsProvider apiKey="zen_xxxxx" config={{ debug: __DEV__ }}>
      <YourApp />
    </AnalyticsProvider>
  );
}
```

That's the whole setup. `apiKey` is the only required field — on Expo the app
name, version, build number and bundle id are read from your `app.json`
automatically (installed builds report the real native values). Pass them
explicitly only if you want to override what's detected, or if you're on bare
React Native where there's nothing to read yet:

```ts
config={{ appName: 'Acme', appVersion: '2.4.1', appBuild: '218', appNamespace: 'com.acme.app' }}
```

The provider also auto-captures taps app-wide (for heatmaps). No URL to
configure; the SDK ships pointing at the hosted backend.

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
- **Sessions** — `session_start` on cold start (or resume within 5min), `heartbeat` every 15s while foreground, best-effort `app_foreground` / `app_background`
- **Events** — `track(name, props)` for custom, `screen(name, props)` for manual screens, auto-capture via `useAnalyticsNavigation` and the provider's built-in tap handler
- **Auto-capture** — app lifecycle (`app_open` / foreground / background), screen views with a navigation hook, taps & gestures, **time-on-screen**, **deep links** (`deep_link_opened`), **orientation changes**, and connection type (with NetInfo). Opt-in **auto network-request capture** (`fetch`/XHR → `http_request`) via `enableNetworkMonitoring`.
- **Errors** — global JS handler + `unhandledrejection` + `captureException()`, with a rolling 50-event breadcrumb buffer attached
- **Transport** — persisted FIFO queue (1000 cap, FIFO drop on overflow), batched HTTP every 30s or 100 events, exponential backoff retry (1/2/5/15/60s), ULID dedup, 413-split, 429 `Retry-After` respect
- **Remote config** — fetched on init + every hour. Killswitch, sampling rate, batch tuning, max breadcrumbs all overridable without an SDK release
- **Privacy** — PII auto-masking on property keys matching `/email/i`, `/phone/i`, `/_token$/i`, etc. Identification traits bypass masking. Only send approved fields. Custom rules via `piiMaskingRules`. `setConsent(false)` drops all events
- **Time correction** — every batch carries `sent_at` so the server can adjust for clock skew

## What's NOT in v1 yet

- Full native signal crash coverage, ANR, app hang, OOM
- Cold start and FPS sampling
- Session replay (`replay_frame`)
- Install referrer + UTM attribution from native side

Native builds can report supported uncaught exceptions on the next launch. Expo Go supports JavaScript errors only.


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

`apiKey` is the only required field. The surface is intentionally small —
batching, session timeout and sampling are managed server-side via remote
config, not in your app. See `AnalyticsConfig` in `src/types/index.ts` for the
full type.

```ts
<AnalyticsProvider
  apiKey="zen_xxx"              // required — the only one
  config={{
    debug: __DEV__,
  }}
>
```

### App identity — detected, not typed

| Option | Default |
|---|---|
| `appName` | detected |
| `appVersion` | detected |
| `appBuild` | detected |
| `appNamespace` | detected |
| `releaseId` | `null` |

You do not normally pass these. The SDK resolves them from the app itself, most
authoritative first:

1. **What you pass here** — if you set it, you meant it, and nothing overrides it
2. **The installed native package** — Android `PackageManager` (`versionName`,
   `versionCode`, `packageName`) and iOS `Info.plist`
   (`CFBundleShortVersionString`, `CFBundleVersion`, `bundleIdentifier`). This
   is what actually shipped, and it is the only correct source for React Native
   CLI projects, where the version lives in `build.gradle` and Xcode rather than
   `app.json`
3. **`app.json` via `expo-constants`** — managed Expo, where it is the source of
   truth

Pass them explicitly when you want to override what's detected, or to tag events
with something app.json doesn't know — a `releaseId` from your CI, say:

```ts
config={{ appVersion: '2.4.1', releaseId: process.env.COMMIT_SHA }}
```

> In **Expo Go** there is no native module, so `name` and `version` come from
> `app.json`. `build` and `namespace` stay at their defaults unless your
> `app.json` declares `android.versionCode` / `ios.buildNumber` and
> `android.package` / `ios.bundleIdentifier` — a fresh `create-expo-app` does
> not. They fill in automatically once you make a real build.

### Behaviour

| Option | Default | What it does |
|---|---|---|
| `debug` | `false` | SDK logging. Pair with `__DEV__`. One line per batch plus a per-event summary. |
| `debugVerbose` | `false` | With `debug`, also dump full request headers and the complete JSON payload. Off by default because the ~1 kB context block repeats per event, so a normal batch is thousands of lines. The API key is redacted either way. |
| `enableAutoCapture` | `true` | Screens, taps, lifecycle, deep links, orientation. |
| `enableErrorTracking` | `true` | Uncaught JS errors + unhandled rejections. |
| `enableNetworkMonitoring` | `false` | Opt-in: `fetch`/XHR → `http_request` events. |
| `consentRequired` | `false` | `true` drops everything until `setConsent(true)`. |
| `piiMaskingRules` | — | Extra regexes beyond the built-in PII key patterns. |

> `baseUrl` exists but is `@internal` — for local dev / self-host only (e.g.
> `http://10.0.2.2:3001/api/v1` against an emulator). Production apps never set it.

---

## Demo app

`example/src/App.tsx` contains the demo app entry point.

```sh
yarn install
yarn example start
yarn example android   # or: yarn example ios
```

Replace `zen_replace_me` with a real key from your backend before running.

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
