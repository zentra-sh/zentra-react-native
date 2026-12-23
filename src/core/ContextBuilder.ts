/**
 * ContextBuilder — assembles the AnalyticsContext block sent on session_start.
 *
 * Uses only React Native built-ins (Platform, Dimensions, PixelRatio,
 * NativeModules) so the SDK works without bringing react-native-device-info
 * as a peer dep. The native Turbo module can later enrich this with
 * carrier, is_emulator, install_referrer, etc.
 */

import { Platform, Dimensions, PixelRatio } from 'react-native';
import { PACKAGE_NAME, PACKAGE_VERSION } from '../utils/constants';
import { getLocale, getTimezone } from '../utils/time';
import type {
  AnalyticsContext,
  AppContext,
  DeviceContext,
  InstallContext,
  NetworkContext,
  SdkContext,
} from '../types';
import type { IdStore } from './IdStore';

export interface ContextOptions {
  appName?: string;
  appVersion?: string;
  appBuild?: string;
  appNamespace?: string;
  releaseId?: string | null;
  // Future: nativeModule for richer device info
}

export class ContextBuilder {
  constructor(
    private readonly idStore: IdStore,
    private readonly options: ContextOptions
  ) {}

  build(): AnalyticsContext {
    return {
      app: this.buildApp(),
      device: this.buildDevice(),
      network: this.buildNetwork(),
      sdk: this.buildSdk(),
      install: this.buildInstall(),
    };
  }

  // ─────────────────────────────────────────────────────────────────────────

  private buildApp(): AppContext {
    // Explicit config always wins; auto-detection only fills the gaps. A
    // developer who passes appVersion means it, and we must never quietly
    // override them with something we inferred.
    const auto = detectAppInfo();
    return {
      name: this.options.appName ?? auto.name ?? 'Unknown',
      version: this.options.appVersion ?? auto.version ?? '0.0.0',
      build: this.options.appBuild ?? auto.build ?? '0',
      release_id: this.options.releaseId ?? null,
      namespace: this.options.appNamespace ?? auto.namespace ?? 'unknown',
    };
  }

  private buildDevice(): DeviceContext {
    const win = Dimensions.get('window');
    const density = PixelRatio.get();

    const osName =
      Platform.OS === 'ios'
        ? 'iOS'
        : Platform.OS === 'android'
          ? 'Android'
          : Platform.OS;
    const osVersion = String(Platform.Version);

    return {
      model: detectModel(),
      model_name: detectModelName(),
      brand: detectBrand(),
      manufacturer: detectManufacturer(),
      type: detectDeviceType(Math.min(win.width, win.height)),
      os: { name: osName, version: osVersion },
      screen: { width: win.width, height: win.height, density },
      locale: getLocale(),
      timezone: getTimezone(),
      carrier: null, // populated by native module when available
      is_emulator: detectEmulator(),
    };
  }

  private buildNetwork(): NetworkContext {
    // Without @react-native-community/netinfo we can't detect this reliably.
    // The contract allows 'unknown'; native module can populate later.
    return { type: 'unknown', cellular_generation: null };
  }

  private buildSdk(): SdkContext {
    return {
      name: PACKAGE_NAME,
      version: PACKAGE_VERSION,
      platform: detectPlatform(),
    };
  }

  private buildInstall(): InstallContext {
    return {
      install_id: this.idStore.installId,
      first_seen_at: this.idStore.firstSeenAt,
      source: detectInstallSource(),
      referrer: null, // populated by native Play Install Referrer when available
      utm: {
        source: null,
        medium: null,
        campaign: null,
        term: null,
        content: null,
      },
    };
  }
}

// ─── App metadata auto-detection ──────────────────────────────────────────

declare const require: (id: string) => any;

export interface DetectedAppInfo {
  name?: string;
  version?: string;
  build?: string;
  namespace?: string;
}

let cachedAppInfo: DetectedAppInfo | null = null;

/**
 * Read app name / version / build / bundle id from the app itself.
 *
 * Every Expo app already declares these in app.json, and every native build
 * has them in Info.plist and build.gradle — so making the developer retype
 * them in SDK config was busywork that also goes stale: bump the version in
 * app.json, forget the SDK, and every event is tagged with the old release.
 *
 * `expo-constants` is a core Expo module (present in every Expo project, and
 * absent in bare RN) so it is required lazily and never declared as a hard
 * dependency. Bare React Native falls back to explicit config until the native
 * module can report the bundle info.
 *
 * Explicit config always takes precedence — see buildApp().
 */
