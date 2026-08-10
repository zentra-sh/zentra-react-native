# Security Policy

## Reporting a vulnerability

Email **security@zentra.sh** with details and steps to reproduce. Please do not
open a public issue for a security problem.

We will acknowledge receipt, keep you updated while we investigate, and credit
you in the release notes if you would like to be named.

## Supported versions

| Version | Supported |
|---|---|
| 1.x | ✅ |
| < 1.0 | ❌ prerelease, upgrade to 1.x |

## What this SDK collects

Stated here so it can be checked against the source in this repository rather
than taken on trust.

- A **random per-install identifier**. Not the IDFA, not a hardware ID, and not
  anything that follows a person between apps.
- Screen views, sessions, and the events the host app chooses to send.
- Unhandled JavaScript errors, with a breadcrumb trail.
- Device context: OS version, device model, app version, locale.
- Tap coordinates for heatmaps — **bucketed into grid cells**, never screenshots,
  video, or the view hierarchy.

It does **not** collect names, email addresses, or precise location by default.

### On-device PII redaction

Property values whose keys look like personal data (email, phone, password,
token, card number, and similar) are redacted **before the event leaves the
device** — not server-side, where they would already have been transmitted. See
`src/core/PiiMasker.ts` and its tests.

This is a safety net for accidents, not a licence to send personal data and rely
on us to catch it.

## Apple privacy manifest

`ios/PrivacyInfo.xcprivacy` declares every collected data type and the
`CA92.1` UserDefaults access reason, so apps embedding this SDK can complete
their App Store privacy report. `NSPrivacyTracking` is `false`.

## API keys

Ingest keys are **write-only** — they can submit events and read remote config,
nothing else. They cannot read your analytics data or reach your account. They
are therefore safe to ship inside an app binary, which is unavoidable for any
client SDK.

If a key is exposed in a way you are unhappy with, rotate it from your project
settings; the old key stops working immediately.
