/**
 * Analytics — public SDK singleton.
 *
 * Owns:
 *  - IdStore (identity persistence)
 *  - SessionManager (session_id + heartbeats)
 *  - EventQueue + Batcher (transport)
 *  - ApiClient (HTTP)
 *  - ConfigService (remote /v1/config polling)
 *  - ContextBuilder (per-event context block on session_start)
 *  - PiiMasker (redacts properties on enqueue)
 *  - BreadcrumbBuffer (rolling buffer attached to errors)
 *  - ErrorReporter (global JS error hooks)
 *
 * Exposes the API surface defined in SDK_CONTRACT §5.
 */

import { ulid } from './utils/ulid';
import { DEFAULTS, PACKAGE_VERSION, STORAGE_KEYS } from './utils/constants';
import { isoNow } from './utils/time';
import { getString, setString } from './core/Storage';
import type {
  AnalyticsConfig,
  AnalyticsContext,
  AnalyticsEvent,
  Breadcrumb,
  ConsentScope,
  EventType,
} from './types';
import { Logger } from './core/Logger';
import { IdStore } from './core/IdStore';
import { EventQueue } from './core/EventQueue';
import { ApiClient } from './core/ApiClient';
import { Batcher } from './core/Batcher';
import { ConfigService } from './core/ConfigService';
import { ContextBuilder, detectPlatform } from './core/ContextBuilder';
import { SessionManager, type SessionEvent } from './core/SessionManager';
import { PiiMasker } from './core/PiiMasker';
import { BreadcrumbBuffer } from './core/BreadcrumbBuffer';
import { ErrorReporter, type CapturedError } from './core/ErrorReporter';
import { NetworkAutocapture } from './capture/NetworkAutocapture';
import { NetworkInfo } from './core/NetworkInfo';
import { NativeBridge } from './core/NativeBridge';
import { Linking, Dimensions } from 'react-native';

/**
 * Events that may set `bypassConsent: true` on their enqueue call. Any
 * event not in this set is forced through the normal consent gate even
 * if the caller passes `bypassConsent: true` — defense against accidental
 * (or malicious) misuse of the bypass flag.
 */
const BYPASS_CONSENT_WHITELIST = new Set<string>([
  'opt_in',
  'opt_out',
  'identify',
  'alias',
  'reset',
]);

export class Analytics {
  private static singleton: Analytics | null = null;

  private readonly logger: Logger;
  private readonly idStore: IdStore;
  private readonly queue: EventQueue;
  private readonly client: ApiClient;
  private readonly batcher: Batcher;
  private readonly configService: ConfigService;
  private readonly contextBuilder: ContextBuilder;
  private readonly sessionManager: SessionManager;
  private readonly piiMasker: PiiMasker;
  private readonly breadcrumbs: BreadcrumbBuffer;
  private readonly errorReporter: ErrorReporter;
  /**
   * Resolved, fully-defaulted runtime config. This is intentionally NOT derived
   * from the public {@link AnalyticsConfig} — the public surface only exposes a
   * curated subset (see types/index.ts). Tuning fields below are sourced from
   * DEFAULTS / remote config, never from the developer.
   */
  private readonly config: {
    apiKey: string;
    baseUrl: string;
    environment: 'production' | 'development';
    debug: boolean;
    debugVerbose: boolean;
    enableAutoCapture: boolean;
    enableErrorTracking: boolean;
    enablePerformanceMonitoring: boolean;
    enableSessionReplay: boolean;
    enableNetworkMonitoring: boolean;
    flushIntervalMs: number;
    maxBatchSize: number;
    maxQueueSize: number;
    sessionTimeoutMinutes: number;
    heartbeatIntervalMs: number;
    consentRequired: boolean;
    maskAllText: boolean;
    appName?: string;
    appVersion?: string;
    appBuild?: string;
    appNamespace?: string;
    releaseId?: string | null;
    onError?: (err: Error) => void;
    onIdentify?: (userId: string) => void;
  };

  private ready = false;
  private cachedContext: AnalyticsContext | null = null;

  // ─── Public init / accessor ────────────────────────────────────────────

