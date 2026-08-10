import { EventQueue } from '../core/EventQueue';
import { Logger } from '../core/Logger';
import { RETRY_BACKOFF_MS, MAX_RETRIES } from '../utils/constants';
import type { AnalyticsEvent } from '../types';

const logger = new Logger(false);
let keySeq = 0;
const uniqueKey = () => `@test:queue:${keySeq++}`;

function makeEvent(n: number): AnalyticsEvent {
  return {
    id: `evt-${n}`,
    type: 'custom',
    event: `e_${n}`,
    timestamp: new Date(0).toISOString(),
    session_id: 's1',
    anonymous_id: 'a1',
    user_id: null,
    properties: { n },
  };
}

describe('EventQueue', () => {
  it('enqueues in FIFO order and reports size', async () => {
    const q = new EventQueue(
      { maxQueueSize: 10, storageKey: uniqueKey() },
      logger
    );
    await q.enqueue(makeEvent(1));
    await q.enqueue(makeEvent(2));
    expect(q.size()).toBe(2);
    expect(q.isEmpty()).toBe(false);
    expect(q.peekBatch(10).map((e) => e.id)).toEqual(['evt-1', 'evt-2']);
  });

  it('drops the oldest events on overflow (FIFO cap)', async () => {
    const q = new EventQueue(
      { maxQueueSize: 3, storageKey: uniqueKey() },
      logger
    );
    for (let i = 1; i <= 5; i++) await q.enqueue(makeEvent(i));
    expect(q.size()).toBe(3);
    // oldest two (1,2) dropped; newest three remain
    expect(q.peekBatch(3).map((e) => e.id)).toEqual([
      'evt-3',
      'evt-4',
      'evt-5',
    ]);
  });

  it('peekBatch does not remove; removeBatch removes from the front', async () => {
    const q = new EventQueue(
      { maxQueueSize: 10, storageKey: uniqueKey() },
      logger
    );
    for (let i = 1; i <= 4; i++) await q.enqueue(makeEvent(i));
    expect(q.peekBatch(2).map((e) => e.id)).toEqual(['evt-1', 'evt-2']);
    expect(q.size()).toBe(4); // peek didn't mutate
    await q.removeBatch(2);
    expect(q.size()).toBe(2);
    expect(q.peekBatch(10).map((e) => e.id)).toEqual(['evt-3', 'evt-4']);
  });

  it('clear empties the queue', async () => {
    const q = new EventQueue(
      { maxQueueSize: 10, storageKey: uniqueKey() },
      logger
    );
    await q.enqueue(makeEvent(1));
    await q.clear();
    expect(q.isEmpty()).toBe(true);
  });

  it('persists across instances (survives process death)', async () => {
    const key = uniqueKey();
    const q1 = new EventQueue({ maxQueueSize: 10, storageKey: key }, logger);
    await q1.enqueue(makeEvent(1));
    await q1.enqueue(makeEvent(2));

    const q2 = new EventQueue({ maxQueueSize: 10, storageKey: key }, logger);
    await q2.warmup();
    expect(q2.size()).toBe(2);
    expect(q2.peekBatch(10).map((e) => e.id)).toEqual(['evt-1', 'evt-2']);
  });
});

describe('retry policy', () => {
  it('uses an increasing backoff schedule', () => {
    expect(MAX_RETRIES).toBe(RETRY_BACKOFF_MS.length);
    for (let i = 1; i < RETRY_BACKOFF_MS.length; i++) {
      const prev = RETRY_BACKOFF_MS[i - 1] as number;
      const cur = RETRY_BACKOFF_MS[i] as number;
      expect(cur).toBeGreaterThan(prev);
    }
  });
});
