/**
 * SessionManager — owns the session_id lifecycle.
 *
 * Rules (SDK_CONTRACT §6):
 *  - On cold start: start a new session UNLESS the last heartbeat was within
 *    `sessionTimeoutMinutes` (default 5min), in which case resume the same id.
 *  - While foreground: emit a heartbeat every `heartbeatIntervalMs` (30s).
 *  - On app_background: emit best-effort `app_background`, stop heartbeats.
 *  - On app_foreground: if still within timeout, resume; else start new session.
 *  - Session_end is NOT authoritatively emitted by the SDK — backend
 *    session-closer is the source of truth.
 */

import { AppState, type AppStateStatus } from 'react-native';
import { STORAGE_KEYS } from '../utils/constants';
import { uuidv4 } from '../utils/uuid';
import { getString, setString, removeKey } from './Storage';
import type { Logger } from './Logger';

export type SessionEvent =
  | {
      kind: 'session_start';
      sessionId: string;
      isResumed: boolean;
      isNewUser: boolean;
    }
  | { kind: 'heartbeat'; sessionId: string; uptimeMs: number }
  | { kind: 'app_foreground'; sessionId: string }
  | { kind: 'app_background'; sessionId: string };

export type SessionListener = (event: SessionEvent) => void;

export interface SessionManagerOptions {
  sessionTimeoutMinutes: number;
  heartbeatIntervalMs: number;
}

export class SessionManager {
  private sessionId: string | null = null;
  private sessionStartedAt: number = 0;
  private lastHeartbeatAt: number = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private appStateSubscription: { remove: () => void } | null = null;
  private isForeground = true;
  private isFirstStart = true; // for is_new_user signal

  constructor(
    private readonly options: SessionManagerOptions,
    private readonly listener: SessionListener,
    private readonly logger: Logger
  ) {}

  /**
   * Initialise — call after IdStore.warmup().
   * Emits session_start (resumed=true OR resumed=false) synchronously through
   * the listener.
   */
  async start(isNewInstall: boolean): Promise<void> {
    const storedSessionId = await getString(STORAGE_KEYS.sessionId);
    const storedHbStr = await getString(STORAGE_KEYS.lastHeartbeatAt);
    const storedHb = storedHbStr ? Number(storedHbStr) : 0;
    const now = Date.now();
    const timeoutMs = this.options.sessionTimeoutMinutes * 60 * 1000;

    const canResume =
      !!storedSessionId &&
      Number.isFinite(storedHb) &&
      now - storedHb < timeoutMs;

    if (canResume) {
      this.sessionId = storedSessionId!;
      this.sessionStartedAt = storedHb; // approximation
      this.logger.log(`Resuming session ${this.sessionId}`);
      this.emit({
        kind: 'session_start',
        sessionId: this.sessionId,
        isResumed: true,
        isNewUser: false,
      });
    } else {
      await this.newSession(isNewInstall);
    }

    this.attachAppStateListener();
    this.startHeartbeat();
  }

  stop(): void {
    this.stopHeartbeat();
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;
  }

  /**
   * Force a fresh session — called by Analytics.reset().
   */
  async startNewSession(isNewUser = false): Promise<string> {
    return this.newSession(isNewUser);
  }

  currentSessionId(): string {
    if (!this.sessionId) {
      throw new Error('[Analytics] SessionManager not started');
    }
    return this.sessionId;
  }

  /**
   * Bump last-activity. Called whenever an event flows through so the
   * resume window is anchored on real user activity, not only heartbeats.
   */
  async touch(): Promise<void> {
    this.lastHeartbeatAt = Date.now();
    await setString(STORAGE_KEYS.lastHeartbeatAt, String(this.lastHeartbeatAt));
  }

  // ─── Internals ──────────────────────────────────────────────────────────

  private async newSession(isNewUser: boolean): Promise<string> {
    const newId = uuidv4();
    this.sessionId = newId;
    this.sessionStartedAt = Date.now();
    this.lastHeartbeatAt = this.sessionStartedAt;
    await setString(STORAGE_KEYS.sessionId, newId);
    await setString(STORAGE_KEYS.lastHeartbeatAt, String(this.lastHeartbeatAt));
    this.logger.log(`New session ${newId}`);
    this.emit({
      kind: 'session_start',
      sessionId: newId,
      isResumed: false,
      isNewUser: isNewUser && this.isFirstStart,
    });
    this.isFirstStart = false;
    return newId;
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      void this.emitHeartbeat();
    }, this.options.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private async emitHeartbeat(): Promise<void> {
    if (!this.isForeground || !this.sessionId) return;
    this.lastHeartbeatAt = Date.now();
    await setString(STORAGE_KEYS.lastHeartbeatAt, String(this.lastHeartbeatAt));
    this.emit({
      kind: 'heartbeat',
      sessionId: this.sessionId,
      uptimeMs: this.lastHeartbeatAt - this.sessionStartedAt,
    });
  }

  private attachAppStateListener(): void {
    this.appStateSubscription = AppState.addEventListener(
      'change',
      (next: AppStateStatus) => void this.handleAppState(next)
    );
  }

  private async handleAppState(next: AppStateStatus): Promise<void> {
    if (next === 'active' && !this.isForeground) {
      this.isForeground = true;
      // Decide: resume or new session?
      const now = Date.now();
      const timeoutMs = this.options.sessionTimeoutMinutes * 60 * 1000;
      if (now - this.lastHeartbeatAt >= timeoutMs) {
        await this.newSession(false);
      } else if (this.sessionId) {
        this.emit({ kind: 'app_foreground', sessionId: this.sessionId });
      }
      this.startHeartbeat();
    } else if (next === 'background' || next === 'inactive') {
      if (!this.isForeground) return; // already handled
      this.isForeground = false;
      this.stopHeartbeat();
      if (this.sessionId) {
        this.emit({ kind: 'app_background', sessionId: this.sessionId });
      }
    }
  }

  private emit(event: SessionEvent): void {
    try {
      this.listener(event);
    } catch (err) {
      this.logger.error('Session listener threw:', err);
    }
  }
}

/**
 * Clear session storage (used by reset()).
 */
export async function clearSessionStorage(): Promise<void> {
  await removeKey(STORAGE_KEYS.sessionId);
  await removeKey(STORAGE_KEYS.lastHeartbeatAt);
}
