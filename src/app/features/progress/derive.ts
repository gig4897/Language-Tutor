/**
 * Pure derivations for the progress screen: how the fluency history is cut into ranges and
 * periods, which days were measured and which only carry the last value forward, which skills
 * lean on a sibling, and which words to list. Nothing here invents numbers — it only arranges
 * what the engine reports.
 */
import { CEFR_LEVELS } from '@/contracts/languages';
import { SKILLS } from '@/contracts/learner';
import type { Cefr, FluencyPoint, FluencySummary, ItemState, LearnerState, LexEntry, Skill } from '@/contracts';
import { hasStudyInfo, isMeasured, rangeLabel, returnAfter, unmeasuredStretches } from '@/ui';

const DAY_MS = 86_400_000;

export function dayToMs(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

const DAY_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const DAY_ONLY_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' });
const MONTH_FMT = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/* ───────────────────────────── ranges ───────────────────────────── */

export type RangeId = '1m' | '3m' | '1y' | 'all';
export const RANGE_DAYS: Record<Exclude<RangeId, 'all'>, number> = { '1m': 31, '3m': 92, '1y': 366 };
export const RANGE_LABEL: Record<RangeId, { short: string; long: string }> = {
  '1m': { short: '1 mo', long: 'The last month' },
  '3m': { short: '3 mo', long: 'The last 3 months' },
  '1y': { short: '1 yr', long: 'The last year' },
  all: { short: 'All', long: 'Everything so far' },
};

/** The ranges worth offering: only those shorter than the history itself, plus "all". */
export function availableRanges(history: ReadonlyArray<FluencyPoint>): RangeId[] {
  const ranges: RangeId[] = [];
  for (const id of ['1m', '3m', '1y'] as const) if (history.length > RANGE_DAYS[id]) ranges.push(id);
  ranges.push('all');
  return ranges;
}

/** Start with the widest view that still shows recent detail. */
export function defaultRange(history: ReadonlyArray<FluencyPoint>): RangeId {
  const ranges = availableRanges(history);
  return ranges.includes('3m') ? '3m' : 'all';
}

export function sliceRange(history: ReadonlyArray<FluencyPoint>, range: RangeId): FluencyPoint[] {
  if (range === 'all' || history.length === 0) return [...history];
  const last = history[history.length - 1]!;
  const from = dayToMs(last.day) - (RANGE_DAYS[range] - 1) * DAY_MS;
  return history.filter((point) => dayToMs(point.day) >= from);
}

/* ───────────────────────────── measured, and not ───────────────────────────── */

// One implementation, shared with the chart that draws them (src/ui/language/FluencyChart.tsx).
export { hasStudyInfo, isMeasured, returnAfter, unmeasuredStretches } from '@/ui';
export type { ReturnInfo, UnmeasuredStretch } from '@/ui';

/* ───────────────────────────── periods (the readable history) ───────────────────────────── */

export type PeriodKind = 'week' | 'month';

export interface PeriodRow {
  key: string;
  label: string;
  /** Estimate on the last day of the period, and the range it likely lies in. */
  score: number;
  lo: number;
  hi: number;
  /** Change over the period: from the end of the one before (or from its own first day, for the earliest). */
  change: number;
  /** Days with any study in the period; null when the engine does not report it. */
  daysStudied: number | null;
  /**
   * Days in the period on which the learner was scored; null when the history does not say.
   * 0 means the period was not measured: its estimate is the one carried in, not a result.
   */
  daysMeasured: number | null;
  days: number;
  /** True for the period that contains the latest day. */
  current: boolean;
}

function periodKey(day: string, kind: PeriodKind): string {
  if (kind === 'month') return day.slice(0, 7);
  const ms = dayToMs(day);
  const weekday = (new Date(ms).getUTCDay() + 6) % 7; // Monday = 0
  return new Date(ms - weekday * DAY_MS).toISOString().slice(0, 10);
}

function periodLabel(first: string, last: string, kind: PeriodKind): string {
  if (kind === 'month') return MONTH_FMT.format(new Date(dayToMs(first)));
  const a = new Date(dayToMs(first));
  const b = new Date(dayToMs(last));
  if (first === last) return DAY_FMT.format(a);
  return a.getUTCMonth() === b.getUTCMonth() ? `${DAY_ONLY_FMT.format(a)}–${DAY_FMT.format(b)}` : `${DAY_FMT.format(a)} – ${DAY_FMT.format(b)}`;
}

/** The history by week or month, newest first. Setbacks are rows like any other. */
export function periodRows(history: ReadonlyArray<FluencyPoint>, kind: PeriodKind): PeriodRow[] {
  const known = hasStudyInfo(history);
  const measureKnown = history.some((point) => point.measured !== undefined);
  const groups: Array<{ key: string; points: FluencyPoint[] }> = [];
  for (const point of history) {
    const key = periodKey(point.day, kind);
    const group = groups[groups.length - 1];
    if (group && group.key === key) group.points.push(point);
    else groups.push({ key, points: [point] });
  }
  const rows = groups.map((group, index): PeriodRow => {
    const first = group.points[0]!;
    const last = group.points[group.points.length - 1]!;
    const before = index > 0 ? groups[index - 1]!.points.at(-1)! : first;
    return {
      key: group.key,
      label: periodLabel(first.day, last.day, kind),
      score: last.score,
      lo: last.lo,
      hi: last.hi,
      change: Math.round(last.score) - Math.round(before.score),
      daysStudied: known ? group.points.filter((point) => (point.studyMs ?? 0) > 0).length : null,
      daysMeasured: measureKnown || known ? group.points.filter(isMeasured).length : null,
      days: group.points.length,
      current: index === groups.length - 1,
    };
  });
  return rows.reverse();
}

/** Weeks while the view is short enough to read them; months beyond that. */
export const periodKindFor = (points: number): PeriodKind => (points > 120 ? 'month' : 'week');

/* ───────────────────────────── score, level, peak ───────────────────────────── */

export function nextLevelOf(cefr: Cefr | 'pre-A1'): Cefr | null {
  if (cefr === 'pre-A1') return 'A1';
  const index = CEFR_LEVELS.indexOf(cefr);
  return CEFR_LEVELS[index + 1] ?? null;
}

/** The highest point of the whole history, with its day. */
export function peakOf(history: ReadonlyArray<FluencyPoint>): FluencyPoint | null {
  let best: FluencyPoint | null = null;
  for (const point of history) if (!best || point.score > best.score) best = point;
  return best;
}

/** What to say about how lately the estimate was measured. */
export type MeasureNote =
  /** Nothing has scored the learner yet: the number is where they placed themselves. */
  | { kind: 'starting' }
  /** Not scored for a week or more: the estimate stands where it was; only its range has widened. */
  | { kind: 'unmeasured'; forMs: number }
  /**
   * Back within the last fortnight after a week or more without a measurement: how far their
   * answers since have moved the estimate from where it stood (rounded points).
   */
  | { kind: 'returned'; change: number; days: number; day: string };

const WEEK_MS = 7 * DAY_MS;
/** How long after coming back the note about it is still worth showing. */
const RETURN_NOTE_DAYS = 14;

/**
 * The estimate only moves when the learner is scored. This picks out the three moments worth
 * a sentence: it has never been measured, it has not been measured lately, or they have just
 * come back and their answers have spoken. Time away is never described as a loss.
 */
export function measureNote(fluency: FluencySummary, now: number): MeasureNote | null {
  const { history } = fluency;
  const measuredAt = lastMeasuredMs(fluency);
  if (measuredAt === null) {
    // No measurement on record. With a score, that score is a starting estimate.
    const marked = history.some((point) => point.measured !== undefined);
    return marked && fluency.score > 0 ? { kind: 'starting' } : null;
  }
  const forMs = Math.max(0, now - measuredAt);
  if (forMs >= WEEK_MS) return { kind: 'unmeasured', forMs };

  const stretches = unmeasuredStretches(history, 7);
  const latest = stretches[stretches.length - 1];
  const back = latest ? returnAfter(history, latest) : null;
  const last = history[history.length - 1];
  if (!latest || !back || !last) return null;
  if (dayToMs(last.day) - dayToMs(back.day) >= RETURN_NOTE_DAYS * DAY_MS) return null;
  const carried = history[latest.to]!;
  return { kind: 'returned', change: Math.round(last.score) - Math.round(carried.score), days: latest.days, day: back.day };
}

/** When the learner was last scored, from the summary or (older data) the history. */
function lastMeasuredMs(fluency: FluencySummary): number | null {
  if (fluency.lastMeasuredAt && fluency.lastMeasuredAt > 0) return fluency.lastMeasuredAt;
  const { history } = fluency;
  const marked = history.some((point) => point.measured !== undefined);
  if (marked) {
    for (let i = history.length - 1; i >= 0; i--) if (history[i]!.measured) return dayToMs(history[i]!.day) + DAY_MS / 2;
    return null;
  }
  // Data from before days were marked: the last day with study stands in.
  if (fluency.lastStudiedAt && fluency.lastStudiedAt > 0) return fluency.lastStudiedAt;
  if (!hasStudyInfo(history)) return null;
  for (let i = history.length - 1; i >= 0; i--) if ((history[i]!.studyMs ?? 0) > 0) return dayToMs(history[i]!.day) + DAY_MS / 2;
  return null;
}

/* ───────────────────────────── skills ───────────────────────────── */

const SIBLING: Record<Skill, Skill> = { listening: 'reading', reading: 'listening', speaking: 'writing', writing: 'speaking' };

export interface SkillRow {
  skill: Skill;
  /** Reported ability and its spread, on the 0–600 scale. */
  value: number;
  spread: number;
  /** Set when the reported value leans on the sibling skill for lack of evidence of its own. */
  estimatedFrom: Skill | null;
  /** True when the skill has no evidence of its own at all. */
  noEvidence: boolean;
}

/**
 * The four skills as the engine reports them. A skill with much less evidence than its sibling
 * (listening ↔ reading, speaking ↔ writing) is reported partly from the sibling; that shows as a
 * difference between the reported estimate and the skill's own, and is marked.
 */
export function skillRows(state: Pick<LearnerState, 'abilities' | 'fluency'>): SkillRow[] {
  return SKILLS.map((skill) => {
    const reported = state.fluency.bySkill[skill];
    const own = state.abilities[skill];
    const differs = Math.abs(reported.theta - own.theta) > 0.005 || Math.abs(reported.sigma - own.sigma) > 0.005;
    return {
      skill,
      value: reported.theta * 100,
      spread: reported.sigma * 100,
      estimatedFrom: differs ? SIBLING[skill] : null,
      noEvidence: own.n <= 0,
    };
  });
}

/* ───────────────────────────── words ───────────────────────────── */

export interface WordRow {
  itemId: string;
  text: string;
  rom?: string;
  en: string;
  stage: ItemState['stage'];
  source: ItemState['source'];
  at: number;
}

const OWN_SOURCES = new Set<ItemState['source']>(['lookup', 'lens-text', 'lens-object']);

function wordOf(item: ItemState, lexicon: ReadonlyMap<string, LexEntry>): WordRow | null {
  const entry = lexicon.get(item.itemId);
  const text = entry?.lemma ?? item.snapshot?.text ?? item.itemId.split(':').slice(2).join(':').split('|')[0] ?? '';
  if (!text) return null;
  return {
    itemId: item.itemId,
    text,
    rom: entry?.rom ?? item.snapshot?.rom,
    en: entry?.glosses[0] ?? item.snapshot?.en ?? '',
    stage: item.stage,
    source: item.source,
    at: item.introducedAt,
  };
}

export interface WordSummary {
  /** Items the scheduler would like to see now. */
  due: number;
  /** Words being learned (met and recalled at least once, not yet solid). */
  learning: number;
  /** Words with at least one successful recall, most recently met first. */
  recent: WordRow[];
  /** Words the learner brought in themselves — looked up or captured with the camera. */
  own: WordRow[];
  ownTotal: number;
}

export function wordSummary(state: Pick<LearnerState, 'items'>, lexicon: ReadonlyArray<LexEntry>, now: number, limit = 8): WordSummary {
  const byId = new Map(lexicon.map((entry) => [entry.id, entry]));
  let due = 0;
  let learning = 0;
  const recent: ItemState[] = [];
  const own: ItemState[] = [];
  for (const item of state.items.values()) {
    if (item.dueAt <= now) due += 1;
    if (item.kind !== 'lex' && item.kind !== 'chunk' && item.kind !== 'slang') continue;
    if (item.stage === 'learning') learning += 1;
    if (OWN_SOURCES.has(item.source)) own.push(item);
    if (item.recalls > 0 && (item.stage === 'learning' || item.stage === 'known')) recent.push(item);
  }
  const rows = (items: ItemState[], key: (item: ItemState) => number) =>
    items
      .sort((a, b) => key(b) - key(a))
      .slice(0, limit)
      .map((item) => wordOf(item, byId))
      .filter((row): row is WordRow => row !== null);
  return { due, learning, recent: rows(recent, (item) => item.lastSeenAt), own: rows([...own], (item) => item.introducedAt), ownTotal: own.length };
}

/* ───────────────────────────── ranges in words ───────────────────────────── */

// "9–16", or one number when both ends are the same: shared with the chart.
export { rangeLabel } from '@/ui';

/**
 * Study hours to the next level, as the engine estimates them: `count` is "9–16" or, when
 * both ends are the same, the one number; `single` says which; `unit` agrees with it ("hour"
 * for exactly one, else "hours"), so nothing ever reads "1–1" or "1 hours".
 */
export function hoursAhead(range: { lo: number; hi: number }): { count: string; single: boolean; unit: 'hour' | 'hours' } {
  const single = Math.round(range.lo) === Math.round(range.hi);
  return { count: rangeLabel(range.lo, range.hi), single, unit: single && Math.round(range.hi) === 1 ? 'hour' : 'hours' };
}

/* ───────────────────────────── time ───────────────────────────── */

/** "25 min", "1.5 h", "42 h". */
export function studyTime(ms: number): string {
  const minutes = ms / 60_000;
  if (minutes < 1) return '0 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  return `${hours < 10 ? (Math.round(hours * 10) / 10).toLocaleString('en') : Math.round(hours).toLocaleString('en')} h`;
}

/** Whether there is anything on this device worth keeping a second copy of. */
export const worthKeeping = (state: Pick<LearnerState, 'fluency' | 'items'>): boolean => state.fluency.studyMs >= 10 * 60_000 || state.items.size >= 10;

/** A brand-new learner: nothing studied and nothing collected yet. */
export const isBrandNew = (state: Pick<LearnerState, 'fluency' | 'items'>): boolean => state.fluency.studyMs <= 0 && state.items.size === 0;
