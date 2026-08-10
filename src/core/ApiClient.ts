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
}

export class ApiClient {
  constructor(
    private readonly options: ApiClientOptions,
    private readonly logger: Logger
  ) {}

  /**
   * Send a batch of events. Returns a SendResult the caller acts on.
   */
  async sendBatch(
    events: AnalyticsEvent[],
    anonymousId: string
  ): Promise<SendResult> {
    if (events.length === 0) return { ok: true };

    const sentAt = isoNow();
    const payload = { events, sent_at: sentAt };
    const body = JSON.stringify(payload);
    const idempotencyKey = ulid();
    const url = `${this.options.baseUrl}/ingest/batch`;
    const headers = this.headers(anonymousId, idempotencyKey);

    // Debug-only — print the full request so devs can inspect exactly
    // what the SDK is about to send. Sized for human readability:
    // pretty JSON, headers as a plain object, and a 1-line summary up top.
    this.logger.log(
      `→ POST ${url}  ${events.length} event(s), ${body.length} bytes`
    );
    this.logger.log('  headers:', headers);
    this.logger.log('  body:', JSON.stringify(payload, null, 2));

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body,
      });
      this.logger.log(`← ${res.status} ${res.statusText || ''}`);
      return this.interpret(res, events.length);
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

  private interpret(res: Response, eventCount: number): SendResult {
    const { status } = res;

    if (status === 202) {
      this.logger.log(`Batch accepted — ${eventCount} event(s)`);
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