  static async init(userConfig: AnalyticsConfig): Promise<Analytics> {
    if (Analytics.singleton) {
      if (Analytics.singleton.config.apiKey !== userConfig.apiKey) {
        // Different key is almost always a bug (forgot to reset()? two
        // copies of the SDK linked?). Loud so the dev notices, but
        // non-throwing so it can't kill the host app.
        Analytics.singleton.logger.warn(
          `init() called twice with a different apiKey — keeping the original. ` +
            `Call Analytics.getInstance().shutdown() first if you really want to re-init.`
        );
      } else {
        Analytics.singleton.logger.warn(
          'init() called twice — returning existing instance'
        );
      }
      return Analytics.singleton;
    }
    const instance = new Analytics(userConfig);
    await instance.setup();
    Analytics.singleton = instance;

    // Replay anything queued through the top-level `analytics` facade before
    // init completed (calls at module scope, before <AnalyticsProvider> mounts).
    const cbs = Analytics.readyCallbacks;
    Analytics.readyCallbacks = [];
    for (const cb of cbs) {
      try {
        cb(instance);
      } catch {
        // a replayed call must never crash init
      }
    }
    return instance;
  }

  static getInstance(): Analytics {
    if (!Analytics.singleton) {
      throw new Error(
        '[Analytics] SDK not initialised — call Analytics.init() first'
      );
    }
    return Analytics.singleton;
  }

  /**
   * The instance if init has completed, else null — never throws. The
   * top-level `analytics` facade uses this so a stray pre-init call is safe.
   */
  static maybeInstance(): Analytics | null {
    return Analytics.singleton;
  }

  /**
   * Run `cb` once the SDK is ready. Fires synchronously if it already is.
   * Backs the pre-init buffering in the `analytics` facade.
   */
  static onReady(cb: (instance: Analytics) => void): void {
    if (Analytics.singleton) {
      cb(Analytics.singleton);
      return;
    }
    Analytics.readyCallbacks.push(cb);
  }

  private static readyCallbacks: Array<(instance: Analytics) => void> = [];

  /**
   * For tests + reset() — wipes singleton without touching storage.
   */
  static _reset(): void {
    Analytics.singleton = null;
    Analytics.readyCallbacks = [];
  }

  private constructor(userConfig: AnalyticsConfig) {
    if (!userConfig?.apiKey) {
      throw new Error('[Analytics] init() requires a non-empty apiKey');
    }

    this.config = {
      apiKey: userConfig.apiKey,
      // baseUrl is @internal — defaults to the hosted endpoint; only local
      // dev / self-host overrides it.
      baseUrl: userConfig.baseUrl ?? DEFAULTS.baseUrl,
      debug: userConfig.debug ?? DEFAULTS.debug,
      debugVerbose: userConfig.debugVerbose ?? false,
      enableAutoCapture:
        userConfig.enableAutoCapture ?? DEFAULTS.enableAutoCapture,
      enableErrorTracking:
        userConfig.enableErrorTracking ?? DEFAULTS.enableErrorTracking,
      enableNetworkMonitoring:
        userConfig.enableNetworkMonitoring ?? DEFAULTS.enableNetworkMonitoring,
      consentRequired: userConfig.consentRequired ?? DEFAULTS.consentRequired,
      // ── Not developer-tunable: sourced from DEFAULTS, overridable only via
      //    remote /config at runtime. Exposing these as init options is a
      //    footgun (e.g. a batch larger than the queue), so they're hidden. ──
      environment: DEFAULTS.environment,
      enablePerformanceMonitoring: DEFAULTS.enablePerformanceMonitoring,
      enableSessionReplay: DEFAULTS.enableSessionReplay,
      flushIntervalMs: DEFAULTS.flushIntervalMs,
      maxBatchSize: DEFAULTS.maxBatchSize,
      maxQueueSize: DEFAULTS.maxQueueSize,
      sessionTimeoutMinutes: DEFAULTS.sessionTimeoutMinutes,
      heartbeatIntervalMs: DEFAULTS.heartbeatIntervalMs,
      maskAllText: DEFAULTS.maskAllText,
      appName: userConfig.appName,
      appVersion: userConfig.appVersion,
      appBuild: userConfig.appBuild,
      appNamespace: userConfig.appNamespace,
      releaseId: userConfig.releaseId ?? null,
      onError: userConfig.onError,
      onIdentify: userConfig.onIdentify,
    };

    this.logger = new Logger(this.config.debug);

    this.idStore = new IdStore();
    this.piiMasker = new PiiMasker(userConfig.piiMaskingRules ?? []);
    this.breadcrumbs = new BreadcrumbBuffer(DEFAULTS.maxBreadcrumbs);

    this.queue = new EventQueue(
      { maxQueueSize: this.config.maxQueueSize },
      this.logger
    );
    this.client = new ApiClient(
      {
        baseUrl: this.config.baseUrl,
        apiKey: this.config.apiKey,
        // Was hardcoded 'react-native', so the X-SDK-Platform header disagreed
        // with context.sdk.platform in the body (which correctly reported
        // 'react-native-expo'). Same source for both now.
        sdkPlatform: detectPlatform(),
        appBuild: this.config.appBuild,
        debugVerbose: this.config.debugVerbose,
      },
      this.logger
    );
    this.batcher = new Batcher(
      {
        flushIntervalMs: this.config.flushIntervalMs,
        maxBatchSize: this.config.maxBatchSize,
      },
      this.queue,
      this.client,
      this.idStore,
      this.logger
    );
    this.configService = new ConfigService(
      this.client,
      this.idStore,
      this.logger,
      DEFAULTS.configPollIntervalMs
    );
    this.contextBuilder = new ContextBuilder(this.idStore, {
      appName: this.config.appName,
      appVersion: this.config.appVersion,
      appBuild: this.config.appBuild,
      appNamespace: this.config.appNamespace,
      releaseId: this.config.releaseId,
    });

    this.sessionManager = new SessionManager(
      {
        sessionTimeoutMinutes: this.config.sessionTimeoutMinutes,
        heartbeatIntervalMs: this.config.heartbeatIntervalMs,
      },
      (e) => this.handleSessionEvent(e),
      this.logger
    );

    this.errorReporter = new ErrorReporter(
      (err, options) => this.captureFromReporter(err, options?.sendImmediately),
      this.logger
    );
  }

