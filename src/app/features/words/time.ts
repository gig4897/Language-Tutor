/** Plain relative times for the learner's history with a word. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "just now", "5 minutes ago", "yesterday", "3 weeks ago". */
export function timeAgo(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  if (diff < 2 * MINUTE) return 'just now';
  if (diff < HOUR) return `${plural(Math.round(diff / MINUTE), 'minute')} ago`;
  if (diff < DAY) return `${plural(Math.round(diff / HOUR), 'hour')} ago`;
  const days = Math.round(diff / DAY);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  return `${plural(Math.round(days / 365), 'year')} ago`;
}

/** "now", "in 20 minutes", "tomorrow", "in 3 weeks". */
export function timeUntil(ts: number, now: number): string {
  const diff = ts - now;
  if (diff <= 0) return 'now';
  if (diff < HOUR) return `in ${plural(Math.max(1, Math.round(diff / MINUTE)), 'minute')}`;
  if (diff < DAY) return `in ${plural(Math.round(diff / HOUR), 'hour')}`;
  const days = Math.round(diff / DAY);
  if (days === 1) return 'tomorrow';
  if (days < 14) return `in ${days} days`;
  if (days < 60) return `in ${Math.round(days / 7)} weeks`;
  if (days < 365) return `in ${Math.round(days / 30)} months`;
  return `in ${plural(Math.round(days / 365), 'year')}`;
}

/** "once", "twice", "5 times". */
export function times(n: number): string {
  return n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
}
