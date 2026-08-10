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
    return {
      name: this.options.appName ?? 'Unknown',
      version: this.options.appVersion ?? '0.0.0',
      build: this.options.appBuild ?? '0',
      release_id: this.options.releaseId ?? null,
      namespace: this.options.appNamespace ?? 'unknown',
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
      is_emulator: false, // populated by native module when available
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

// ─── Platform detection helpers ───────────────────────────────────────────

function detectPlatform(): SdkContext['platform'] {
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
