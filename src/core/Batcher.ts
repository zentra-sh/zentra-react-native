/**
 * Batcher — pumps events out of the queue via the ApiClient.
 *
 * Triggers a flush:
 *   - Timer: every `flushIntervalMs`
 *   - Size:  when queue length >= `maxBatchSize`
 *   - Manual: flush() returns a Promise
 *
 * Retry policy (SDK_CONTRACT §8.3):
 *   exponential backoff 1s, 2s, 5s, 15s, 60s, then re-queue. On suspend (401/403)
 *   the batcher halts until resume() is called (after /config tells us we're
 *   un-killswitch'd or the key was rotated).
 *
 * On 413 (Payload Too Large) we halve the batch and retry — eventually we
 * shrink small enough.
 */

import { RETRY_BACKOFF_MS, MAX_RETRIES } from '../utils/constants';
import type { Logger } from './Logger';
import type { ApiClient, SendResult } from './ApiClient';
import type { EventQueue } from './EventQueue';
import type { IdStore } from './IdStore';

export interface BatcherOptions {
  flushIntervalMs: number;
  maxBatchSize: number;
}

export class Batcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight = false;
  private suspended = false;
  private retryCount = 0;
  private pendingTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private options: BatcherOptions,
    private readonly queue: EventQueue,
    private readonly client: ApiClient,
    private readonly idStore: IdStore,
    private readonly logger: Logger
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.flush();
    }, this.options.flushIntervalMs);
    this.logger.log(
      `Batcher started — flush every ${this.options.flushIntervalMs}ms, ` +
        `batch size ${this.options.maxBatchSize}`
    );
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.pendingTimeout) {
      clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
  }

  /**
   * Apply new tuning (e.g. from remote /v1/config) without restart.
   */
  updateOptions(options: Partial<BatcherOptions>): void {
    this.options = { ...this.options, ...options };
    if (options.flushIntervalMs && this.timer) {
      this.stop();
      this.start();
    }
  }

  /**
   * Suspend / resume sending. Suspended state survives until resume() is
   * called explicitly (typically after /config returns killswitch=false).
   */
  suspend(): void {
    this.suspended = true;
  }
  resume(): void {
    this.suspended = false;
    this.retryCount = 0;
  }
  isSuspended(): boolean {
    return this.suspended;
  }

  /**
   * Pull a batch and send. If something is already in flight, no-op.
   *
   * Cancels any pending scheduled retry — a manual flush satisfies the
   * intent of the retry without needing the second fire.
   */
  async flush(): Promise<void> {
    if (this.inFlight || this.suspended || this.queue.isEmpty()) return;
    if (this.pendingTimeout) {
      clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    this.inFlight = true;
    try {
      await this.flushOnce(this.options.maxBatchSize);
    } finally {
      this.inFlight = false;
    }
  }

  /**
   * Internal — single send attempt. Recurses on 413 (split batch).
   */
  private async flushOnce(batchSize: number): Promise<void> {
    if (batchSize <= 0 || this.queue.isEmpty()) return;
    const batch = this.queue.peekBatch(batchSize);
    if (batch.length === 0) return;

    const result = await this.client.sendBatch(batch, this.idStore.anonymousId);
    await this.handleResult(result, batch.length);
  }

  private async handleResult(
    result: SendResult,
    batchSize: number
  ): Promise<void> {
    if (result.ok) {
      await this.queue.removeBatch(batchSize);
      this.retryCount = 0;
      // Drain — if more events sit waiting, send the next batch right away.
      if (!this.queue.isEmpty()) {
        await this.flushOnce(this.options.maxBatchSize);
      }
      return;
    }

    switch (result.reason) {
      case 'drop':
        // Server says these events are malformed. Discard.
        await this.queue.removeBatch(batchSize);
        this.retryCount = 0;
        return;

      case 'suspend':
        this.suspend();
        this.logger.warn(
          `Sender suspended (status ${result.status}). Resume via Analytics.flush() once cleared.`
        );
        return;

      case 'split': {
        const half = Math.max(1, Math.floor(batchSize / 2));
        if (half === batchSize) {
          // Single event still too large — drop it.
          this.logger.warn('Single event > server limit, dropping');
          await this.queue.removeBatch(1);
          return;
        }
        this.logger.warn(`Splitting batch ${batchSize} -> ${half}`);
        await this.flushOnce(half);
        return;
      }

      case 'retry':
      case 'network': {
        this.scheduleRetry(
          result.reason === 'retry' ? result.retryAfterMs : undefined
        );
        return;
      }
    }
  }

  private scheduleRetry(retryAfterMs?: number): void {
    if (this.retryCount >= MAX_RETRIES) {
      this.logger.warn(
        `Max retries (${MAX_RETRIES}) reached. Events stay queued; ` +
          'will retry on next scheduled flush.'
      );
      this.retryCount = 0;
      return;
    }
    const delay =
      retryAfterMs ??
      RETRY_BACKOFF_MS[this.retryCount] ??
      RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1]!;
    this.retryCount += 1;

    this.logger.log(`Retry ${this.retryCount}/${MAX_RETRIES} in ${delay}ms`);

    if (this.pendingTimeout) clearTimeout(this.pendingTimeout);
    this.pendingTimeout = setTimeout(() => {
      this.pendingTimeout = null;
      void this.flush();
    }, delay);
  }
}
