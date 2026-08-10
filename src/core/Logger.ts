/**
 * Minimal logger. All output gated by `debug` flag.
 * Tag every line with `[Analytics]` so it's filterable in Metro.
 */

export class Logger {
  constructor(private readonly debug: boolean) {}

  log(...args: unknown[]): void {
    if (this.debug) {
      console.log('[Analytics]', ...args);
    }
  }

  warn(...args: unknown[]): void {
    // Warnings always show — they signal misconfiguration the dev wants to see.

    console.warn('[Analytics]', ...args);
  }

  error(...args: unknown[]): void {
    console.error('[Analytics]', ...args);
  }
}
