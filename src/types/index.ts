/**
 * SDK v1 type contract. Mirrors SDK_CONTRACT.md §2 and §3.
 *
 * Every event the SDK sends shares the AnalyticsEvent envelope. Per-type
 * shapes are unioned below.
 */

// ─── Envelope ─────────────────────────────────────────────────────────────

export type EventType =
  | 'session'
  | 'screen'
  | 'custom'
  | 'tap'
  | 'gesture'
  | 'error'
  | 'crash'
  | 'anr'
  | 'app_hang'
  | 'oom'
  | 'performance'
  | 'network'
  | 'system'
  | 'replay_frame';

export interface AnalyticsEvent {
  id: string; // ULID — dedup key
  type: EventType;
  event: string; // 'session_start' | 'screen_view' | 'purchase_completed' | ...
  timestamp: string; // ISO 8601 UTC, SDK wall clock
  session_id: string;
  anonymous_id: string;
  user_id: string | null;
  properties?: Record<string, unknown>;
  context?: AnalyticsContext; // attached to EVERY event so each row is fully attributed
  _meta?: EventMeta; // SDK diagnostics, not stored on event
}

export interface EventMeta {
  retry_count?: number;
  queued_at?: string;
  sdk_buffer_size?: number;
}

// ─── Context (full block, sent on session_start) ──────────────────────────

export interface AnalyticsContext {
  app: AppContext;
  device: DeviceContext;
  network: NetworkContext;
  sdk: SdkContext;
  install: InstallContext;
}

export interface AppContext {
  name: string;
  version: string;
  build: string;
  release_id: string | null;
  namespace: string;
}

export interface DeviceContext {
  model: string;
  model_name: string;
  brand: string;
  manufacturer: string;
  type: 'phone' | 'tablet' | 'desktop' | 'tv' | 'unknown';
  os: { name: string; version: string };
  screen: { width: number; height: number; density: number };
  locale: string;
  timezone: string;
  carrier: string | null;
  is_emulator: boolean | null;
}

export interface NetworkContext {
  type: 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown';
  cellular_generation: '5g' | '4g' | '3g' | '2g' | null;
}

export interface SdkContext {
  name: string;
  version: string;
  platform:
    | 'react-native'
    | 'react-native-expo'
    | 'flutter'
    | 'ios-native'
    | 'android-native';
}

export interface InstallContext {
  install_id: string;
  first_seen_at: string;
  source: 'appstore' | 'playstore' | 'sideload' | 'direct' | 'unknown';
  referrer: string | null;
  utm: {
    source: string | null;
    medium: string | null;
    campaign: string | null;
    term: string | null;
    content: string | null;
  };
}

// ─── Per-type property shapes (§3 of SDK_CONTRACT.md) ─────────────────────

export type SessionEventName =
  | 'session_start'
  | 'heartbeat'
  | 'app_foreground'
  | 'app_background'
  | 'session_end';

export interface SessionEventProperties {
  is_new_user?: boolean;
  is_resumed?: boolean;
  uptime_ms?: number;
  duration_ms?: number;
  screen_count?: number;
  event_count?: number;
}

export interface ScreenEventProperties {
  name: string;
  previous_screen: string | null;
  params?: Record<string, unknown>;
  route_path?: string;
  load_time_ms?: number;
}

export type TapEventName = 'tap' | 'long_press' | 'swipe' | 'pinch';

export interface TapEventProperties {
  screen_name: string;
  element_id?: string;
  element_class?: string;
  element_text_masked?: string | null;
  coords_normalized?: [number, number];
  coords_absolute?: [number, number];
  duration_ms?: number;
  direction?: 'up' | 'down' | 'left' | 'right';
  distance_px?: number;
  velocity?: number;
  scale_factor?: number;
  /** Device orientation at tap time — drives the heatmap's portrait/landscape split. */
  orientation?: 'portrait' | 'landscape';
}

export interface ErrorEventProperties {
  message: string;
  type: string;
  stack?: string;
  is_fatal: boolean;
  is_handled: boolean;
  source: 'js' | 'native' | 'dart';
  file?: string;
  line?: number;
  column?: number;
  framework_stack?: string;
  breadcrumbs?: Breadcrumb[];
}

