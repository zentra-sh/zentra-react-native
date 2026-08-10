/**
 * SDK defaults. Most are overridable via init() or remote /v1/config.
 */

export const PACKAGE_NAME = '@zentra-sh/react-native';
export const PACKAGE_VERSION = '1.0.0';

export const DEFAULTS = {
  // Hosted ingest endpoint the SDK ships pointing at. Developers never set this;
  // local dev / self-host overrides it via the @internal `baseUrl` config option
  // (the example app does exactly that).
  baseUrl: 'https://ingest.zentra.sh/api/v1',
  environment: 'production' as 'production' | 'development',
  debug: false,

  // Feature toggles
  enableAutoCapture: true,
  enableErrorTracking: true,
  enablePerformanceMonitoring: true,
  enableSessionReplay: false, // opt-in v1
  enableNetworkMonitoring: true,

  // Tuning
  // Flush every 10s (was 30s): the batch covering app close should reach the
  // server before the OS suspends us, so session duration isn't truncated to
  // the last 30s-old batch. Empty flushes are a no-op (no network).
  flushIntervalMs: 10_000, // 10s
  maxBatchSize: 100,
  maxQueueSize: 1000,
  maxBatchBytes: 1024 * 1024, // 1 MB
  sessionTimeoutMinutes: 5,
  // Heartbeat every 15s (was 30s): keeps last_activity within ~15s of real time
  // even with no interaction, so a hard-killed session (no goodbye flush) is
  // truncated by the server's session-closer to ~15s of the real close, not 30s+.
  heartbeatIntervalMs: 15_000, // 15s
  configPollIntervalMs: 60 * 60 * 1000, // 1h
  maxBreadcrumbs: 50,

  // Privacy
  consentRequired: false,
  maskAllText: true,
} as const;

/**
 * Default PII property-key patterns. Any key matching one of these gets
 * its value replaced with `[redacted]` before send. Extendable via init().
 */
export const DEFAULT_PII_KEYS: RegExp[] = [
  /email/i,
  /phone/i,
  /password/i,
  /ssn/i,
  /credit_?card/i,
  /cc_?number/i,
  /cvv/i,
  /_token$/i,
  /_secret$/i,
  /auth/i,
  /api_?key/i,
];

export const REDACTED = '[redacted]';

/**
 * Storage keys — every key namespaced so we don't collide with app code.
 */
export const STORAGE_KEYS = {
  anonymousId: '@analytics:anonymous_id',
  userId: '@analytics:user_id',
  installId: '@analytics:install_id',
  firstSeenAt: '@analytics:first_seen_at',
  sessionId: '@analytics:session_id',
  lastHeartbeatAt: '@analytics:last_heartbeat_at',
  appVersion: '@analytics:app_version',
  userProperties: '@analytics:user_properties',
  consentState: '@analytics:consent_state',
  queue: '@analytics:queue',
  replayQueue: '@analytics:replay_queue',
  remoteConfig: '@analytics:remote_config',
  remoteConfigFetchedAt: '@analytics:remote_config_fetched_at',
} as const;

/**
 * Retry backoff schedule (ms). Index = retry count.
 */
export const RETRY_BACKOFF_MS = [1_000, 2_000, 5_000, 15_000, 60_000];
export const MAX_RETRIES = RETRY_BACKOFF_MS.length;
