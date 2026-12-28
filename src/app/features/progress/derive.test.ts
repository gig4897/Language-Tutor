import { describe, expect, it } from 'vitest';
import type { AbilityEstimate, FluencyPoint, FluencySummary, ItemState, LearnerState, LexEntry } from '@/contracts';
import { availableRanges, awayNote, awayStretches, defaultRange, nextLevelOf, peakOf, periodRows, skillRows, sliceRange, studyTime, wordSummary } from './derive';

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

describe('stretches away', () => {
  it('finds runs of days without study, including one that is still going', () => {
    const points = history(30, () => 50, (i) => !((i >= 5 && i <= 9) || i === 14 || i >= 26));
    expect(awayStretches(points)).toEqual([
      { from: 5, to: 9, days: 5 },
      { from: 26, to: 29, days: 4 },
    ]); // a single day off is not a stretch
  });

  it('marks nothing when the engine does not report study per day', () => {
    expect(awayStretches(history(30, () => 50))).toEqual([]);
  });
});

describe('the readable history', () => {
  it('lists weeks newest first, with the end estimate, the change and the days studied — setbacks included', () => {
    // week 1 rises 100→106, week 2 away and slipping to 99, week 3 (partial) back up to 103
    const points = history(
      17,
      (i) => (i < 7 ? 100 + i : i < 14 ? 106 - (i - 6) : 99 + (i - 13) * 1.4),
      (i) => i < 7 || i >= 14,
    );
    const rows = periodRows(points, 'week');
    expect(rows.map((row) => row.label)).toEqual(['21–23 Sept', '14–20 Sept', '7–13 Sept']);
    expect(rows.map((row) => Math.round(row.score))).toEqual([103, 99, 106]);
    expect(rows.map((row) => row.change)).toEqual([4, -7, 6]);
    expect(rows.map((row) => row.daysStudied)).toEqual([3, 0, 7]);
    expect(rows.map((row) => row.current)).toEqual([true, false, false]);
  });

  it('groups by month for long views and leaves days studied out when it is not known', () => {
    const rows = periodRows(history(70, (i) => 100 + i), 'month');
    expect(rows.map((row) => row.label)).toEqual(['November 2026', 'October 2026', 'September 2026']);
    expect(rows.every((row) => row.daysStudied === null)).toBe(true);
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

  it('mentions time away only when it means something', () => {
    const now = START + 60 * DAY;
    const base = { history: history(3, () => 100, () => true) } as unknown as FluencySummary;
    expect(awayNote({ ...base, awayLoss: 14, lastStudiedAt: now - 21 * DAY }, now)).toEqual({ loss: 14, awayMs: 21 * DAY });
    expect(awayNote({ ...base, awayLoss: 0.4, lastStudiedAt: now - 21 * DAY }, now)).toBeNull(); // nothing has slipped
    expect(awayNote({ ...base, awayLoss: 9, lastStudiedAt: now - DAY }, now)).toBeNull(); // back yesterday
    // older data without the new fields: fall back to the last studied day in the history
    expect(awayNote(base, now)).toMatchObject({ loss: null });
    expect(awayNote({ ...base, lastStudiedAt: 0, awayLoss: 0 }, now)).toBeNull(); // the engine's "never studied"
    expect(awayNote({ history: history(3, () => 100) } as unknown as FluencySummary, now)).toBeNull();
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
