/**
 * UUID v4 generator. Used for anonymous_id, session_id, install_id,
 * idempotency keys. No external dep.
 */

export function uuidv4(): string {
  // RFC 4122 v4 — 8-4-4-4-12 hex, with version=4 nibble and variant=10xx nibble.
  // Math.random is fine for our purposes (not cryptographic). Native modules
  // can override later if we need crypto-strong IDs (we don't, for analytics).
  const bytes = new Array<number>(16);
  for (let i = 0; i < 16; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10xx

  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  return (
    hex.slice(0, 8) +
    '-' +
    hex.slice(8, 12) +
    '-' +
    hex.slice(12, 16) +
    '-' +
    hex.slice(16, 20) +
    '-' +
    hex.slice(20, 32)
  );
}
