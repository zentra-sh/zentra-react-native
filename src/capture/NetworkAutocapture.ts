/**
 * NetworkAutocapture — patches global `fetch` + `XMLHttpRequest` to emit a
 * `network` / `http_request` event per request (url, method, status, duration).
 *
 * Off by default (config.enableNetworkMonitoring) because request URLs can be
 * sensitive. When on:
 *   - the SDK's own ingest/config calls are skipped (no recursion / noise),
 *   - the query string is stripped from the recorded URL by default,
 *   - failures are reported with status 0 + the error message.
 */

import type { Logger } from '../core/Logger';

export type NetEmit = (props: Record<string, unknown>) => void;

interface NetOptions {
  /** Requests whose URL starts with this (our ingest base) are not recorded. */
  ignoreUrlPrefix?: string;
  /** Strip the query string from the recorded URL (default true). */
  stripQuery?: boolean;
}

type FetchFn = (input: unknown, init?: unknown) => Promise<{ status: number }>;

export class NetworkAutocapture {
  private installed = false;
  private originalFetch: FetchFn | null = null;
  private originalXhrOpen: ((...args: unknown[]) => void) | null = null;
  private originalXhrSend: ((...args: unknown[]) => void) | null = null;

  constructor(
    private readonly emit: NetEmit,
    private readonly logger: Logger,
    private readonly options: NetOptions = {}
  ) {}

  install(): void {
    if (this.installed) return;
    this.installed = true;
    this.patchFetch();
    this.patchXhr();
    this.logger.log('NetworkAutocapture installed');
  }

  uninstall(): void {
    if (!this.installed) return;
    const g = globalThis as Record<string, unknown>;
    if (this.originalFetch) g.fetch = this.originalFetch;
    const XHR = (g.XMLHttpRequest as { prototype?: Record<string, unknown> })
      ?.prototype;
    if (XHR) {
      if (this.originalXhrOpen) XHR.open = this.originalXhrOpen;
      if (this.originalXhrSend) XHR.send = this.originalXhrSend;
    }
    this.installed = false;
  }

  private shouldIgnore(url: string): boolean {
    return (
      !!this.options.ignoreUrlPrefix &&
      url.startsWith(this.options.ignoreUrlPrefix)
    );
  }

  private cleanUrl(url: string): string {
    if (this.options.stripQuery === false) return url;
    const q = url.indexOf('?');
    return q >= 0 ? url.slice(0, q) : url;
  }

  private record(
    url: string,
    method: string,
    status: number,
    startedAt: number,
    errorMessage?: string
  ): void {
    if (!url || this.shouldIgnore(url)) return;
    try {
      this.emit({
        url: this.cleanUrl(url),
        method: (method || 'GET').toUpperCase(),
        status,
        duration_ms: Math.max(0, Math.round(Date.now() - startedAt)),
        is_failed: status === 0 || status >= 400,
        error_message: errorMessage ?? null,
      });
    } catch {
      /* never let instrumentation throw into app code */
    }
  }

  private patchFetch(): void {
    const g = globalThis as Record<string, unknown>;
    if (typeof g.fetch !== 'function') return;
    this.originalFetch = g.fetch as FetchFn;
    const orig = this.originalFetch;
    const self = this;
    g.fetch = function patchedFetch(input: unknown, init?: unknown) {
      const startedAt = Date.now();
      const url =
        typeof input === 'string'
          ? input
          : ((input as { url?: string })?.url ?? '');
      const method =
        (init as { method?: string })?.method ??
        (input as { method?: string })?.method ??
        'GET';
      return orig(input, init).then(
        (res) => {
          self.record(url, method, res.status, startedAt);
          return res;
        },
        (err: unknown) => {
          self.record(
            url,
            method,
            0,
            startedAt,
            err instanceof Error ? err.message : String(err)
          );
          throw err;
        }
      );
    } as FetchFn;
  }

  private patchXhr(): void {
    const g = globalThis as Record<string, unknown>;
    const XHRCtor = g.XMLHttpRequest as
      | { prototype?: Record<string, unknown> }
      | undefined;
    const proto = XHRCtor?.prototype;
    if (
      !proto ||
      typeof proto.open !== 'function' ||
      typeof proto.send !== 'function'
    )
      return;

    this.originalXhrOpen = proto.open as (...args: unknown[]) => void;
    this.originalXhrSend = proto.send as (...args: unknown[]) => void;
    const origOpen = this.originalXhrOpen;
    const origSend = this.originalXhrSend;
    const self = this;

    proto.open = function patchedOpen(
      this: Record<string, unknown>,
      method: string,
      url: string,
      ...rest: unknown[]
    ) {
      this.__an_method = method;
      this.__an_url = url;
      return origOpen.call(this, method, url, ...rest);
    };
    proto.send = function patchedSend(
      this: Record<string, unknown>,
      ...args: unknown[]
    ) {
      const startedAt = Date.now();
      const url = String(this.__an_url ?? '');
      const method = String(this.__an_method ?? 'GET');
      const done = () => {
        const status = Number(this.status ?? 0);
        self.record(url, method, status, startedAt);
      };
      try {
        (this.addEventListener as (t: string, cb: () => void) => void)?.call(
          this,
          'loadend',
          done
        );
      } catch {
        /* ignore */
      }
      return origSend.call(this, ...args);
    };
  }
}
