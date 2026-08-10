/**
 * EventQueue — persisted FIFO queue with size cap.
 *
 * - Events buffered in memory and mirrored to AsyncStorage so they survive
 *   process death.
 * - On overflow (queue >= maxQueueSize), oldest events are dropped (FIFO).
 * - peekBatch() / removeBatch() pair enables atomic send-then-remove.
 * - Single async lock prevents concurrent writes to AsyncStorage.
 */

import { STORAGE_KEYS } from '../utils/constants';
import { getJson, setJson } from './Storage';
import type { Logger } from './Logger';
import type { AnalyticsEvent } from '../types';

export interface EventQueueOptions {
  maxQueueSize: number;
  storageKey?: string; // override for the replay queue
}

export class EventQueue {
  private queue: AnalyticsEvent[] = [];
  private writeLock: Promise<void> = Promise.resolve();
  private dirty = false;
  private loaded = false;
  private readonly storageKey: string;

  constructor(
    private readonly options: EventQueueOptions,
    private readonly logger: Logger
  ) {
    this.storageKey = options.storageKey ?? STORAGE_KEYS.queue;
  }

  /**
   * Load the persisted queue from disk. Call once on init.
   */
  async warmup(): Promise<void> {
    if (this.loaded) return;
    const stored = await getJson<AnalyticsEvent[]>(this.storageKey);
    if (Array.isArray(stored)) {
      this.queue = stored;
      this.logger.log(`Queue restored — ${this.queue.length} events`);
    }
    this.loaded = true;
  }

  /**
   * Add one event to the back of the queue. Drops oldest on overflow.
   */
  async enqueue(event: AnalyticsEvent): Promise<void> {
    this.queue.push(event);

    if (this.queue.length > this.options.maxQueueSize) {
      const dropped = this.queue.length - this.options.maxQueueSize;
      this.queue.splice(0, dropped);
      this.logger.warn(
        `Queue overflow — dropped ${dropped} oldest event(s) ` +
          `(cap=${this.options.maxQueueSize})`
      );
    }

    this.dirty = true;
    await this.persist();
  }

  /**
   * Read up to `size` events from the front (does NOT remove them).
   * Caller removes via removeBatch() after successful send.
   */
  peekBatch(size: number): AnalyticsEvent[] {
    return this.queue.slice(0, size);
  }

  /**
   * Remove the first `count` events from the queue (after successful send).
   */
  async removeBatch(count: number): Promise<void> {
    if (count <= 0) return;
    this.queue.splice(0, count);
    this.dirty = true;
    await this.persist();
  }

  size(): number {
    return this.queue.length;
  }

  isEmpty(): boolean {
    return this.queue.length === 0;
  }

  /**
   * Clear everything. Used by reset().
   */
  async clear(): Promise<void> {
    this.queue = [];
    this.dirty = true;
    await this.persist();
  }

  // ─── Persistence ───────────────────────────────────────────────────────

  private persist(): Promise<void> {
    // Serialize writes — concurrent persist calls would race AsyncStorage.
    this.writeLock = this.writeLock
      .then(async () => {
        if (!this.dirty) return;
        this.dirty = false;
        await setJson(this.storageKey, this.queue);
      })
      .catch((err) => {
        this.logger.error('Failed to persist queue:', err);
      });
    return this.writeLock;
  }
}