export interface Breadcrumb {
  id: string; // ULID
  timestamp: string;
  category: 'navigation' | 'tap' | 'network' | 'custom' | 'system' | 'error';
  message: string;
  level: 'debug' | 'info' | 'warning' | 'error';
  data?: Record<string, unknown>;
}

export interface SystemEventProperties {
  // identify
  previous_anonymous_id?: string;
  user_id?: string;
  traits?: Record<string, unknown>;
  // alias
  previous_id?: string;
  new_id?: string;
  // set_user_properties
  properties?: Record<string, unknown>;
  // consent
  scope?: 'analytics' | 'replay' | 'all';
  // app_install / app_update
  install_id?: string;
  source?: string;
  referrer?: string | null;
  utm?: InstallContext['utm'];
  previous_version?: string;
  new_version?: string;
}

export interface PerformanceEventProperties {
  // cold_start / warm_start
  duration_ms?: number;
  first_screen?: string;
  phases?: {
    native_init_ms: number;
    js_init_ms: number;
    first_paint_ms: number;
  };
  // fps_sample
  screen_name?: string;
  avg_fps?: number;
  p95_frame_time_ms?: number;
  slow_frame_count?: number;
  frozen_frame_count?: number;
  sample_duration_ms?: number;
}

export interface NetworkEventProperties {
  url: string;
  method: string;
  status: number;
  duration_ms: number;
  request_size_bytes: number;
  response_size_bytes: number;
  error_message: string | null;
  is_failed: boolean;
}

// ─── Public SDK config (init options) ─────────────────────────────────────

export interface AnalyticsConfig {
  /** Your project API key (from the dashboard). Required. */
  apiKey: string;

  /** Verbose SDK logging — pair with `__DEV__`. Default false. */
  debug?: boolean;

  /**
   * With `debug`, also dump full request headers and the complete JSON payload
   * for every batch. Off by default: the payload repeats the same ~1KB context
   * block per event, so a normal batch is thousands of lines. `debug` alone
   * gives a one-line-per-event summary, which is what you want almost always.
   */
  debugVerbose?: boolean;

  // App metadata — improves attribution + version/release breakdowns.
  appName?: string;
  appVersion?: string;
  appBuild?: string;
  appNamespace?: string;
  releaseId?: string;

  /** Auto-capture screens, taps, app lifecycle, deep links, orientation. Default true. */
  enableAutoCapture?: boolean;
  /** Capture uncaught JS errors + unhandled rejections. Default true. */
  enableErrorTracking?: boolean;
  /** Auto-capture fetch/XHR as `http_request`. URLs can be sensitive — default false. */
  enableNetworkMonitoring?: boolean;

  /** Require `setConsent(true)` before anything is collected. Default false. */
  consentRequired?: boolean;
  /** Extra PII key patterns to redact, beyond the built-in defaults. */
  piiMaskingRules?: (RegExp | string)[];

  /** Called on SDK / captured errors. */
  onError?: (err: Error) => void;
  /** Called after `identify()`. */
  onIdentify?: (userId: string) => void;

  /**
   * @internal Override the ingest base URL (local dev / self-host only). Normal
   * apps never set this — the SDK ships pointing at the hosted backend. Tuning
   * like batch size, flush interval, session timeout and sampling is managed
   * server-side via remote `/config`, not here.
   */
  baseUrl?: string;
}

/**
 * Remote /v1/config shape — the server can override SDK behaviour without
 * a release. Polled every hour.
 */
export interface RemoteConfig {
  sampling_rate: number; // 0..1, drop events probabilistically before queue
  session_timeout_minutes: number;
  killswitch: boolean;
  replay_enabled: boolean;
  replay_sampling_rate: number;
  performance_enabled: boolean;
  max_breadcrumbs: number;
  flush_interval_ms: number;
  max_batch_size: number;
  max_queue_size: number;
}

export type ConsentScope = 'analytics' | 'replay' | 'all';

export interface ConsentState {
  analytics: boolean;
  replay: boolean;
}