  private async setup(): Promise<void> {
    try {
      this.logger.log(`Initialising SDK v${PACKAGE_VERSION}`);

      const identity = await this.idStore.warmup(this.config.consentRequired);
      const consent = this.idStore.consentState;
      this.logger.log(
        `Identity loaded: anon=${identity.anonymousId.slice(0, 8)}… ` +
          `user=${identity.userId ? identity.userId.slice(0, 8) + '…' : 'none'} ` +
          `new_install=${identity.isNewInstall} ` +
          `consent=analytics:${consent.analytics} replay:${consent.replay}`
      );

      await this.queue.warmup();
      this.cachedContext = this.contextBuilder.build();

      // Enrich device context from the native module when present (real model,
      // carrier, is_emulator). Async — merges into cachedContext when it
      // resolves; the SDK runs unchanged if the native module isn't built in.
      void NativeBridge.getDeviceInfo()
        .then((info) => {
          if (!info || !this.cachedContext) return;
          const d = this.cachedContext.device;
          if (info.model) d.model = info.model;
          if (info.modelName) d.model_name = info.modelName;
          if (info.brand) d.brand = info.brand;
          if (info.manufacturer) d.manufacturer = info.manufacturer;
          if (typeof info.isEmulator === 'boolean')
            d.is_emulator = info.isEmulator;
          if (info.carrier !== undefined) d.carrier = info.carrier ?? null;

          // App identity from the installed package / main bundle. This beats
          // app.json, which is only correct for managed Expo — React Native
          // CLI projects set the version in build.gradle and Xcode and leave
          // app.json untouched, so app.json would be empty or stale there.
          // Explicit SDK config still wins: only overwrite what the developer
          // did NOT pass.
          const a = this.cachedContext.app;
          if (info.appName && !this.config.appName) a.name = info.appName;
          if (info.appVersion && !this.config.appVersion)
            a.version = info.appVersion;
          if (info.appBuild && !this.config.appBuild) a.build = info.appBuild;
          if (info.appNamespace && !this.config.appNamespace)
            a.namespace = info.appNamespace;

          this.logger.log(
            `Native device info merged: model=${d.model} emulator=${d.is_emulator} ` +
              `carrier=${d.carrier ?? 'none'} mem=${info.totalMemoryBytes ?? 0}`
          );
          if (info.appVersion || info.appNamespace) {
            this.logger.log(
              `Native app info merged: ${a.name} v${a.version} (${a.build}) ${a.namespace}`
            );
          }
        })
        .catch(() => {});

      // /config first so remote tuning can apply before session_start fires.
      const cfg = await this.configService.warmup();
      this.applyRemoteConfig(cfg);
      this.configService.start();
      this.configService.onChange((c) => this.applyRemoteConfig(c));

      // Wire global error capture before any user code starts running.
      if (this.config.enableErrorTracking) {
        this.errorReporter.install();
      }

      // Start the session lifecycle — emits session_start synchronously
      // through handleSessionEvent. Must happen BEFORE any event we want
      // to carry a session_id (which is every event per the contract).
      await this.sessionManager.start(identity.isNewInstall);

      this.ready = true;

      // Emit app_install AFTER session_start so it carries the new session
      // id. Backend orders by timestamp, so the session_start row precedes
      // the app_install row in queries either way.
      if (identity.isNewInstall) {
        this.enqueue({
          type: 'system',
          event: 'app_install',
          properties: {
            install_id: identity.installId,
            source: this.cachedContext.install.source,
            referrer: this.cachedContext.install.referrer,
            utm: this.cachedContext.install.utm,
          },
        });
      } else {
        // Detect app version change. On the very first launch we just store
        // the current version; thereafter every cold start checks the stored
        // value and fires `app_update` if it differs. This is what powers
        // "release-impact tracking" on the dashboard.
        await this.checkForAppUpdate();
      }

      // Automatic JS captures (app_open, network context, deep links, orientation).
      this.installAutoCaptures();

      // Native crashes captured on the PREVIOUS launch — read + report now.
      void this.flushPendingNativeCrashes();

      this.batcher.start();
      this.logger.log('SDK ready');
    } catch (err) {
      this.logger.error('Init failed:', err);
      this.config.onError?.(err as Error);
      throw err;
    }
  }

