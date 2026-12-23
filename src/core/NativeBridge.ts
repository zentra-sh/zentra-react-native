/**
 * NativeBridge — optional access to the SDK's native module (`AnalyticsNative`).
 *
 * The native module provides things JS can't read on its own (real device
 * model, carrier, is-emulator, and — in later phases — crashes, cold-start,
 * install referrer). It is OPTIONAL: if the host app hasn't built the native
 * side in, every method here resolves to null and the SDK behaves exactly as
 * the pure-JS build. This is the single seam the JS core uses to consume native
 * data, so adding native capabilities never requires touching the JS call-sites.
 */

import { NativeModules } from 'react-native';

/** Shape the native `getDeviceInfo` resolves with (all fields optional). */
export interface NativeDeviceInfo {
  model?: string;
  modelName?: string;
  brand?: string;
  manufacturer?: string;
  isEmulator?: boolean;
  carrier?: string | null;
  totalMemoryBytes?: number;
  /* App identity read from the installed package (Android PackageManager) or
   * the main bundle (iOS Info.plist). Authoritative for React Native CLI
   * projects, which set the version in build.gradle / Xcode and never in
   * app.json. Absent when the native module isn't linked. */
  appName?: string;
  appVersion?: string;
  appBuild?: string;
  appNamespace?: string;
}

/** A native crash persisted on a previous launch, read back on the next one. */
export interface NativeCrash {
  id: string;
  type: string;
  message: string;
  stack: string;
  timestamp: string;
  isFatal?: boolean;
}

interface AnalyticsNativeSpec {
  getDeviceInfo?: () => Promise<NativeDeviceInfo>;
  getPendingCrashes?: () => Promise<NativeCrash[]>;
  markCrashesSent?: (ids: string[]) => Promise<void>;
}

const native = (NativeModules as Record<string, unknown>)?.AnalyticsNative as
  | AnalyticsNativeSpec
  | undefined;

export const NativeBridge = {
  /** True when the native module is linked into the host app. */
  isAvailable(): boolean {
    return !!native;
  },

  /** Real device details, or null if the native module isn't present. */
  async getDeviceInfo(): Promise<NativeDeviceInfo | null> {
    if (!native?.getDeviceInfo) return null;
    try {
      return await native.getDeviceInfo();
    } catch {
      return null;
    }
  },

  /** Native crashes captured on a previous launch (empty/null if none/unsupported). */
  async getPendingCrashes(): Promise<NativeCrash[] | null> {
    if (!native?.getPendingCrashes) return null;
    try {
      return await native.getPendingCrashes();
    } catch {
      return null;
    }
  },

  /** Tell the native side those crash records were sent so it can delete them. */
  async markCrashesSent(ids: string[]): Promise<void> {
    if (!native?.markCrashesSent || ids.length === 0) return;
    try {
      await native.markCrashesSent(ids);
    } catch {
      /* ignore */
    }
  },
};
