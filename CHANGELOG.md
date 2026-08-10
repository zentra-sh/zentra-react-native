# Changelog

All notable changes to `@zentra-sh/react-native` are documented here.

This project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
and [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.0.0-beta.0] — unreleased

First public prerelease. Published under the `beta` tag while the hosted ingest
endpoint is being brought online — `npm install @zentra-sh/react-native` will
not resolve to this build until `1.0.0` ships.

### Added

- **Identity** — persisted `anonymous_id` and `install_id`, plus `identify()`,
  `alias()`, `setUserProperties()` and `reset()`.
- **Sessions** — `session_start` on cold start (or resume within 5 minutes),
  a 30s foreground heartbeat, and best-effort foreground/background events.
- **Events** — `track(name, props)` and `screen(name, props)`.
- **Auto-capture** — app lifecycle, screen views (React Navigation and Expo
  Router), taps for heatmaps, time-on-screen, deep links, orientation changes,
  and connection type when NetInfo is installed. Opt-in network capture via
  `enableNetworkMonitoring`.
- **Errors** — global JS handler, unhandled rejection handler, and
  `captureException()`, each carrying a rolling 50-entry breadcrumb buffer.
- **Transport** — persisted FIFO queue (1000 cap), batched sends, exponential
  backoff (1/2/5/15/60s), ULID de-duplication, 413 splitting, and `Retry-After`
  support on 429.
- **Remote config** — fetched on init and hourly. Killswitch, sampling rate and
  batch tuning are all changeable without an SDK release.
- **Privacy** — on-device masking of property keys that look like personal data
  (email, phone, token, card, and similar), extendable via `piiMaskingRules`.
  `setConsent(false)` drops everything.
- **Typed events** — `createAnalytics<Events>()` for compile-time checking of
  event names and property shapes.
- **Apple privacy manifest** (`PrivacyInfo.xcprivacy`) declaring collected data
  types and the `CA92.1` UserDefaults access reason, so host apps can complete
  their App Store privacy report.

### Notes

- Ships compiled JavaScript and type declarations only; the source lives in the
  public repository rather than the npm tarball.
- Native crash capture, ANR/app-hang detection, session replay and install
  referrer attribution are not in this release.

[Unreleased]: https://github.com/zentra-sh/zentra-react-native/compare/v1.0.0-beta.0...HEAD
[1.0.0-beta.0]: https://github.com/zentra-sh/zentra-react-native/releases/tag/v1.0.0-beta.0