export function detectAppInfo(): DetectedAppInfo {
  if (cachedAppInfo) return cachedAppInfo;

  const info: DetectedAppInfo = {};
  try {
    const mod = require('expo-constants');
    const Constants = mod?.default ?? mod;
    const cfg =
      Constants?.expoConfig ?? Constants?.manifest2 ?? Constants?.manifest;

    if (cfg) {
      if (typeof cfg.name === 'string') info.name = cfg.name;
      if (typeof cfg.version === 'string') info.version = cfg.version;

      // Bundle id is per-platform in app.json.
      const ns =
        Platform.OS === 'ios'
          ? cfg.ios?.bundleIdentifier
          : cfg.android?.package;
      if (typeof ns === 'string') info.namespace = ns;

      // versionCode (Android) / buildNumber (iOS) — normalise to string.
      const build =
        Platform.OS === 'ios' ? cfg.ios?.buildNumber : cfg.android?.versionCode;
      if (build != null) info.build = String(build);
    }

    // Installed builds expose the real native values, which beat app.json
    // because they reflect what was actually shipped.
    if (typeof Constants?.nativeAppVersion === 'string') {
      info.version = Constants.nativeAppVersion;
    }
    if (Constants?.nativeBuildVersion != null) {
      info.build = String(Constants.nativeBuildVersion);
    }
  } catch {
    // Not an Expo app, or expo-constants isn't installed — expected in bare RN.
  }

  cachedAppInfo = info;
  return info;
}

/** Test seam — clears the memoised lookup. */
export function _resetAppInfoCache(): void {
  cachedAppInfo = null;
}

// ─── Platform detection helpers ───────────────────────────────────────────

export function detectPlatform(): SdkContext['platform'] {
  // Expo Constants would tell us definitively; fall back to a best guess.
  // Devs can override via SDK options later if needed.

  const g: any = globalThis as any;
  if (g.expo) return 'react-native-expo';
  return 'react-native';
}

/**
 * RN's built-in platform constants — no extra deps, no custom native module.
 *   Android: { Brand, Manufacturer, Model, Release, Version, … } (from Build.*)
 *   iOS:     { systemName, osVersion, interfaceIdiom, isTesting, … }
 * (A future native Turbo module can add the marketing model name, carrier,
 *  is_emulator, and the Play Install Referrer.)
 */
function rnConstants(): Record<string, unknown> {
  try {
    return (
      (Platform as unknown as { constants?: Record<string, unknown> })
        .constants ?? {}
    );
  } catch {
    return {};
  }
}

/**
 * Best-effort emulator/simulator detection from JS.
 *
 * This used to be hardcoded `false` "until the native module populates it",
 * which is worse than saying nothing: a session from an emulator was reported
 * as a real device, so QA and dev traffic silently counted as real users. A
 * real run on "Android SDK built for x86" reported is_emulator: false.
 *
 * React Native exposes enough to catch the common cases without a native
 * module. Returns null — not false — when we genuinely cannot tell, so the
 * server can distinguish "not an emulator" from "unknown". Same principle as
 * geo: never assert a value we haven't established.
 */
function detectEmulator(): boolean | null {
  const c = rnConstants();

  if (Platform.OS === 'android') {
    // Build fields on an emulator image are distinctive.
    const haystack = [
      c.Model,
      c.Brand,
      c.Manufacturer,
      c.Fingerprint,
      c.Product,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!haystack) return null;
    return (
      haystack.includes('sdk') ||
      haystack.includes('emulator') ||
      haystack.includes('generic') ||
      haystack.includes('goldfish') ||
      haystack.includes('ranchu')
    );
  }

  // iOS: there is no reliable JS-only signal. `Platform.constants.isTesting`
  // means "running under XCTest", NOT "on a simulator" — using it would both
  // flag a real device running tests AND miss an ordinary simulator run. The
  // real check is TARGET_OS_SIMULATOR, which needs the native module. Until
  // then, say we don't know rather than guess.
  return null;
}

function detectModel(): string {
  const c = rnConstants();
  if (Platform.OS === 'android') return String(c.Model || 'Android');
  if (Platform.OS === 'ios')
    return c.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone';
  return 'Unknown';
}

function detectModelName(): string {
  // Android's Build.MODEL is the closest to a marketing name without a lookup
  // table; iOS marketing name needs the native uname identifier → native module.
  return detectModel();
}

function detectBrand(): string {
  const c = rnConstants();
  if (Platform.OS === 'android') return String(c.Brand || 'Android');
  if (Platform.OS === 'ios') return 'Apple';
  return 'Unknown';
}

function detectManufacturer(): string {
  const c = rnConstants();
  if (Platform.OS === 'android')
    return String(c.Manufacturer || c.Brand || 'Android');
  if (Platform.OS === 'ios') return 'Apple';
  return 'Unknown';
}

function detectDeviceType(minDimension: number): DeviceContext['type'] {
  // iOS exposes the idiom directly; Android relies on the smallest-width
  // heuristic (≥600dp ≈ tablet).
  if (Platform.OS === 'ios' && rnConstants().interfaceIdiom === 'pad')
    return 'tablet';
  return minDimension >= 600 ? 'tablet' : 'phone';
}

function detectInstallSource(): InstallContext['source'] {
  // Without native module, we can't tell App Store vs sideload reliably.
  // Default to 'unknown'; later the native Play Install Referrer + iOS
  // checks fill this in.
  return 'unknown';
}
