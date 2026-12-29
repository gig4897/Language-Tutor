import { describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS } from './params';
import { createDayClock, dayIndex, dayKeyOf, weekdayOf } from './time';

describe('day clock', () => {
  it('buckets by local calendar day in the given zone', () => {
    const ts = Date.UTC(2026, 2, 14, 22, 30); // 14 March 2026, 22:30 UTC
    expect(createDayClock('UTC').day(ts)).toBe('2026-03-14');
    expect(createDayClock('Asia/Dhaka').day(ts)).toBe('2026-03-15'); // +06:00
    expect(createDayClock('Asia/Kolkata').day(ts)).toBe('2026-03-15'); // +05:30
    expect(createDayClock('America/Sao_Paulo').day(ts)).toBe('2026-03-14'); // −03:00
    expect(createDayClock('Pacific/Honolulu').day(ts)).toBe('2026-03-14');
  });

  it('handles daylight-saving changes (23- and 25-hour days)', () => {
    const paris = createDayClock('Europe/Paris');
    // 29 March 2026 is 23 hours long in Paris: it starts at 23:00 UTC on the 28th and ends at 22:00 UTC on the 29th.
    expect(paris.day(Date.UTC(2026, 2, 28, 22, 59))).toBe('2026-03-28');
    expect(paris.day(Date.UTC(2026, 2, 28, 23, 0))).toBe('2026-03-29');
    expect(paris.day(Date.UTC(2026, 2, 29, 21, 59))).toBe('2026-03-29');
    expect(paris.day(Date.UTC(2026, 2, 29, 22, 0))).toBe('2026-03-30');
    // 25 October 2026 is 25 hours long: from 22:00 UTC on the 24th to 23:00 UTC on the 25th.
    expect(paris.day(Date.UTC(2026, 9, 24, 21, 59))).toBe('2026-10-24');
    expect(paris.day(Date.UTC(2026, 9, 24, 22, 0))).toBe('2026-10-25');
    expect(paris.day(Date.UTC(2026, 9, 25, 22, 59))).toBe('2026-10-25');
    expect(paris.day(Date.UTC(2026, 9, 25, 23, 0))).toBe('2026-10-26');
  });

  it('agrees with a fresh lookup for every hour across a year (the per-day cache never goes stale)', () => {
    for (const zone of ['America/New_York', 'Australia/Lord_Howe', 'Asia/Kathmandu']) {
      const cached = createDayClock(zone);
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const start = Date.UTC(2026, 0, 1);
      for (let h = 0; h < 366 * 24; h += 1) {
        const ts = start + h * HOUR_MS + 17 * 60_000;
        expect(cached.day(ts)).toBe(formatter.format(new Date(ts)));
      }
    }
  });

  it('is correct when timestamps arrive out of order', () => {
    const clock = createDayClock('Asia/Tokyo');
    const a = Date.UTC(2026, 5, 1, 16); // 2 June 01:00 in Tokyo
    const b = Date.UTC(2026, 5, 1, 14); // 1 June 23:00
    expect(clock.day(a)).toBe('2026-06-02');
    expect(clock.day(b)).toBe('2026-06-01');
    expect(clock.day(a)).toBe('2026-06-02');
  });

  it('falls back to UTC for an unknown zone and defaults to the device zone', () => {
    const odd = createDayClock('Mars/Olympus_Mons');
    expect(odd.timeZone).toBe('UTC');
    expect(odd.day(Date.UTC(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(createDayClock().timeZone).toBe(
      new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    );
  });

  it('converts between day keys, day numbers and weekdays', () => {
    expect(dayKeyOf(dayIndex('2026-01-05'))).toBe('2026-01-05');
    expect(dayIndex('2026-01-06') - dayIndex('2026-01-05')).toBe(1);
    expect(dayIndex('2026-03-01') - dayIndex('2026-02-28')).toBe(1);
    expect(dayIndex('2028-03-01') - dayIndex('2028-02-28')).toBe(2); // leap year
    expect(dayIndex('1970-01-01')).toBe(0);
    expect(weekdayOf('2026-01-05')).toBe(0); // Monday
    expect(weekdayOf('2026-01-11')).toBe(6); // Sunday
    expect(dayKeyOf(Math.floor(Date.UTC(2026, 11, 31) / DAY_MS))).toBe('2026-12-31');
  });
});
