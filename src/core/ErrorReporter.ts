/**
 * ErrorReporter — wires JS global error handlers and exposes captureException.
 *
 * Sources captured (SDK_CONTRACT §3.5):
 *   - ErrorUtils.setGlobalHandler — uncaught throws
 *   - addEventListener('unhandledrejection') — unhandled Promise rejections
 *   - Analytics.captureException() — manual reporting
 *
 * Each call produces an `error` typed event with full stack, type, fatal/
 * handled flags, and a snapshot of the breadcrumb buffer. The Analytics
 * class actually builds the envelope and queues it — this class only
 * surfaces raw error details + the original-handler chaining.
 *
 * Native crashes (iOS/Android) are NOT handled here — those come from the
 * Turbo module on next launch and are routed separately.
 */

import type { Logger } from './Logger';
import type { ErrorEventProperties } from '../types';

export type CapturedError = Omit<ErrorEventProperties, 'breadcrumbs'> & {
  /** Arbitrary extra metadata the dev attached at capture time. */
  context?: Record<string, unknown>;
  /** Severity hint for the dashboard. */
  level?: 'warning' | 'error' | 'fatal';
  /** Override the grouping key (defaults to error type + message on the server). */
  fingerprint?: string;
};

export type CaptureSink = (
  err: CapturedError,
  options?: { sendImmediately?: boolean }
) => void;

interface RNGlobals {
  ErrorUtils?: {
    getGlobalHandler?: () => (error: Error, isFatal?: boolean) => void;
    setGlobalHandler?: (
      handler: (error: Error, isFatal?: boolean) => void
    ) => void;
  };
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener?: (
    type: string,
    listener: (event: unknown) => void
  ) => void;
}

export class ErrorReporter {
  private originalHandler: ((error: Error, isFatal?: boolean) => void) | null =
    null;
  private rejectionListener: ((event: unknown) => void) | null = null;
  private wired = false;

  constructor(
    private readonly sink: CaptureSink,
    private readonly logger: Logger
  ) {}

  /**
   * Wire global handlers. Idempotent.
   */
  install(): void {
    if (this.wired) return;
    this.wired = true;

    const g = globalThis as unknown as RNGlobals;

    // RN's ErrorUtils — survives the JS bridge but not native crashes.
    if (g.ErrorUtils?.setGlobalHandler && g.ErrorUtils.getGlobalHandler) {
      this.originalHandler = g.ErrorUtils.getGlobalHandler();
      g.ErrorUtils.setGlobalHandler((error: Error, isFatal?: boolean) => {
        const fatal = isFatal === true;
        try {
          this.sink(
            this.toCaptured(error, { isFatal: fatal, isHandled: false }),
            { sendImmediately: fatal }
          );
        } catch (sinkErr) {
          this.logger.error('ErrorReporter sink threw:', sinkErr);
        }
        // Always chain to the original handler so RN's red-box / app crash
        // behaviour is unchanged.
        this.originalHandler?.(error, isFatal);
      });
      this.logger.log('Hooked ErrorUtils global handler');
    }

    // Unhandled promise rejections — Hermes + JSC both fire this.
    if (typeof g.addEventListener === 'function') {
      this.rejectionListener = (event: unknown) => {
        // PromiseRejectionEvent has .reason; some engines call it ev.detail.reason.

        const reason =
          (event as any)?.reason ?? (event as any)?.detail?.reason ?? event;
        const err =
          reason instanceof Error
            ? reason
            : new Error(
                typeof reason === 'string' ? reason : JSON.stringify(reason)
              );
        try {
          this.sink(this.toCaptured(err, { isFatal: false, isHandled: false }));
        } catch (sinkErr) {
          this.logger.error('ErrorReporter sink threw:', sinkErr);
        }
      };
      g.addEventListener('unhandledrejection', this.rejectionListener);
      this.logger.log('Hooked unhandledrejection listener');
    }
  }

  uninstall(): void {
    const g = globalThis as unknown as RNGlobals;
    if (this.originalHandler && g.ErrorUtils?.setGlobalHandler) {
      g.ErrorUtils.setGlobalHandler(this.originalHandler);
    }
    if (this.rejectionListener && typeof g.removeEventListener === 'function') {
      g.removeEventListener('unhandledrejection', this.rejectionListener);
    }
    this.originalHandler = null;
    this.rejectionListener = null;
    this.wired = false;
  }

  /**
   * Public entry — Analytics.captureException() funnels here so all error
   * paths share the same shape.
   */
  capture(
    error: Error,
    extra?: {
      isFatal?: boolean;
      handled?: boolean;
      context?: Record<string, unknown>;
      level?: 'warning' | 'error' | 'fatal';
      fingerprint?: string;
    }
  ): void {
    const captured = this.toCaptured(error, {
      isFatal: extra?.isFatal ?? extra?.level === 'fatal',
      isHandled: extra?.handled ?? true,
    });
    // Attach extras cleanly — the sink spreads these into event.properties,
    // where PII masking still runs over them.
    if (extra?.context) captured.context = extra.context;
    if (extra?.level) captured.level = extra.level;
    if (extra?.fingerprint) captured.fingerprint = extra.fingerprint;
    this.sink(captured);
  }

  // ─── Internals ──────────────────────────────────────────────────────────

  private toCaptured(
    error: Error,
    flags: { isFatal: boolean; isHandled: boolean }
  ): CapturedError {
    return {
      message: error.message || 'Unknown error',
      type: error.name || 'Error',
      stack: error.stack,
      is_fatal: flags.isFatal,
      is_handled: flags.isHandled,
      source: 'js',
    };
  }
}
