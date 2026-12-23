/**
 * ApiClient — HTTP transport for the SDK.
 *
 * Talks to the backend per SDK_CONTRACT §4:
 *   POST /v1/ingest/batch   — batched events
 *   GET  /v1/config         — remote SDK config
 *
 * Headers (always):
 *   Authorization: Bearer <api_key>
 *   X-SDK-Name / X-SDK-Version / X-SDK-Platform / X-Anonymous-Id
 *   X-Idempotency-Key (per batch ULID)
 *
 * Responses:
 *   202 — discard batch from queue
 *   400 — malformed; drop (server logged)
 *   401 — bad key; suspend
 *   403 — paused / quota / killswitch; suspend until next /config
 *   413 — too large; caller splits & retries
 *   429 — backoff per Retry-After
 *   5xx — backoff with jitter
 */

import { ulid } from '../utils/ulid';
import { PACKAGE_NAME, PACKAGE_VERSION } from '../utils/constants';
import { isoNow } from '../utils/time';
import type { Logger } from './Logger';
import type { AnalyticsEvent, RemoteConfig, SdkContext } from '../types';

export type SendResult =
  | { ok: true }
  | { ok: false; reason: 'split'; status: 413 }
  | { ok: false; reason: 'suspend'; status: 401 | 403 }
  | { ok: false; reason: 'drop'; status: 400 }
  | { ok: false; reason: 'retry'; status: number; retryAfterMs?: number }
  | { ok: false; reason: 'network' };

export interface ApiClientOptions {
  baseUrl: string;
  apiKey: string;
  sdkPlatform: SdkContext['platform'];
  appBuild?: string;
  /** Dump full headers + payload per batch. Off by default — the summary is
   *  enough for almost everything, and the full dump is thousands of lines. */
  debugVerbose?: boolean;
}

/* ── Debug log formatting ───────────────────────────────────────────────── */

