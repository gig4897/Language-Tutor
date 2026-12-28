import { describe, expect, it } from 'vitest';
import type { AbilityEstimate, FluencyPoint, FluencySummary, ItemState, LearnerState, LexEntry } from '@/contracts';
import { availableRanges, defaultRange, hoursAhead, measureNote, nextLevelOf, peakOf, periodRows, returnAfter, skillRows, sliceRange, studyTime, unmeasuredStretches, wordSummary } from './derive';

const DAY = 86_400_000;
const START = Date.UTC(2026, 8, 7); // a Monday

/** One point a day; `study(i)` says whether day i was studied, `score(i)` the estimate. */
function history(days: number, score: (i: number) => number, study?: (i: number) => boolean): FluencyPoint[] {
  return Array.from({ length: days }, (_, i) => {
    const value = score(i);
    const point: FluencyPoint = { day: new Date(START + i * DAY).toISOString().slice(0, 10), score: value, lo: value - 10, hi: value + 10 };
    if (study) point.studyMs = study(i) ? 1_200_000 : 0;
    return point;
  });
}

/**
 * As the engine reports it: `scored(i)` says whether the learner was scored on day i. On any
 * other day the estimate is the day before's, whatever `score(i)` would have been.
 */
function measuredHistory(days: number, score: (i: number) => number, scored: (i: number) => boolean): FluencyPoint[] {
  let carried = score(0);
  return Array.from({ length: days }, (_, i) => {
    const measured = scored(i);
    const value = measured ? score(i) : carried;
    carried = value;
    return { day: new Date(START + i * DAY).toISOString().slice(0, 10), score: value, lo: value - 10, hi: value + 10, studyMs: measured ? 1_200_000 : 0, measured };
  });
}

describe('ranges', () => {
  it('offers only the ranges shorter than the history, and opens on a sensible one', () => {
    expect(availableRanges(history(20, () => 50))).toEqual(['all']);
    expect(availableRanges(history(60, () => 50))).toEqual(['1m', 'all']);
    expect(availableRanges(history(200, () => 50))).toEqual(['1m', '3m', 'all']);
    expect(availableRanges(history(500, () => 50))).toEqual(['1m', '3m', '1y', 'all']);
    expect(defaultRange(history(60, () => 50))).toBe('all');
    expect(defaultRange(history(200, () => 50))).toBe('3m');
  });

  it('slices by calendar days counted back from the latest point', () => {
    const all = history(200, (i) => i);
    expect(sliceRange(all, '1m')).toHaveLength(31);
    expect(sliceRange(all, '1m').at(-1)).toBe(all.at(-1));
    expect(sliceRange(all, '3m')).toHaveLength(92);
    expect(sliceRange(all, 'all')).toHaveLength(200);
  });
});

describe('days not measured', () => {
  it('finds runs of days without a measurement, including one that is still going', () => {
    const points = measuredHistory(30, () => 50, (i) => !((i >= 5 && i <= 9) || i === 14 || i >= 26));
    expect(unmeasuredStretches(points)).toEqual([
      { from: 5, to: 9, days: 5 },
      { from: 26, to: 29, days: 4 },
    ]); // a single day off is not a stretch
  });

  it('reads older data, which only says whether there was study, the same way — and marks nothing when it says neither', () => {
    const points = history(30, () => 50, (i) => !(i >= 5 && i <= 9));
    expect(unmeasuredStretches(points)).toEqual([{ from: 5, to: 9, days: 5 }]);
    expect(unmeasuredStretches(history(30, () => 50))).toEqual([]);
  });

  it('says what the first answers back did to the estimate', () => {
    // 10 days scored, 20 not, then back: the first day's answers put it 8 lower.
    const points = measuredHistory(35, (i) => (i < 10 ? 100 + i : 101 + (i - 30)), (i) => i < 10 || i >= 30);
    const [gap] = unmeasuredStretches(points);
    expect(gap).toEqual({ from: 10, to: 29, days: 20 });
    expect(points.slice(10, 30).every((point) => point.score === 109)).toBe(true); // carried, to the digit
    expect(returnAfter(points, gap!)).toEqual({ day: points[30]!.day, change: -8, days: 20 });
    // Still away: nothing to say yet.
    expect(returnAfter(points.slice(0, 25), unmeasuredStretches(points.slice(0, 25))[0]!)).toBeNull();
  });
});