  // ─── Identity ──────────────────────────────────────────────────────────

  async identify(
    userId: string,
    traits?: Record<string, unknown>
  ): Promise<void> {
    if (!userId) {
      this.logger.warn('identify() called without userId');
      return;
    }
    this.logger.log(`identify("${userId}")`);
    const previousAnon = this.idStore.anonymousId;
    await this.idStore.setUserId(userId);
    if (traits) await this.idStore.mergeUserProperties(traits);

    // bypassConsent: identity transitions are control events. If consent
    // is off the user still needs the backend to know about the alias
    // (the data they're opting OUT of is what they DID, not who they are).
    this.enqueue({
      type: 'system',
      event: 'identify',
      properties: {
        previous_anonymous_id: previousAnon,
        user_id: userId,
        traits: traits ?? {},
      },
      bypassConsent: true,
      // The default masker redacts /email/i, /phone/i, /auth/i, /api_?key/i —
      // and it recurses, so it reached traits.email and shipped the literal
      // string '[redacted]'. The worker faithfully stored that, making every
      // visitor's email '[redacted]'. identify() traits are explicitly the
      // developer telling us who this user IS; masking them defeats the call.
      maskPii: false,
    });
    void this.flush();
    this.config.onIdentify?.(userId);
  }

  async alias(previousId: string): Promise<void> {
    if (!previousId) return;
    this.logger.log(`alias("${previousId}")`);
    this.enqueue({
      type: 'system',
      event: 'alias',
      properties: {
        previous_id: previousId,
        new_id: this.idStore.userId ?? this.idStore.anonymousId,
      },
      bypassConsent: true,
    });
  }

  async setUserProperties(properties: Record<string, unknown>): Promise<void> {
    if (!properties || Object.keys(properties).length === 0) return;
    this.logger.log(
      `setUserProperties(${Object.keys(properties).length} keys)`
    );
    await this.idStore.mergeUserProperties(properties);
    this.enqueue({
      type: 'system',
      event: 'set_user_properties',
      properties: { properties },
    });
  }

  async reset(): Promise<void> {
    this.logger.log('reset()');
    // Best-effort flush first — get the goodbye events out.
    try {
      await this.flush();
    } catch {
      // ignore
    }
    const { previousAnonymousId } = await this.idStore.reset();
    await this.queue.clear();
    this.breadcrumbs.clear();
    // bypassConsent: reset is a control event. Backend needs to know the
    // identity was wiped even if the user has analytics consent off.
    this.enqueue({
      type: 'system',
      event: 'reset',
      properties: { previous_anonymous_id: previousAnonymousId },
      bypassConsent: true,
    });
    // Start a fresh session under the new anonymous_id.
    await this.sessionManager.startNewSession(true);
  }

  getUserId(): string | null {
    return this.idStore.userId;
  }

  getAnonymousId(): string {
    return this.idStore.anonymousId;
  }

  /**
   * Internal entry point for tap / gesture autocapture. Public because
   * `<AnalyticsTouchHandler>` lives in a separate file and shouldn't reach
   * into private state. Not part of the documented public API — devs use
   * `track()`/`screen()` instead.
   * @internal
   */
  _emitTapEvent(
    event: 'tap' | 'long_press' | 'swipe' | 'pinch',
    properties: Record<string, unknown>
  ): void {
    // Default the tap's screen to whatever screen the SDK last tracked, so the
    // touch handler doesn't need a screen-name prop wired through the app.
    const screen_name =
      (properties.screen_name as string | undefined) ||
      this.lastScreenName ||
      'unknown';
    this.enqueue({
      type: event === 'swipe' || event === 'pinch' ? 'gesture' : 'tap',
      event,
      properties: { ...properties, screen_name },
    });
  }

