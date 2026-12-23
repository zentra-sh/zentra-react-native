/**
 * Idle-log suppression.
 *
 * An app left open with nothing happening flushes a heartbeat-only batch on
 * every interval, forever. Logging each in full produced an endless wall of
 * identical four-line blocks that buried anything real happening in between.
 *
 * Rule: log the first heartbeat-only batch, stay quiet for the rest of the run,
 * and print a tally when something real arrives. Errors always speak.
 */

import { ApiClient } from '../core/ApiClient';
import type { AnalyticsEvent } from '../types';

const ev = (event: string, type = 'session'): AnalyticsEvent =>
  ({
    id: Math.random().toString(36),
    type,
    event,
    timestamp: '',
    properties: {},
  }) as unknown as AnalyticsEvent;

function makeClient(status = 202) {
  const lines: string[] = [];
  const logger = {
    log: (...a: unknown[]) => lines.push(a.map(String).join(' ')),
    warn: () => {},
    error: () => {},
  } as never;
  global.fetch = jest.fn(async () => ({
    ok: status < 300,
    status,
    statusText: '',
    headers: { get: () => null },
    json: async () => ({}),
    text: async () => '',
  })) as never;
  const client = new ApiClient(
    {
      baseUrl: 'https://x/api/v1',
      apiKey: 'zen_k',
      sdkPlatform: 'react-native',
    },
    logger
  );
  return { client, lines };
}

describe('idle heartbeat log suppression', () => {
  it('logs the first heartbeat-only batch, then goes quiet', async () => {
    const { client, lines } = makeClient();

    await client.sendBatch([ev('heartbeat')], 'anon');
    const afterFirst = lines.length;
    expect(lines.join('\n')).toContain('heartbeat');
    expect(lines.join('\n')).toContain('idle');

    // Five more idle flushes must add nothing.
    for (let i = 0; i < 5; i++)
      await client.sendBatch([ev('heartbeat')], 'anon');
    expect(lines.length).toBe(afterFirst);
  });

  it('prints the tally when real activity resumes', async () => {
    const { client, lines } = makeClient();

    for (let i = 0; i < 4; i++)
      await client.sendBatch([ev('heartbeat')], 'anon');
    lines.length = 0;

    await client.sendBatch([ev('purchase', 'custom')], 'anon');
    const out = lines.join('\n');
    expect(out).toContain('heartbeat-only batch(es) sent while idle');
    expect(out).toContain('custom/purchase');
  });

  it('never suppresses a non-2xx, even mid-run', async () => {
    const { client, lines } = makeClient(500);

    await client.sendBatch([ev('heartbeat')], 'anon');
    lines.length = 0;
    await client.sendBatch([ev('heartbeat')], 'anon');

    expect(lines.join('\n')).toContain('500');
  });

  it('a batch mixing heartbeats with real events is never suppressed', async () => {
    const { client, lines } = makeClient();

    await client.sendBatch([ev('heartbeat')], 'anon');
    lines.length = 0;
    await client.sendBatch([ev('heartbeat'), ev('app_open', 'custom')], 'anon');

    expect(lines.join('\n')).toContain('custom/app_open');
  });
});
