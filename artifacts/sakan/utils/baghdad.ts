/**
 * Times are stored as exact moments (UTC) and SHOWN in Asia/Baghdad (UTC+3, no daylight saving), whatever the
 * phone's own time zone is. We add the 3 hours by hand instead of relying on Intl, which not every phone supports.
 */
const OFFSET_MS = 3 * 3600_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number) => String(n).padStart(2, '0');

function shifted(iso: string) {
  return new Date(new Date(iso).getTime() + OFFSET_MS);
}

/** "2026-12-14" — the Baghdad calendar day of a moment. */
export function dayKey(iso: string): string {
  const d = shifted(iso);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
}

/** "15:30" */
export function timeLabel(iso: string): string {
  const d = shifted(iso);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** "Mon 14 Dec" from "2026-12-14" (no time zone maths: it is just a calendar date). */
export function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return `${DAYS[date.getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/** "Mon 14 Dec · 15:30" */
export function dateTimeLabel(iso: string): string {
  return `${dayLabel(dayKey(iso))} · ${timeLabel(iso)}`;
}

/** Today's date in Baghdad as "YYYY-MM-DD". */
export function todayKey(): string {
  return dayKey(new Date().toISOString());
}

/** Adds days to a "YYYY-MM-DD" date. */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;
}
