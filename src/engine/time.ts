/**
 * Local-day arithmetic with an injectable time zone.
 *
 * Day buckets (fluency history, "days this week") follow the learner's local calendar. Tests
 * and servers pass an explicit IANA zone; the app uses the device's zone.
 */
import { DAY_MS, HOUR_MS } from './params';

export interface DayClock {
  readonly timeZone: string;
  /** Local calendar day of a timestamp, as YYYY-MM-DD. */
  day(ts: number): string;
  /** The instant (ms) at which the local day containing `ts` began. */
  startOf(ts: number): number;
  /** Whole-day number of a day key (days since 1970-01-01 as a calendar date). */
  index(day: string): number;
  /** Inverse of `index`. */
  keyOf(index: number): string;
  /** 0 = Monday … 6 = Sunday. */
  weekday(day: string): number;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function dayIndex(day: string): number {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  const d = Number(day.slice(8, 10));
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function dayKeyOf(index: number): string {
  const date = new Date(index * DAY_MS);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function weekdayOf(day: string): number {
  return (new Date(dayIndex(day) * DAY_MS).getUTCDay() + 6) % 7;
}

function deviceZone(): string {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Create a clock for a time zone (default: the device's). Lookups are cached per local day, so
 * folding a long event log costs one Intl call per distinct day, not per event.
 */
export function createDayClock(timeZone?: string): DayClock {
  let zone = timeZone ?? deviceZone();
  let formatter: Intl.DateTimeFormat | null = null;
  if (zone !== 'UTC') {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      zone = 'UTC';
      formatter = null;
    }
  }

  // Cache: the key is valid for ts in [lo, hi).
  let lo = 1;
  let hi = 0;
  let cached = '';

  function day(ts: number): string {
    if (!Number.isFinite(ts)) return '1970-01-01';
    if (ts >= lo && ts < hi) return cached;
    if (!formatter) {
      const idx = Math.floor(ts / DAY_MS);
      lo = idx * DAY_MS;
      hi = lo + DAY_MS;
      cached = dayKeyOf(idx);
      return cached;
    }
    let y = 1970;
    let m = 1;
    let d = 1;
    let h = 0;
    let mi = 0;
    let s = 0;
    for (const part of formatter.formatToParts(new Date(ts))) {
      const v = Number(part.value);
      if (part.type === 'year') y = v;
      else if (part.type === 'month') m = v;
      else if (part.type === 'day') d = v;
      else if (part.type === 'hour') h = v % 24;
      else if (part.type === 'minute') mi = v;
      else if (part.type === 'second') s = v;
    }
    const intoDay = h * HOUR_MS + mi * 60_000 + s * 1000 + (((ts % 1000) + 1000) % 1000);
    lo = ts - intoDay;
    // A local day is 23–25 hours long; 23 h is always safe, the last hour is simply recomputed.
    hi = lo + 23 * HOUR_MS;
    cached = `${y}-${pad(m)}-${pad(d)}`;
    return cached;
  }

  function startOf(ts: number): number {
    day(ts); // fills the cache: `lo` is the start of the local day containing ts
    return lo;
  }

  return { timeZone: zone, day, startOf, index: dayIndex, keyOf: dayKeyOf, weekday: weekdayOf };
}
