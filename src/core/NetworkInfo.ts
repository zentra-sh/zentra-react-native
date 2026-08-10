/**
 * NetworkInfo — fills the `network` context block and surfaces connectivity
 * changes, using `@react-native-community/netinfo` IF it's installed.
 *
 * NetInfo is an OPTIONAL peer dependency: we lazy-require it so the SDK works
 * without it (network stays `unknown`, exactly as before). When present, the
 * device's real connection type/generation flows into every event's context.
 */

import type { NetworkContext } from '../types';
import type { Logger } from './Logger';

const UNKNOWN: NetworkContext = { type: 'unknown', cellular_generation: null };

export class NetworkInfo {
  private snapshot: NetworkContext = { ...UNKNOWN };
  private unsub: (() => void) | null = null;

  constructor(private readonly logger: Logger) {}

  /** Last-known network state (synchronous; `unknown` until NetInfo reports). */
  current(): NetworkContext {
    return { ...this.snapshot };
  }

  /**
   * Subscribe to connectivity. `onChange(state, isInitial)` fires once on the
   * first reading (isInitial=true) and again only on real changes. Returns
   * true if NetInfo was available.
   */
  start(
    onChange: (state: NetworkContext, isInitial: boolean) => void
  ): boolean {
    let NetInfo: any;
    try {
      const mod = require('@react-native-community/netinfo');
      NetInfo = mod?.default ?? mod;
    } catch {
      this.logger.log(
        'NetInfo not installed — network context stays "unknown"'
      );
      return false;
    }
    if (typeof NetInfo?.addEventListener !== 'function') return false;

    let primed = false;
    this.unsub = NetInfo.addEventListener((state: unknown) => {
      const next = this.map(state);
      const changed =
        next.type !== this.snapshot.type ||
        next.cellular_generation !== this.snapshot.cellular_generation;
      this.snapshot = next;
      if (!primed) {
        primed = true;
        onChange({ ...next }, true);
      } else if (changed) {
        onChange({ ...next }, false);
      }
    });
    return true;
  }

  stop(): void {
    try {
      this.unsub?.();
    } catch {
      /* ignore */
    }
    this.unsub = null;
  }

  private map(state: unknown): NetworkContext {
    const s = (state ?? {}) as {
      type?: string;
      details?: { cellularGeneration?: string };
    };
    const t = String(s.type ?? 'unknown');
    const type: NetworkContext['type'] =
      t === 'wifi'
        ? 'wifi'
        : t === 'cellular'
          ? 'cellular'
          : t === 'ethernet'
            ? 'ethernet'
            : t === 'none'
              ? 'none'
              : 'unknown';
    let gen: NetworkContext['cellular_generation'] = null;
    if (type === 'cellular') {
      const g = String(s.details?.cellularGeneration ?? '').toLowerCase();
      gen =
        g === '5g'
          ? '5g'
          : g === '4g'
            ? '4g'
            : g === '3g'
              ? '3g'
              : g === '2g'
                ? '2g'
                : null;
    }
    return { type, cellular_generation: gen };
  }
}
