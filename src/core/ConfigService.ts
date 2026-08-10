/**
 * ConfigService — fetches and caches remote /v1/config.
 *
 * On init: fetch once. Every `pollIntervalMs`: re-fetch. On boot we
 * load the previously-cached config from disk so the SDK has something
 * to apply before the first network call returns (offline-first).
 *
 * The config controls sampling, batching tuning, killswitch, and
 * replay/perf feature toggles. Callers subscribe to changes via
 * onChange().
 */

import { STORAGE_KEYS, DEFAULTS } from '../utils/constants';
import { getJson, setJson } from './Storage';
import type { Logger } from './Logger';
import type { ApiClient } from './ApiClient';
import type { IdStore } from './IdStore';
import type { RemoteConfig } from '../types';

const FALLBACK_CONFIG: RemoteConfig = {
  sampling_rate: 1.0,
  session_timeout_minutes: DEFAULTS.sessionTimeoutMinutes,
  killswitch: false,
  replay_enabled: DEFAULTS.enableSessionReplay,
  replay_sampling_rate: 0.1,
  performance_enabled: DEFAULTS.enablePerformanceMonitoring,
  max_breadcrumbs: DEFAULTS.maxBreadcrumbs,
  flush_interval_ms: DEFAULTS.flushIntervalMs,
  max_batch_size: DEFAULTS.maxBatchSize,
  max_queue_size: DEFAULTS.maxQueueSize,
};

export type ConfigChangeListener = (cfg: RemoteConfig) => void;

export class ConfigService {
  private config: RemoteConfig = FALLBACK_CONFIG;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners: ConfigChangeListener[] = [];

  constructor(
    private readonly client: ApiClient,
    private readonly idStore: IdStore,
    private readonly logger: Logger,
    private readonly pollIntervalMs: number
  ) {}

  async warmup(): Promise<RemoteConfig> {
    const cached = await getJson<RemoteConfig>(STORAGE_KEYS.remoteConfig);
    if (cached && typeof cached.sampling_rate === 'number') {
      this.config = cached;
    }
    // Fire a fetch immediately, but don't await — we return the cached config
    // so init() can keep moving. The new config applies whenever it lands.
    void this.fetchAndApply();
    return this.config;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.fetchAndApply();
    }, this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  current(): RemoteConfig {
    return this.config;
  }

  onChange(listener: ConfigChangeListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  /**
   * Should this event be sampled in? Probabilistic — caller drops if false.
   */
  shouldSample(): boolean {
    const rate = this.config.sampling_rate;
    if (rate >= 1) return true;
    if (rate <= 0) return false;
    return Math.random() < rate;
  }

  // ─── Internals ──────────────────────────────────────────────────────────

  private async fetchAndApply(): Promise<void> {
    const fresh = await this.client.fetchConfig(this.idStore.anonymousId);
    if (!fresh) return;
    if (configsEqual(fresh, this.config)) {
      this.logger.log('Remote config unchanged');
      return;
    }
    this.config = fresh;
    await setJson(STORAGE_KEYS.remoteConfig, fresh);
    this.logger.log('Remote config updated', fresh);
    this.listeners.forEach((l) => {
      try {
        l(fresh);
      } catch (err) {
        this.logger.error('Config change listener threw:', err);
      }
    });
  }
}

function configsEqual(a: RemoteConfig, b: RemoteConfig): boolean {
  return (
    a.sampling_rate === b.sampling_rate &&
    a.session_timeout_minutes === b.session_timeout_minutes &&
    a.killswitch === b.killswitch &&
    a.replay_enabled === b.replay_enabled &&
    a.replay_sampling_rate === b.replay_sampling_rate &&
    a.performance_enabled === b.performance_enabled &&
    a.max_breadcrumbs === b.max_breadcrumbs &&
    a.flush_interval_ms === b.flush_interval_ms &&
    a.max_batch_size === b.max_batch_size &&
    a.max_queue_size === b.max_queue_size
  );
}
