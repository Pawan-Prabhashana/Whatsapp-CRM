/**
 * Time helpers for the job board.
 *
 * `daysSince` is the shared "whole days idle" primitive used by both the
 * relative-time label and the idle/attention logic (`lib/idle.ts`) — keeping
 * one definition means the notification thresholds can never drift from what
 * the board displays.
 */

const MS_PER_DAY = 1000 * 60 * 60 * 24;

/**
 * Whole days elapsed between `iso` and now (floored). Future timestamps and
 * clock skew clamp to 0. `now` is injectable for testing.
 */
export function daysSince(iso: string, now: Date = new Date()): number {
  const diffMs = now.getTime() - new Date(iso).getTime();
  if (diffMs < 0) return 0;
  return Math.floor(diffMs / MS_PER_DAY);
}

/**
 * Human "last activity" label, e.g.:
 *   - same day        → "today"
 *   - one day ago     → "1 day ago"
 *   - N days ago      → "N days ago"
 */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const days = daysSince(iso, now);

  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}
