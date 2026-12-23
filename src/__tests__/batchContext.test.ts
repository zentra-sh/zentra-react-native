/**
 * Batch-level context packing.
 *
 * The ~1 kB context block used to repeat on every event, so an idle heartbeat
 * batch was ~95% redundant bytes. Hoisting it to the batch cuts a typical
 * payload by roughly 10x.
 *
 * The rule that must not break: an event whose context genuinely DIFFERS keeps
 * its own copy. network.type flips between wifi and cellular mid-batch, and
 * flattening that to save bytes would corrupt the data.
 */

import { ApiClient } from '../core/ApiClient';
import type { AnalyticsEvent } from '../types';

const ctx = (networkType = 'wifi') => ({
  app: {
    name: 'Probe',
    version: '1.0.0',
    build: '1',
    release_id: null,
    namespace: 'com.probe',
  },
  device: { model: 'Pixel', os: { name: 'Android', version: '14' } },
  network: { type: networkType, cellular_generation: null },
  sdk: {
    name: '@zentra-sh/react-native',
    version: '1.0.0',
    platform: 'react-native',
  },
  install: { install_id: 'i', first_seen_at: 't' },
});

const ev = (event: string, context: unknown): AnalyticsEvent =>
  ({
    id: Math.random().toString(36),
    type: 'session',
    event,
    timestamp: '',
    properties: {},
    context,
  }) as unknown as AnalyticsEvent;

function makeClient() {
  const sent: string[] = [];
  global.fetch = jest.fn(async (_url: unknown, init: { body: string }) => {
    sent.push(init.body);
    return {
      ok: true,
      status: 202,
      statusText: '',
      headers: { get: () => null },
      json: async () => ({}),
      text: async () => '',
    };
  }) as never;
  const logger = { log: () => {}, warn: () => {}, error: () => {} } as never;
  const client = new ApiClient(
    {
      baseUrl: 'https://x/api/v1',
      apiKey: 'zen_k',
      sdkPlatform: 'react-native',
    },
    logger
  );
  return { client, sent };
}

describe('batch context packing', () => {
  it('hoists identical context once and strips it from events', async () => {
    const { client, sent } = makeClient();
    const shared = ctx();
    await client.sendBatch(
      [
        ev('heartbeat', shared),
        ev('heartbeat', shared),
        ev('heartbeat', shared),
      ],
      'anon'
    );

    const body = JSON.parse(sent[0]!);
    expect(body.context).toBeDefined(); // hoisted to the batch
    expect(body.events).toHaveLength(3);
    for (const e of body.events) {
      expect(e.context).toBeUndefined(); // not repeated
    }
  });

  it('keeps a per-event context that differs — network flipped mid-batch', async () => {
    const { client, sent } = makeClient();
    await client.sendBatch(
      [
        ev('heartbeat', ctx('wifi')),
        ev('heartbeat', ctx('cellular')),
        ev('heartbeat', ctx('wifi')),
      ],
      'anon'
    );

    const body = JSON.parse(sent[0]!);
    expect(body.context.network.type).toBe('wifi');
    expect(body.events[0].context).toBeUndefined(); // matches batch
    expect(body.events[1].context.network.type).toBe('cellular'); // preserved!
    expect(body.events[2].context).toBeUndefined();
  });

  it('is a real size win', async () => {
    const { client, sent } = makeClient();
    const shared = ctx();
    const events = Array.from({ length: 8 }, () => ev('heartbeat', shared));

    const before = JSON.stringify({ events, sent_at: '2026-01-01' }).length;
    await client.sendBatch(events, 'anon');
    const after = sent[0]!.length;

    expect(after).toBeLessThan(before / 3); // ~8x fewer context copies
  });

  it('sends no batch context when every event differs', async () => {
    const { client, sent } = makeClient();
    await client.sendBatch(
      [ev('a', ctx('wifi')), ev('b', ctx('cellular'))],
      'anon'
    );

    const body = JSON.parse(sent[0]!);
    // Hoisting one of two uniques saves nothing, so the old shape is kept.
    expect(body.context).toBeUndefined();
    expect(body.events[0].context).toBeDefined();
    expect(body.events[1].context).toBeDefined();
  });

  it('handles events with no context at all', async () => {
    const { client, sent } = makeClient();
    await client.sendBatch([ev('a', undefined)], 'anon');

    const body = JSON.parse(sent[0]!);
    expect(body.events).toHaveLength(1);
    expect(body.sent_at).toBeDefined();
  });
});
