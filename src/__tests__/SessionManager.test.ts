import {
  SessionManager,
  clearSessionStorage,
  type SessionEvent,
} from '../core/SessionManager';
import { Logger } from '../core/Logger';
import { setString } from '../core/Storage';
import { STORAGE_KEYS } from '../utils/constants';

const logger = new Logger(false);
// Large heartbeat interval so the timer never fires mid-test.
const opts = { sessionTimeoutMinutes: 5, heartbeatIntervalMs: 10 * 60 * 1000 };

function collector() {
  const events: SessionEvent[] = [];
  return { events, listener: (e: SessionEvent) => events.push(e) };
}

describe('SessionManager', () => {
  beforeEach(async () => {
    await clearSessionStorage();
  });

  it('starts a brand-new session on a fresh install', async () => {
    const { events, listener } = collector();
    const sm = new SessionManager(opts, listener, logger);
    await sm.start(true);
    sm.stop();

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: 'session_start',
      isResumed: false,
      isNewUser: true,
    });
  });

  it('resumes the stored session when within the timeout window', async () => {
    await setString(STORAGE_KEYS.sessionId, 'sess-resume');
    await setString(STORAGE_KEYS.lastHeartbeatAt, String(Date.now()));

    const { events, listener } = collector();
    const sm = new SessionManager(opts, listener, logger);
    await sm.start(false);
    sm.stop();

    expect(events[0]).toMatchObject({
      kind: 'session_start',
      sessionId: 'sess-resume',
      isResumed: true,
    });
  });

  it('starts a new session when the stored one has timed out', async () => {
    await setString(STORAGE_KEYS.sessionId, 'sess-stale');
    // 10 minutes ago — beyond the 5-minute timeout.
    await setString(
      STORAGE_KEYS.lastHeartbeatAt,
      String(Date.now() - 10 * 60 * 1000)
    );

    const { events, listener } = collector();
    const sm = new SessionManager(opts, listener, logger);
    await sm.start(false);
    sm.stop();

    expect(events[0]).toMatchObject({
      kind: 'session_start',
      isResumed: false,
    });
    expect((events[0] as { sessionId: string }).sessionId).not.toBe(
      'sess-stale'
    );
  });

  it('throws if currentSessionId() is read before start()', () => {
    const { listener } = collector();
    const sm = new SessionManager(opts, listener, logger);
    expect(() => sm.currentSessionId()).toThrow();
  });

  it('startNewSession() rotates the id and emits a fresh start', async () => {
    const { events, listener } = collector();
    const sm = new SessionManager(opts, listener, logger);
    await sm.start(false);
    const first = sm.currentSessionId();

    const second = await sm.startNewSession(false);
    sm.stop();

    expect(second).not.toBe(first);
    expect(sm.currentSessionId()).toBe(second);
    expect(events.filter((e) => e.kind === 'session_start')).toHaveLength(2);
  });
});