  // ─── Events ────────────────────────────────────────────────────────────

  track(event: string, properties?: Record<string, unknown>): void {
    if (!event) {
      this.logger.warn('track() called without event name');
      return;
    }
    this.logger.log(`track("${event}")`);
    this.enqueue({ type: 'custom', event, properties });
  }

  /**
   * Manual screen tracking. Auto-capture (useAnalyticsNavigation) will be
   * the usual path, but devs can call this directly when they're not using
   * a supported router.
   *
   * Tracks `previous_screen` automatically from the last name we emitted.
   * Measures `load_time_ms` from this call until the next interaction
   * cycle settles (React Native's InteractionManager). Updates the cached
   * event in place — backend sees the final value.
   */
  screen(name: string, properties?: Record<string, unknown>): void {
    if (!name) {
      this.logger.warn('screen() called without name');
      return;
    }
    this.logger.log(`screen("${name}")`);

    const previous = this.lastScreenName;
    const startedAt = Date.now();

    // Time-on-screen: emit the dwell for the screen we're leaving.
    if (this.config.enableAutoCapture && previous && this.lastScreenAt) {
      this.emitAuto('performance', 'time_on_screen', {
        screen_name: previous,
        name: previous,
        duration_ms: startedAt - this.lastScreenAt,
      });
    }
    this.lastScreenName = name;
    this.lastScreenAt = startedAt;
    this.enqueue({
      type: 'screen',
      event: 'screen_view',
      properties: {
        previous_screen: previous,
        ...(properties ?? {}),
        // `name` LAST: it's the screen's identity, and the backend keys the
        // Screens report off it. Spread first and a caller's own `name` prop
        // (or a route param called `name` passed through by useScreenTracking)
        // would rename the screen — silently, since a screen with no usable
        // name lands in the dashboard as 'Unknown'.
        name,
      },
    });

    // Measure interactive paint and emit a follow-up timing event. Doing
    // an in-place mutation of an already-queued event is racy, so we emit
    // a separate `screen_load_time` event instead — the dashboard joins
    // by session_id + screen name.
    void this.afterInteractions().then(() => {
      const elapsed = Date.now() - startedAt;
      // Emit as a performance event (NOT type:'screen') — a second 'screen'
      // event would be stored as another screen-view row and double-count
      // screens. The dashboard joins it to the screen by session_id + name.
      this.enqueue({
        type: 'performance',
        event: 'screen_load',
        properties: { name, screen_name: name, load_time_ms: elapsed },
      });
    });
  }

  private lastScreenName: string | null = null;
  private lastScreenAt = 0;
  private lastOrientation: 'portrait' | 'landscape' | null = null;
  private networkInfo: NetworkInfo | null = null;
  private networkCapture: NetworkAutocapture | null = null;
  private deepLinkSub: { remove: () => void } | null = null;
  private orientationSub: { remove: () => void } | null = null;

  /**
   * Resolves after React Native has processed pending interactions. Falls
   * back to a microtask if InteractionManager isn't available (web / SSR).
   */
  private afterInteractions(): Promise<void> {
    try {
      const RN = require('react-native') as {
        InteractionManager?: {
          runAfterInteractions: (cb: () => void) => unknown;
        };
      };
      if (RN.InteractionManager?.runAfterInteractions) {
        return new Promise((resolve) => {
          RN.InteractionManager!.runAfterInteractions(() => resolve());
        });
      }
    } catch {
      // ignore — fall through to microtask
    }
    return Promise.resolve();
  }

  // ─── Privacy ───────────────────────────────────────────────────────────

  async setConsent(
    granted: boolean,
    scope: ConsentScope = 'all'
  ): Promise<void> {
    await this.idStore.setConsent(scope, granted);
    const c = this.idStore.consentState;
    this.logger.log(
      `setConsent(granted=${granted}, scope=${scope}) → analytics:${c.analytics} replay:${c.replay}`
    );
    // Bypass the consent gate so the opt-out event can fire AFTER consent
    // flipped to off (otherwise the action drops its own announcement and
    // the backend never learns the user opted out).
    this.enqueue({
      type: 'system',
      event: granted ? 'opt_in' : 'opt_out',
      properties: { scope },
      bypassConsent: true,
    });
    // Flush so the control event lands before any subsequent batch — the
    // backend should see the consent transition immediately, not 30s later.
    void this.flush();
  }

  async optOut(): Promise<void> {
    await this.setConsent(false, 'all');
  }

  async optIn(): Promise<void> {
    await this.setConsent(true, 'all');
  }

  // ─── Errors ────────────────────────────────────────────────────────────

