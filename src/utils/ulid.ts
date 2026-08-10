/**
 * ULID — Universally Unique Lexicographically Sortable Identifier.
 * 128 bits, Crockford base-32 encoded, 26 chars total.
 * First 10 chars = 48-bit timestamp (ms), last 16 = 80-bit randomness.
 *
 * No external dep — tiny implementation. ~30 LOC.
 */

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base-32
const ENCODING_LEN = ENCODING.length;
const TIME_LEN = 10;
const RANDOM_LEN = 16;

function encodeTime(now: number, len: number): string {
  let out = '';
  let n = now;
  for (let i = len - 1; i >= 0; i--) {
    const mod = n % ENCODING_LEN;
    out = ENCODING.charAt(mod) + out;
    n = (n - mod) / ENCODING_LEN;
  }
  return out;
}

function encodeRandom(len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    const rand = Math.floor(Math.random() * ENCODING_LEN);
    out += ENCODING.charAt(rand);
  }
  return out;
}

/**
 * Generate a new ULID. Monotonic within the same millisecond is NOT
 * guaranteed (we don't track last-emitted) — fine for event IDs.
 */
export function ulid(now: number = Date.now()): string {
  return encodeTime(now, TIME_LEN) + encodeRandom(RANDOM_LEN);
}