describe('the readable history', () => {
  it('lists weeks newest first, with the end estimate, the change and the days studied — a week not measured is not a fall', () => {
    // week 1 rises 100→106; week 2 without study carries 106; week 3 (partial) is scored lower on return, then climbs
    const points = measuredHistory(17, (i) => (i < 7 ? 100 + i : 99 + (i - 13) * 1.4), (i) => i < 7 || i >= 14);
    const rows = periodRows(points, 'week');
    expect(rows.map((row) => row.label)).toEqual(['21–23 Sept', '14–20 Sept', '7–13 Sept']);
    expect(rows.map((row) => Math.round(row.score))).toEqual([103, 106, 106]);
    expect(rows.map((row) => row.change)).toEqual([-3, 0, 6]);
    expect(rows.map((row) => row.daysStudied)).toEqual([3, 0, 7]);
    expect(rows.map((row) => row.daysMeasured)).toEqual([3, 0, 7]);
    expect(rows.map((row) => row.current)).toEqual([true, false, false]);
  });

  it('groups by month for long views and leaves days studied and measured out when they are not known', () => {
    const rows = periodRows(history(70, (i) => 100 + i), 'month');
    expect(rows.map((row) => row.label)).toEqual(['November 2026', 'October 2026', 'September 2026']);
    expect(rows.every((row) => row.daysStudied === null && row.daysMeasured === null)).toBe(true);
    expect(rows[0]!.change).toBe(Math.round(169) - Math.round(154));
  });
});

describe('score helpers', () => {
  it('next level and peak', () => {
    expect(nextLevelOf('pre-A1')).toBe('A1');
    expect(nextLevelOf('B2')).toBe('C1');
    expect(nextLevelOf('C2')).toBeNull();
    expect(peakOf(history(10, (i) => (i === 4 ? 150 : 100)))?.day).toBe('2026-09-11');
    expect(peakOf([])).toBeNull();
  });

  it('says something about measurement only when it means something — and never calls time away a loss', () => {
    const summary = (points: FluencyPoint[], patch: Partial<FluencySummary> = {}) => ({ history: points, score: points.at(-1)?.score ?? 0, ...patch }) as unknown as FluencySummary;
    const end = (points: FluencyPoint[]) => Date.parse(`${points.at(-1)!.day}T18:00:00Z`);

    // Studying and scored every day: nothing to say.
    const steady = measuredHistory(30, (i) => 100 + i, () => true);
    expect(measureNote(summary(steady, { lastMeasuredAt: end(steady) - 3_600_000 }), end(steady))).toBeNull();

    // Three weeks without a measurement, still going: the score has not moved; say it is not measured.
    const waiting = measuredHistory(31, (i) => 100 + i, (i) => i < 10);
    const lastScored = Date.parse(`${waiting[9]!.day}T10:00:00Z`);
    expect(waiting.at(-1)!.score).toBe(109);
    expect(measureNote(summary(waiting, { lastMeasuredAt: lastScored }), end(waiting))).toEqual({ kind: 'unmeasured', forMs: end(waiting) - lastScored });
    // … from the history alone when the summary does not carry the time
    expect(measureNote(summary(waiting), end(waiting))).toMatchObject({ kind: 'unmeasured' });
    // … but not for a few days off.
    const short = measuredHistory(14, (i) => 100 + i, (i) => i < 10);
    expect(measureNote(summary(short), end(short))).toBeNull();

    // Back after 20 days, scored lower: the fall is theirs to see, and it is since they came back.
    const lower = measuredHistory(35, (i) => (i < 10 ? 100 + i : 99 + (i - 30)), (i) => i < 10 || i >= 30);
    expect(measureNote(summary(lower, { lastMeasuredAt: end(lower) - 3_600_000 }), end(lower))).toEqual({ kind: 'returned', change: -6, days: 20, day: lower[30]!.day });
    // Back and scored as before: no move, said plainly.
    const same = measuredHistory(33, (i) => (i < 10 ? 100 + i : 109), (i) => i < 10 || i >= 30);
    expect(measureNote(summary(same, { lastMeasuredAt: end(same) - 3_600_000 }), end(same))).toMatchObject({ kind: 'returned', change: 0, days: 20 });
    // A fortnight after coming back the note has done its work.
    const settled = measuredHistory(50, (i) => (i < 10 ? 100 + i : 99 + (i - 30)), (i) => i < 10 || i >= 30);
    expect(measureNote(summary(settled, { lastMeasuredAt: end(settled) - 3_600_000 }), end(settled))).toBeNull();

    // Placed, never scored: a starting estimate. Nothing at all yet: nothing to say.
    const placed = measuredHistory(3, () => 265, () => false);
    expect(measureNote(summary(placed), end(placed))).toEqual({ kind: 'starting' });
    expect(measureNote(summary(measuredHistory(3, () => 0, () => false)), end(placed))).toBeNull();
    expect(measureNote(summary([]), START)).toBeNull();

    // Older data without the marks: the last day with study stands in for the last measurement.
    const old = history(30, () => 100, (i) => i < 10);
    expect(measureNote(summary(old), end(old))).toMatchObject({ kind: 'unmeasured' });
    expect(measureNote(summary(history(30, () => 100)), end(old))).toBeNull();
  });

  it('gives hours ahead as a range, or as one number with the right word when both ends are the same', () => {
    expect(hoursAhead({ lo: 9, hi: 16 })).toEqual({ count: '9–16', single: false, unit: 'hours' });
    expect(hoursAhead({ lo: 1, hi: 1 })).toEqual({ count: '1', single: true, unit: 'hour' });
    expect(hoursAhead({ lo: 12, hi: 12 })).toEqual({ count: '12', single: true, unit: 'hours' });
    expect(hoursAhead({ lo: 1, hi: 2 })).toEqual({ count: '1–2', single: false, unit: 'hours' });
    expect(hoursAhead({ lo: 1200, hi: 1800 })).toEqual({ count: '1,200–1,800', single: false, unit: 'hours' });
  });

  it('formats study time', () => {
    expect(studyTime(0)).toBe('0 min');
    expect(studyTime(25 * 60_000)).toBe('25 min');
    expect(studyTime(90 * 60_000)).toBe('1.5 h');
    expect(studyTime(42 * 3_600_000)).toBe('42 h');
  });
});