  captureException(
    error: Error,
    context?: Record<string, unknown>,
    options?: {
      /** Severity hint for the dashboard. `'fatal'` also marks it fatal. */
      level?: 'warning' | 'error' | 'fatal';
      /** Override the server-side grouping key. */
      fingerprint?: string;
      /** Defaults to true (you caught it). Set false to mark it unhandled. */
      handled?: boolean;
    }
  ): void {
    this.logger.log(`captureException("${error.message}")`);
    this.errorReporter.capture(error, {
      context,
      level: options?.level,
      fingerprint: options?.fingerprint,
      handled: options?.handled,
    });
  }

  addBreadcrumb(input: {
    message: string;
    category?: Breadcrumb['category'];
    data?: Record<string, unknown>;
    level?: Breadcrumb['level'];
  }): void {
    this.breadcrumbs.add({
      category: input.category ?? 'custom',
      level: input.level ?? 'info',
      message: input.message,
      data: input.data,
    });
  }

  // ─── Transport control ────────────────────────────────────────────────

  async flush(): Promise<void> {
    await this.batcher.flush();
  }

  async shutdown(): Promise<void> {
    this.logger.log('Shutting down SDK');
    try {
      await this.flush();
    } catch {
      // ignore
    }
    this.batcher.stop();
    this.configService.stop();
    this.sessionManager.stop();
    this.teardownAutoCaptures();
    if (this.config.enableErrorTracking) {
      this.errorReporter.uninstall();
    }
    this.ready = false;
    Analytics.singleton = null;
  }

  // ─── Internals ─────────────────────────────────────────────────────────

  private handleSessionEvent(event: SessionEvent): void {
    switch (event.kind) {
      case 'session_start':
        this.enqueue({
          type: 'session',
          event: 'session_start',
          properties: {
            is_resumed: event.isResumed,
            is_new_user: event.isNewUser,
          },
          attachContext: true,
        });
        break;
      case 'heartbeat':
        this.enqueue({
          type: 'session',
          event: 'heartbeat',
          properties: { uptime_ms: event.uptimeMs },
        });
        break;
      case 'app_foreground':
        this.enqueue({ type: 'session', event: 'app_foreground' });
        break;
      case 'app_background':
        // Close out the current screen's dwell time before we suspend.
        if (
          this.config.enableAutoCapture &&
          this.lastScreenName &&
          this.lastScreenAt
        ) {
          this.emitAuto('performance', 'time_on_screen', {
            screen_name: this.lastScreenName,
            name: this.lastScreenName,
            duration_ms: Date.now() - this.lastScreenAt,
          });
          this.lastScreenAt = Date.now();
        }
        this.enqueue({ type: 'session', event: 'app_background' });
        // Best-effort flush so the goodbye lands before the OS suspends us.
        void this.flush();
        break;
    }
  }

  private captureFromReporter(
    err: CapturedError,
    sendImmediately?: boolean
  ): void {
    this.enqueue({
      type: 'error',
      // The backend uses `event` as the error_type for grouping and reads
      // errorMessage / errorStack / screen from properties. Mirror the v1
      // contract (and the mock transmitter) so errors group by real type
      // instead of all collapsing into one "Unknown error" issue.
      event: err.type || 'error',
      properties: {
        ...err,
        errorMessage: err.message,
        errorStack: err.stack,
        screen: this.lastScreenName,
        breadcrumbs: this.breadcrumbs.snapshot(),
      },
    });
    if (sendImmediately) void this.flush();
    this.config.onError?.(new Error(err.message));
  }

