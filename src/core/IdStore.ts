/**
 * IdStore — persists identity (anonymous_id, install_id, user_id, consent)
 * and exposes a synchronous accessor after warmup().
 *
 * Identity must survive app upgrades. Anonymous_id is cleared only on
 * reset() or uninstall. install_id is generated on first launch ever.
 */

import { uuidv4 } from '../utils/uuid';
import { isoNow } from '../utils/time';
import { STORAGE_KEYS } from '../utils/constants';
import { getJson, getString, setJson, setString, removeKeys } from './Storage';
import type { ConsentState } from '../types';

interface Identity {
  anonymousId: string;
  installId: string;
  firstSeenAt: string;
  userId: string | null;
  isNewInstall: boolean; // true only on the very first ever launch
}

export class IdStore {
  private identity: Identity | null = null;
  private consent: ConsentState = { analytics: true, replay: true };
  private userProperties: Record<string, unknown> = {};

  /**
   * Load identity from storage. If anonymous_id / install_id don't exist
   * yet, generate them. Run once on init() before anything else.
   */
  async warmup(consentRequired: boolean): Promise<Identity> {
    let anonymousId = await getString(STORAGE_KEYS.anonymousId);
    let installId = await getString(STORAGE_KEYS.installId);
    let firstSeenAt = await getString(STORAGE_KEYS.firstSeenAt);
    const userId = await getString(STORAGE_KEYS.userId);
    const storedProps = await getJson<Record<string, unknown>>(
      STORAGE_KEYS.userProperties
    );
    const storedConsent = await getJson<ConsentState>(
      STORAGE_KEYS.consentState
    );

    let isNewInstall = false;
    if (!installId) {
      installId = uuidv4();
      await setString(STORAGE_KEYS.installId, installId);
      isNewInstall = true;
    }
    if (!firstSeenAt) {
      firstSeenAt = isoNow();
      await setString(STORAGE_KEYS.firstSeenAt, firstSeenAt);
    }
    if (!anonymousId) {
      anonymousId = uuidv4();
      await setString(STORAGE_KEYS.anonymousId, anonymousId);
    }
    if (storedProps) this.userProperties = storedProps;

    // Default consent state per config. If consent is required and nothing
    // was stored, default to all-off until setConsent(true) is called.
    if (storedConsent) {
      this.consent = storedConsent;
    } else if (consentRequired) {
      this.consent = { analytics: false, replay: false };
    }

    this.identity = {
      anonymousId,
      installId,
      firstSeenAt,
      userId,
      isNewInstall,
    };
    return this.identity;
  }

  // ─── Synchronous accessors (post-warmup) ────────────────────────────────

  get anonymousId(): string {
    return this.assert().anonymousId;
  }

  get installId(): string {
    return this.assert().installId;
  }

  get firstSeenAt(): string {
    return this.assert().firstSeenAt;
  }

  get userId(): string | null {
    return this.assert().userId;
  }

  get isNewInstall(): boolean {
    return this.assert().isNewInstall;
  }

  get consentState(): ConsentState {
    return { ...this.consent };
  }

  get currentUserProperties(): Record<string, unknown> {
    return { ...this.userProperties };
  }

  hasConsent(scope: 'analytics' | 'replay'): boolean {
    return this.consent[scope];
  }

  // ─── Mutations ──────────────────────────────────────────────────────────

  async setUserId(userId: string): Promise<void> {
    const id = this.assert();
    id.userId = userId;
    await setString(STORAGE_KEYS.userId, userId);
  }

  async mergeUserProperties(
    properties: Record<string, unknown>
  ): Promise<void> {
    this.userProperties = { ...this.userProperties, ...properties };
    await setJson(STORAGE_KEYS.userProperties, this.userProperties);
  }

  async setConsent(
    scope: 'analytics' | 'replay' | 'all',
    granted: boolean
  ): Promise<void> {
    if (scope === 'all') {
      this.consent = { analytics: granted, replay: granted };
    } else {
      this.consent = { ...this.consent, [scope]: granted };
    }
    await setJson(STORAGE_KEYS.consentState, this.consent);
  }

  /**
   * Wipe identity. Generates a new anonymous_id and install_id, clears
   * user_id and user properties. The previous anonymous_id is returned so
   * the reset event can carry it.
   */
  async reset(): Promise<{ previousAnonymousId: string }> {
    const id = this.assert();
    const previous = id.anonymousId;

    const newAnon = uuidv4();
    const newInstall = uuidv4();
    const now = isoNow();

    this.userProperties = {};

    await removeKeys([
      STORAGE_KEYS.userId,
      STORAGE_KEYS.userProperties,
      STORAGE_KEYS.sessionId,
      STORAGE_KEYS.lastHeartbeatAt,
    ]);
    await setString(STORAGE_KEYS.anonymousId, newAnon);
    await setString(STORAGE_KEYS.installId, newInstall);
    await setString(STORAGE_KEYS.firstSeenAt, now);

    this.identity = {
      anonymousId: newAnon,
      installId: newInstall,
      firstSeenAt: now,
      userId: null,
      isNewInstall: true,
    };

    return { previousAnonymousId: previous };
  }

  private assert(): Identity {
    if (!this.identity) {
      throw new Error('[Analytics] IdStore accessed before warmup()');
    }
    return this.identity;
  }
}