function fmtBytes(n: number): string {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} kB`;
}

/**
 * One compact line per event, so a batch reads at a glance:
 *   session/session_start · custom/app_open · session/heartbeat ×3
 * Runs of the same event collapse — heartbeats otherwise dominate the output.
 */
function summariseEvents(events: AnalyticsEvent[]): string[] {
  const lines: string[] = [];
  let last = '';
  let run = 0;
  const flush = () => {
    if (!run) return;
    lines.push(run > 1 ? `${last} ×${run}` : last);
    run = 0;
  };
  for (const e of events) {
    const label = `${e.type}/${e.event}`;
    if (label === last) run++;
    else {
      flush();
      last = label;
      run = 1;
    }
  }
  flush();
  return lines;
}

/**
 * Hoist the shared context block to the batch level.
 *
 * The context block is ~1 kB and was repeated verbatim on every event, so a
 * heartbeat-only batch was ~95% redundant bytes — 129 kB/hour for an idle app,
 * which is ~74 GB/month across 10k daily actives to carry a few dozen bytes of
 * real information.
 *
 * Events whose context matches the batch default drop it entirely; anything
 * that genuinely differs keeps its own copy. That matters: `network.type`
 * changes mid-batch when the connection flips between wifi and cellular, and
 * silently flattening that would corrupt the data to save bytes.
 *
 * The server fans the batch context back onto context-less events immediately
 * after validation, so nothing downstream knows this happened. Older servers
 * ignore the batch field and would see events with no context — which is why
 * this ships together with the server change.
 */
function packBatch(
  events: AnalyticsEvent[],
  sentAt: string
): { context?: unknown; events: AnalyticsEvent[]; sent_at: string } {
  const first = events[0]?.context;
  if (!first) return { events, sent_at: sentAt };

  const baseline = JSON.stringify(first);
  let hoisted = 0;

  const packed = events.map((e) => {
    if (e.context && JSON.stringify(e.context) === baseline) {
      // Strip the duplicate — the batch-level copy covers it.
      const { context: _omit, ...rest } = e;
      void _omit;
      hoisted++;
      return rest as AnalyticsEvent;
    }
    return e;
  });

  // Net saving is (hoisted - 1) copies: we strip `hoisted` and add one back at
  // the batch level. With fewer than two matches that's zero or negative, so
  // keep the simpler shape rather than restructuring for nothing.
  if (hoisted < 2) return { events, sent_at: sentAt };

  return { context: first, events: packed, sent_at: sentAt };
}

/**
 * Is this batch nothing but heartbeats?
 *
 * An idle app with the screen open produces one of these on every flush,
 * forever — the console fills with identical four-line blocks and anything
 * real that happens in between is buried.
 */
function isHeartbeatOnly(events: AnalyticsEvent[]): boolean {
  return events.length > 0 && events.every((e) => e.event === 'heartbeat');
}

/**
 * Never print the API key.
 *
 * The Authorization header was logged in full, so anyone who pasted their debug
 * output into an issue, a chat, or a screenshot leaked a working ingest key.
 */
function redactHeaders(
  headers: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = { ...headers };
  if (out.Authorization) {
    const key = out.Authorization.replace(/^Bearer\s+/i, '');
    const prefix = key.slice(0, 8);
    out.Authorization = `Bearer ${prefix}…[redacted, ${key.length} chars]`;
  }
  return out;
}

export class ApiClient {
  /** Consecutive heartbeat-only batches we've stayed quiet about. */
  private quietHeartbeats = 0;

  constructor(
    private readonly options: ApiClientOptions,
    private readonly logger: Logger
  ) {}

  /**
   * Emit (and clear) the roll-up for a run of suppressed heartbeat batches, so
   * the run is still visible without one block per flush.
   */
  private flushQuietRunLog(): void {
    if (this.quietHeartbeats === 0) return;
    this.logger.log(
      `↻ ${this.quietHeartbeats} heartbeat-only batch(es) sent while idle`
    );
    this.quietHeartbeats = 0;
  }

  /**
   * Send a batch of events. Returns a SendResult the caller acts on.
   */
  async sendBatch(
    events: AnalyticsEvent[],
    anonymousId: string
  ): Promise<SendResult> {
    if (events.length === 0) return { ok: true };

    const sentAt = isoNow();
    const payload = packBatch(events, sentAt);
    const body = JSON.stringify(payload);
    const idempotencyKey = ulid();
    const url = `${this.options.baseUrl}/ingest/batch`;
    const headers = this.headers(anonymousId, idempotencyKey);

    // Debug-only. One line per batch plus a short line per event — this used to
    // dump the whole pretty-printed payload, ~1 kB of identical `context` per
    // event, so a 7-event batch printed 8,000 characters. `debugVerbose` still
    // gives the full dump when you actually need it.
    //
    // A heartbeat-only batch carries no news: the app is open and still open.
    // Log the first one, then stay quiet and keep a count, so an idle app does
    // not bury real activity under an endless wall of identical blocks. Any
    // batch with real events breaks the run and prints the tally.
    const heartbeatOnly = isHeartbeatOnly(events);
    const quiet =
      heartbeatOnly && this.quietHeartbeats > 0 && !this.options.debugVerbose;
    if (heartbeatOnly) this.quietHeartbeats++;
    else this.flushQuietRunLog();

    if (!quiet) {
      this.logger.log(
        `→ POST ${url}  ${events.length} event(s), ${fmtBytes(body.length)}` +
          (heartbeatOnly
            ? ' — idle; further heartbeat-only batches are summarised'
            : '')
      );
      for (const line of summariseEvents(events))
        this.logger.log(`    ${line}`);
      if (this.options.debugVerbose) {
        this.logger.log('  headers:', redactHeaders(headers));
        this.logger.log('  body:', JSON.stringify(payload, null, 2));
      }
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body,
      });
      // A non-2xx always speaks, even mid-idle-run: an error is news.
      if (!quiet || res.status >= 300) {
        if (quiet) this.flushQuietRunLog();
        this.logger.log(`← ${res.status} ${res.statusText || ''}`);
      }
      return this.interpret(res, events.length, quiet && res.status < 300);
    } catch (err) {
      this.logger.warn('Network error sending batch:', err);
      return { ok: false, reason: 'network' };
    }
  }

  /**
   * Fetch remote config. Returns null if unreachable or malformed — caller
   * falls back to cached config.
   */
  async fetchConfig(anonymousId: string): Promise<RemoteConfig | null> {
    const url = `${this.options.baseUrl}/config`;
    this.logger.log(`→ GET ${url}`);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: this.headers(anonymousId),
      });
      this.logger.log(`← ${res.status} ${res.statusText || ''}`);
      if (!res.ok) {
        this.logger.warn(`/config returned ${res.status}`);
        return null;
      }
      const data = (await res.json()) as RemoteConfig;
      if (typeof data?.sampling_rate !== 'number') {
        this.logger.warn('/config returned unexpected shape');
        return null;
      }
      return data;
    } catch (err) {
      this.logger.warn('Failed to fetch /config:', err);
      return null;
    }
  }

  // ─── Internals ──────────────────────────────────────────────────────────

  private headers(
    anonymousId: string,
    idempotencyKey?: string
  ): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.options.apiKey}`,
      'X-SDK-Name': PACKAGE_NAME,
      'X-SDK-Version': PACKAGE_VERSION,
      'X-SDK-Platform': this.options.sdkPlatform,
      'X-Anonymous-Id': anonymousId,
    };
    if (this.options.appBuild) h['X-App-Build'] = this.options.appBuild;
    if (idempotencyKey) h['X-Idempotency-Key'] = idempotencyKey;
    return h;
  }

  /** @param quiet suppress the success line (mid idle heartbeat run). */
  private interpret(
    res: Response,
    eventCount: number,
    quiet = false
  ): SendResult {
    const { status } = res;

    if (status === 202) {
      if (!quiet) this.logger.log(`Batch accepted — ${eventCount} event(s)`);
      return { ok: true };
    }
    if (status === 400) {
      this.logger.warn('Batch rejected (400) — dropping');
      return { ok: false, reason: 'drop', status: 400 };
    }
    if (status === 401 || status === 403) {
      this.logger.warn(`Auth/quota error (${status}) — suspending sends`);
      return { ok: false, reason: 'suspend', status };
    }
    if (status === 413) {
      this.logger.warn('Batch too large (413) — splitting');
      return { ok: false, reason: 'split', status: 413 };
    }
    if (status === 429) {
      const retryAfter = parseRetryAfter(res.headers.get('Retry-After'));
      this.logger.warn(`Rate limited (429), retry in ${retryAfter}ms`);
      return {
        ok: false,
        reason: 'retry',
        status: 429,
        retryAfterMs: retryAfter,
      };
    }
    if (status >= 500) {
      return { ok: false, reason: 'retry', status };
    }

    // 2xx but not 202 — treat as success
    if (status >= 200 && status < 300) {
      return { ok: true };
    }

    this.logger.warn(`Unexpected status ${status}`);
    return { ok: false, reason: 'retry', status };
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const dateMs = Date.parse(value);
  if (!Number.isNaN(dateMs)) return Math.max(0, dateMs - Date.now());
  return undefined;
}
