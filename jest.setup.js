/* global beforeEach, afterEach, jest */
/*
 * Global test setup.
 *
 * Stubs `fetch` for the whole suite. Without this, tests that exercise
 * Batcher.flush() reach the REAL ingest endpoint: on CI the connection times
 * out after 10s, the Batcher schedules retry timers, and the leaked handles
 * stopped Jest exiting at all — the job passed every test in ~4s and then hung
 * until GitHub's 6-hour timeout killed it (reported as "cancelled", which read
 * like a mystery for days).
 *
 * A unit suite should never touch the network. Individual tests can still
 * override the behaviour with `global.fetch.mockResolvedValueOnce(...)`.
 */

const okResponse = () => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  headers: { get: () => null },
  json: async () => ({}),
  text: async () => '',
});

beforeEach(() => {
  global.fetch = jest.fn(() => Promise.resolve(okResponse()));
});

/*
 * Tear down any live SDK instance between tests.
 *
 * Batcher, ConfigService and SessionManager each hold a setInterval. Left
 * running they keep the Jest worker alive after the last assertion, which is
 * what produces "a worker process has failed to exit gracefully". shutdown()
 * clears all three.
 *
 * Wrapped defensively: getInstance() throws when nothing was initialised,
 * which is the normal case for most of these tests.
 */
afterEach(async () => {
  try {
    // Required lazily so importing this setup file never pulls in the SDK for
    // suites that don't touch it.
    const mod = require('./src/Analytics');
    const Analytics = mod.default ?? mod.Analytics;
    if (Analytics && typeof Analytics.getInstance === 'function') {
      const instance = Analytics.getInstance();
      if (instance && typeof instance.shutdown === 'function') {
        await instance.shutdown();
      }
    }
  } catch {
    /* nothing initialised in this test — expected */
  }
});
