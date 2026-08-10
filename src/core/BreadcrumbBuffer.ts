/**
 * BreadcrumbBuffer — fixed-size rolling buffer of the last N breadcrumbs.
 *
 * Every event the SDK observes (track, screen, tap, network, navigation,
 * error) leaves a breadcrumb. When an error fires the buffer is attached
 * to the error event's `breadcrumbs[]` so the dashboard can reconstruct
 * "what was the user doing when this broke?"
 *
 * Memory only — discarded on cold start. The contract calls for 50 by
 * default, configurable via remote config.
 */

import { ulid } from '../utils/ulid';
import { isoNow } from '../utils/time';
import type { Breadcrumb } from '../types';

export class BreadcrumbBuffer {
  private buffer: Breadcrumb[] = [];

  constructor(private maxSize: number) {}

  add(input: Omit<Breadcrumb, 'id' | 'timestamp'>): void {
    const crumb: Breadcrumb = {
      id: ulid(),
      timestamp: isoNow(),
      ...input,
    };
    this.buffer.push(crumb);
    if (this.buffer.length > this.maxSize) {
      this.buffer.splice(0, this.buffer.length - this.maxSize);
    }
  }

  /**
   * Snapshot of the current buffer (oldest first).
   */
  snapshot(): Breadcrumb[] {
    return [...this.buffer];
  }

  clear(): void {
    this.buffer = [];
  }

  setMaxSize(size: number): void {
    this.maxSize = size;
    if (this.buffer.length > size) {
      this.buffer.splice(0, this.buffer.length - size);
    }
  }
}