  /**
   * Build the envelope, run PII masking, drop on sampling, leave a
   * breadcrumb (except for heartbeats), enqueue.
   */
  private enqueue(input: {
    type: EventType;
    event: string;
    properties?: Record<string, unknown>;
    /** Override the event timestamp (e.g. replaying a crash from a prior launch). */
    timestamp?: string;
    attachContext?: boolean;
    /**
     * When true, this event ignores the consent gate. Reserved for control
     * events (opt_in / opt_out / identify / alias / reset) that document
     * an identity or consent transition — backend needs to know about
     * these even when the user has analytics consent off.
     *
     * Misuse-guarded: only whitelisted events may bypass. Trying to bypass
     * with any other event is a programming error and is silently ignored.
     */
    bypassConsent?: boolean;
    /**
     * Set false ONLY for identify(), whose traits are the one payload where
     * PII is the point rather than an accident — the backend writes
     * traits.email straight to the Users table. Masking still applies to the
     * breadcrumb copy either way, so an email can never ride along in the
     * trail that ships with the next error.
     */
    maskPii?: boolean;
  }): void {
    if (!this.ready && input.event !== 'session_start') {
      // Drop until setup() has finished. session_start is emitted by
      // SessionManager.start() before this guard would fire.
      return;
    }
    const effectiveBypass =
      input.bypassConsent === true && BYPASS_CONSENT_WHITELIST.has(input.event);
    if (!effectiveBypass && !this.idStore.hasConsent('analytics')) {
      this.logger.log(`Consent off — dropping ${input.type}/${input.event}`);
      return;
    }
    if (!this.configService.shouldSample()) {
      return;
    }
    if (this.configService.current().killswitch) {
      return;
    }

    let sessionId: string;
    try {
      sessionId = this.sessionManager.currentSessionId();
    } catch {
      // Session not started yet — shouldn't happen in normal flow.
      this.logger.warn(`Dropped ${input.event} — no session yet`);
      return;
    }

    // Always compute the masked copy — the breadcrumb below uses it even when
    // the envelope itself is exempt.
    const maskedProperties = this.piiMasker.mask(input.properties);

    const event: AnalyticsEvent = {
      id: ulid(),
      type: input.type,
      event: input.event,
      timestamp: input.timestamp ?? isoNow(),
      session_id: sessionId,
      anonymous_id: this.idStore.anonymousId,
      user_id: this.idStore.userId,
      properties: input.maskPii === false ? input.properties : maskedProperties,
    };

    // Attach the full context block to EVERY event so each stored row is fully
    // attributed by device / os / sdk / locale / install — matching the v1
    // ingest contract (the backend maps context onto each event row, not just
    // session_start). `cachedContext` is built before the first event flows.
    if (this.cachedContext) {
      event.context = this.cachedContext;
    }

    // Leave a breadcrumb (skip heartbeats — would flood the buffer). Use the
    // MASKED properties (never the raw input — PII would otherwise leak into the
    // trail that ships with the next error) and drop heavy/recursive fields so
    // error breadcrumbs don't embed the whole prior trail.
    if (input.event !== 'heartbeat') {
      this.breadcrumbs.add({
        category: breadcrumbCategoryFor(input.type),
        level:
          input.type === 'error' || input.type === 'crash' ? 'error' : 'info',
        message: input.event,
        data: compactBreadcrumbData(maskedProperties),
      });
    }

    void this.queue.enqueue(event).then(() => this.maybeFlushOnSize());
    void this.sessionManager.touch();
  }

  private maybeFlushOnSize(): void {
    if (this.queue.size() >= this.config.maxBatchSize) {
      void this.batcher.flush();
    }
  }

  /** Thin wrapper so auto-capture modules can enqueue without reaching into private state. */
  private emitAuto(
    type: EventType,
    event: string,
    properties?: Record<string, unknown>
  ): void {
    this.enqueue({ type, event, properties });
  }

  /**
   * Wire the automatic JS captures once the session is live: app_open, network
   * context (NetInfo), opt-in network-request capture, deep links, orientation.
   * Each is best-effort and degrades silently if the platform API is absent.
   */
  private installAutoCaptures(): void {
    // app_open — fires once per cold launch (distinct from app_foreground/resume).
    this.emitAuto('custom', 'app_open', {});

    // Network context via NetInfo (optional peer dep). Keeps cachedContext.network
    // current so every event carries the real connection type.
    this.networkInfo = new NetworkInfo(this.logger);
    this.networkInfo.start((net, isInitial) => {
      if (this.cachedContext) this.cachedContext.network = net;
      if (!isInitial) {
        this.emitAuto('custom', 'connectivity_changed', {
          type: net.type,
          cellular_generation: net.cellular_generation,
        });
      }
    });

    // Auto network-request capture — opt-in (URLs can be sensitive).
    if (this.config.enableNetworkMonitoring) {
      this.networkCapture = new NetworkAutocapture(
        (props) => this.emitAuto('network', 'http_request', props),
        this.logger,
        { ignoreUrlPrefix: this.config.baseUrl, stripQuery: true }
      );
      this.networkCapture.install();
    }

    if (!this.config.enableAutoCapture) return;

    // Deep links — initial URL + subsequent opens.
    Linking.getInitialURL()
      .then((url) => {
        if (url)
          this.emitAuto('custom', 'deep_link_opened', { url, initial: true });
      })
      .catch(() => {});
    try {
      this.deepLinkSub = Linking.addEventListener(
        'url',
        ({ url }: { url: string }) => {
          if (url)
            this.emitAuto('custom', 'deep_link_opened', {
              url,
              initial: false,
            });
        }
      );
    } catch {
      /* ignore */
    }

    // Orientation changes.
    try {
      const win = Dimensions.get('window');
      this.lastOrientation = win.width > win.height ? 'landscape' : 'portrait';
      this.orientationSub = Dimensions.addEventListener(
        'change',
        ({ window }: { window: { width: number; height: number } }) => {
          const o = window.width > window.height ? 'landscape' : 'portrait';
          if (o !== this.lastOrientation) {
            this.lastOrientation = o;
            this.emitAuto('custom', 'orientation_changed', { orientation: o });
          }
        }
      );
    } catch {
      /* ignore */
    }
  }

