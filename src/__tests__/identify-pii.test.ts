/**
 * identify() traits must survive PII masking.
 *
 * The default masker redacts /email/i and recurses into nested objects, so it
 * reached `traits.email` and put the literal '[redacted]' on the wire. The
 * worker reads traits.email and writes it to analytics_visitors — so every
 * visitor's email became '[redacted]'. identify() is the one call where PII is
 * the payload, not an accident.
 *
 * The breadcrumb copy must STILL be masked: breadcrumbs ship with the next
 * error report, and an email has no business riding along in a stack trace.
 */
import { Analytics } from '../Analytics';
import { analytics } from '../api';

type Batch = { events: Array<Record<string, any>> };

describe('identify() PII handling', () => {
  let sent: Batch[];
  let fetchSpy: jest.SpyInstance;

  beforeEach(async () => {
    Analytics._reset();
    sent = [];
    fetchSpy = jest
      .spyOn(global, 'fetch' as never)
      .mockImplementation((async (_url: string, init: any) => {
        if (init?.body) {
          try {
            sent.push(JSON.parse(init.body));
          } catch {
            /* non-JSON body — not a batch */
          }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({}),
          text: async () => '{}',
        };
      }) as never);
    await Analytics.init({ apiKey: 'pk_test_identify' });
  });

  afterEach(() => fetchSpy.mockRestore());

  const identifyEvent = () =>
    sent.flatMap((b) => b.events ?? []).find((e) => e.event === 'identify');

  it('puts the REAL email on the wire, not [redacted]', async () => {
    await analytics.identify('u1', { email: 'real@user.com', plan: 'pro' });
    await analytics.flush();

    const ev = identifyEvent();
    expect(ev).toBeDefined();
    expect(ev!.properties.traits.email).toBe('real@user.com');
    expect(ev!.properties.traits.plan).toBe('pro');
  });

  it('still masks email in a normal track() event', async () => {
    await analytics.track('signup', { email: 'real@user.com' });
    await analytics.flush();

    const ev = sent.flatMap((b) => b.events ?? []).find((e) => e.event === 'signup');
    expect(ev).toBeDefined();
    expect(ev!.properties.email).toBe('[redacted]');
  });
});