describe('skills', () => {
  const estimate = (theta: number, sigma: number, n: number): AbilityEstimate => ({ theta, sigma, n, updatedAt: 0 });
  it('marks a skill that is reported from its sibling for lack of evidence', () => {
    const abilities = { listening: estimate(0, 1, 0), reading: estimate(1.8, 0.2, 40), speaking: estimate(1.2, 0.3, 12), writing: estimate(1.1, 0.3, 10) };
    const rows = skillRows({ abilities, fluency: { bySkill: { ...abilities, listening: estimate(1.5, 0.45, 0) } } } as unknown as LearnerState);
    expect(rows.find((row) => row.skill === 'listening')).toMatchObject({ estimatedFrom: 'reading', noEvidence: true, value: 150, spread: 45 });
    expect(rows.filter((row) => row.estimatedFrom).map((row) => row.skill)).toEqual(['listening']);
  });
});

describe('words', () => {
  const item = (id: string, patch: Partial<ItemState>): ItemState => ({
    itemId: id,
    kind: 'lex',
    lang: 'fr',
    source: 'story',
    stage: 'learning',
    introducedAt: 0,
    encounters: 3,
    recalls: 1,
    lapses: 0,
    lookups: 0,
    lastSeenAt: 0,
    stability: 3,
    difficulty: 5,
    dueAt: 10_000,
    b: 1,
    ...patch,
  });
  const lexicon = [{ id: 'lex:fr:chien|noun', lemma: 'chien', pos: 'noun', rank: 300, b: 1, glosses: ['dog'] }] as LexEntry[];

  it('counts what is due, lists recent recalls and the learner’s own captures', () => {
    const items = new Map<string, ItemState>([
      ['lex:fr:chien|noun', item('lex:fr:chien|noun', { lastSeenAt: 500, dueAt: 100 })],
      ['lex:fr:chat|noun', item('lex:fr:chat|noun', { stage: 'known', lastSeenAt: 900 })],
      ['lex:fr:tasse|noun', item('lex:fr:tasse|noun', { source: 'lens-object', stage: 'introduced', recalls: 0, introducedAt: 700, snapshot: { text: 'tasse', en: 'cup' } })],
      ['lex:fr:quai|noun', item('lex:fr:quai|noun', { source: 'lookup', stage: 'introduced', recalls: 0, introducedAt: 800, dueAt: 50 })],
      ['script:fr:e-acute', item('script:fr:e-acute', { kind: 'script' })],
    ]);
    const summary = wordSummary({ items }, lexicon, 1000);
    expect(summary.due).toBe(2);
    expect(summary.learning).toBe(1);
    expect(summary.recent.map((row) => row.text)).toEqual(['chat', 'chien']);
    expect(summary.recent[1]).toMatchObject({ en: 'dog', stage: 'learning' });
    expect(summary.own.map((row) => [row.text, row.source, row.en])).toEqual([
      ['quai', 'lookup', ''],
      ['tasse', 'lens-object', 'cup'],
    ]);
    expect(summary.ownTotal).toBe(2);
  });
});
