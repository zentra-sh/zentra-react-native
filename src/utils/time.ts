/**
 * Time helpers. Used for event timestamps + clock-skew correction.
 */

export function isoNow(): string {
  return new Date().toISOString();
}

export function getTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getLocale(): string {
  try {
    // Intl.DateTimeFormat().resolvedOptions().locale exists on modern engines
    const opts = Intl.DateTimeFormat().resolvedOptions();
    return (opts as { locale?: string }).locale || 'en-US';
  } catch {
    return 'en-US';
  }
}
