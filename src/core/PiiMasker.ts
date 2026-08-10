/**
 * PiiMasker — replaces values of property keys matching configured patterns
 * with `[redacted]` before send. Runs at track-time, NOT at queue-read time
 * (so debugging the queue shows the masked data; never the raw).
 *
 * - Default rules from constants.ts cover email, phone, *_token, password,
 *   ssn, credit card, cvv, auth, api_key.
 * - Custom rules can be regex or string (string = case-insensitive substring).
 * - Recurses into nested objects but not arrays-of-objects (avoid pathological
 *   nesting). Arrays of primitives are passed through unchanged.
 */

import { DEFAULT_PII_KEYS, REDACTED } from '../utils/constants';

export class PiiMasker {
  private readonly rules: RegExp[];

  constructor(extra: (RegExp | string)[] = []) {
    this.rules = [
      ...DEFAULT_PII_KEYS,
      ...extra.map((r) => (typeof r === 'string' ? new RegExp(r, 'i') : r)),
    ];
  }

  /**
   * Returns a new object with PII values redacted. Does not mutate input.
   */
  mask(
    obj: Record<string, unknown> | undefined
  ): Record<string, unknown> | undefined {
    if (!obj) return obj;
    return this.maskObject(obj);
  }

  private maskObject(input: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      if (this.matches(key)) {
        out[key] = REDACTED;
        continue;
      }
      if (Array.isArray(value)) {
        // Recurse only into object elements; leave primitive arrays alone.
        out[key] = value.map((item) =>
          item && typeof item === 'object' && !Array.isArray(item)
            ? this.maskObject(item as Record<string, unknown>)
            : item
        );
      } else if (value && typeof value === 'object') {
        out[key] = this.maskObject(value as Record<string, unknown>);
      } else {
        out[key] = value;
      }
    }
    return out;
  }

  private matches(key: string): boolean {
    return this.rules.some((r) => r.test(key));
  }
}