  /**
   * Read native crashes persisted on a previous launch (a crash can't be sent
   * mid-crash), report each as a `crash` event with its original timestamp, then
   * tell the native side to delete them. No-op without the native module.
   */
  private async flushPendingNativeCrashes(): Promise<void> {
    const crashes = await NativeBridge.getPendingCrashes();
    if (!crashes || crashes.length === 0) return;

    if (this.config.enableErrorTracking) {
      for (const c of crashes) {
        this.enqueue({
          type: 'crash',
          event: c.type || 'NativeCrash',
          timestamp: c.timestamp, // keep when the crash actually happened
          properties: {
            message: c.message,
            errorMessage: c.message,
            stack: c.stack,
            errorStack: c.stack,
            type: c.type,
            is_fatal: c.isFatal ?? true,
            is_handled: false,
            source: 'native',
            screen: this.lastScreenName,
          },
        });
      }
      void this.flush();
    }
    // Mark sent regardless, so files don't pile up if error tracking is off.
    await NativeBridge.markCrashesSent(crashes.map((c) => c.id));
  }

  private teardownAutoCaptures(): void {
    this.networkInfo?.stop();
    this.networkCapture?.uninstall();
    this.deepLinkSub?.remove();
    this.orientationSub?.remove();
    this.networkInfo = null;
    this.networkCapture = null;
    this.deepLinkSub = null;
    this.orientationSub = null;
  }

  /**
   * Compare current app.version against the one we saw on the previous
   * launch. If different, emit `app_update` and refresh the cached context
   * so subsequent events carry the new version.
   *
   * Runs on every cold start except the very first install (which fires
   * `app_install` instead). The first time this method ever runs we just
   * record the current version without emitting (no "previous" to compare).
   */
  private async checkForAppUpdate(): Promise<void> {
    const current = this.cachedContext?.app.version;
    if (!current || current === '0.0.0') return; // dev not passing version

    const previous = await getString(STORAGE_KEYS.appVersion);
    await setString(STORAGE_KEYS.appVersion, current);

    if (previous && previous !== current) {
      this.logger.log(`App updated: ${previous} → ${current}`);
      this.enqueue({
        type: 'system',
        event: 'app_update',
        properties: {
          previous_version: previous,
          new_version: current,
        },
        attachContext: true, // re-attach so backend sees new app.version
      });
    }
  }

  private applyRemoteConfig(cfg: {
    max_breadcrumbs: number;
    flush_interval_ms: number;
    max_batch_size: number;
    killswitch: boolean;
  }): void {
    this.breadcrumbs.setMaxSize(cfg.max_breadcrumbs);
    this.batcher.updateOptions({
      flushIntervalMs: cfg.flush_interval_ms,
      maxBatchSize: cfg.max_batch_size,
    });
    if (cfg.killswitch) {
      this.logger.warn('Remote killswitch active — sending suspended');
      this.batcher.suspend();
    } else if (this.batcher.isSuspended()) {
      this.logger.log('Killswitch cleared — resuming sender');
      this.batcher.resume();
    }
  }
}

/**
 * Build compact breadcrumb `data` from an event's (already-masked) properties:
 * drop heavy/recursive fields (the embedded breadcrumb trail, stacks) so a
 * breadcrumb never carries the whole error payload, and so the buffer that
 * ships with each error stays small.
 */
const BREADCRUMB_HEAVY_KEYS = new Set([
  'breadcrumbs',
  'stack',
  'errorStack',
  'framework_stack',
]);

function compactBreadcrumbData(
  props?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!props) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (BREADCRUMB_HEAVY_KEYS.has(key)) continue;
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function breadcrumbCategoryFor(type: EventType): Breadcrumb['category'] {
  switch (type) {
    case 'screen':
      return 'navigation';
    case 'tap':
    case 'gesture':
      return 'tap';
    case 'network':
      return 'network';
    case 'error':
    case 'crash':
    case 'anr':
    case 'app_hang':
    case 'oom':
      return 'error';
    case 'system':
    case 'session':
      return 'system';
    case 'custom':
    default:
      return 'custom';
  }
}

export default Analytics;
