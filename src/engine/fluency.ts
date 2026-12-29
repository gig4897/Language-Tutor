/**
 * The fluency score (PLAN §4): one estimate for EVERY calendar day from the first day to
 * today, with a confidence band and a peak marker, plus the secondary numbers (vocabulary
 * estimate, hours to the next level).
 *
 * The estimate is the weighted average of the four skill levels, and a skill level is moved by
 * scored events only: an answer, a retention test, a conversation, a piece of graded
 * production. There is no smoothing and no clock in it.
 *
 * Honesty rules encoded here:
 *  - the score never depends on time on the app;
 *  - the score never depends on the calendar: a day on which the learner was not scored
 *    carries the last value forward, exactly, however many such days there are. Such days are
 *    marked (`measured: false`) so that they can be drawn for what they are — not measured;
 *  - not having measured lately is a reason to be less sure, so the BAND widens with the days
 *    since each skill was last scored. The centre does not move;
 *  - a setback is measured: when the learner comes back and is scored worse than before, the
 *    estimate falls on that day, by what the answers say;
 *  - nothing ratchets: evidence of lower ability lowers the score.
 */
import { scoreToCefr } from '@/contracts/difficulty';
import type { FluencyPoint, FluencySummary, Skill } from '@/contracts/learner';
import { SKILLS } from '@/contracts/learner';
import {
  headline,
  headlineError,
  receptiveAbility,
  reportAbilities,
  widenedSigma,
  type Abilities,
} from './ability';
import {
  BAND_Z,
  CHECKPOINT_MAX_FALSE_ALARMS,
  HOUR_MS,
  RATE_MAX_HOURS,
  RATE_MIN_HOURS,
  RATE_MIN_POINTS_PER_HOUR,
  RATE_RANGE_WIDEN,
  RATE_RECENT_HOURS,
  VOCAB_CHECKPOINT_FADE_MS,
  VOCAB_CHECKPOINT_REL_ERROR,
  VOCAB_MODEL_MAX_SIGMA,
} from './params';
import { dayKeyOf } from './time';
import { vocabularyAt } from './vocabulary';

const round1 = (x: number): number => Math.round(x * 10) / 10;

interface DaySnapshot {
  idx: number;
  studyMs: number;
  score: number;
}

export interface CheckpointRecord {
  vocabEstimate: number;
  falseAlarmRate: number;
  atStudyMs: number;
}

export interface FluencyOutcome {
  history: FluencyPoint[];
  hoursToNext: FluencySummary['hoursToNext'];
  lastStudiedAt: number;
  /** When the learner was last scored; 0 if never. */
  lastMeasuredAt: number;
}

/**
 * Builds the day-by-day fluency history while the event log is folded in order. It is handed
 * the skill levels as they stand (answers plus lexical gain, before the sibling blend) each
 * time a day closes, and adds nothing of its own: a day's score is the headline of those
 * levels, so two days between which nothing was scored have the same score.
 */
export class FluencyTracker {
  private readonly points: FluencyPoint[] = [];
  private readonly snaps: DaySnapshot[] = [];
  private curIdx: number | null = null;
  private everScored = false;
  private firstScoredSnap = -1;
  private measuredToday = false;
  private studyToday = 0;
  private lastStudiedAt = 0;
  private lastMeasuredAt = 0;
  /** The day each skill was last scored: its σ widens with the days since. */
  private readonly skillIdx: Record<Skill, number | null> = {
    listening: null,
    speaking: null,
    reading: null,
    writing: null,
  };

  /**
   * Move to the day an event falls on, closing every day before it — studied or not — with the
   * levels as they were.
   */
  advance(dayIdx: number, levels: Abilities, studyMs: number): void {
    if (this.curIdx === null) {
      this.curIdx = dayIdx;
      return;
    }
    while (this.curIdx < dayIdx) {
      this.close(this.curIdx, levels, studyMs);
      this.curIdx++;
    }
  }

  /**
   * The learner was scored in this skill: an answer, a retention test, a conversation's goal,
   * a graded piece of production. `starting` marks a placement, which sets where the estimate
   * starts but is not a measurement of anything the learner did here.
   */
  markScored(skill: Skill, ts: number, starting = false): void {
    this.everScored = true;
    this.skillIdx[skill] = this.curIdx;
    if (starting) return;
    this.measuredToday = true;
    if (ts > this.lastMeasuredAt) this.lastMeasuredAt = ts;
  }

  /** The learner did something today (a review, practice). It is not a measurement by itself. */
  markStudy(ts: number): void {
    if (ts > this.lastStudiedAt) this.lastStudiedAt = ts;
  }

  /** Active study time recorded today. Time alone never moves the estimate. */
  addStudy(ts: number, ms: number): void {
    if (!(ms > 0)) return;
    this.studyToday += ms;
    if (ts > this.lastStudiedAt) this.lastStudiedAt = ts;
  }

  private close(idx: number, levels: Abilities, studyMs: number): void {
    // Each skill's σ as of this day (widened by the days since it was last scored). θ is not
    // touched: the blend below reads levels and amounts of evidence only.
    const widened = {} as Abilities;
    for (const skill of SKILLS) {
      const since = this.skillIdx[skill];
      const est = levels[skill];
      widened[skill] =
        since === null ? est : { ...est, sigma: widenedSigma(est.sigma, idx - since) };
    }
    const reported = reportAbilities(widened);
    const score = this.everScored ? headline(reported) : 0;
    if (this.everScored && this.firstScoredSnap < 0) this.firstScoredSnap = this.snaps.length;

    const sigmas = {} as Record<Skill, number>;
    for (const skill of SKILLS) sigmas[skill] = reported[skill].sigma;
    const half = BAND_Z * headlineError(sigmas);
    this.points.push({
      day: dayKeyOf(idx),
      score: round1(score),
      lo: round1(Math.max(0, score - half)),
      hi: round1(Math.min(600, score + half)),
      studyMs: this.studyToday,
      measured: this.measuredToday,
    });
    this.snaps.push({ idx, studyMs, score });
    this.measuredToday = false;
    this.studyToday = 0;
  }

  /** Close the history through today and return it. */
  finish(todayIdx: number, levels: Abilities, studyMs: number): FluencyOutcome {
    if (this.curIdx === null) {
      return { history: [], hoursToNext: null, lastStudiedAt: 0, lastMeasuredAt: 0 };
    }
    const last = Math.max(this.curIdx, todayIdx);
    while (this.curIdx < last) {
      this.close(this.curIdx, levels, studyMs);
      this.curIdx++;
    }
    this.close(last, levels, studyMs);
    return {
      history: this.points,
      hoursToNext: this.hoursToNext(),
      lastStudiedAt: this.lastStudiedAt,
      lastMeasuredAt: this.lastMeasuredAt,
    };
  }

  /**
   * Study hours to the next CEFR level at the learner's own rate: the range spanned by the
   * all-time rate and the recent rate, widened a little. Null until there is enough study time
   * and measurable progress. The first scored day (which includes any placement jump) is the
   * baseline, so placing yourself at B1 does not count as progress.
   */
  private hoursToNext(): FluencySummary['hoursToNext'] {
    if (this.firstScoredSnap < 0 || this.snaps.length === 0) return null;
    const base = this.snaps[this.firstScoredSnap]!;
    const now = this.snaps[this.snaps.length - 1]!;
    if (now.score >= 600) return null;
    const hoursNow = now.studyMs / HOUR_MS;
    const rates: number[] = [];
    const hoursAll = hoursNow - base.studyMs / HOUR_MS;
    if (hoursAll >= RATE_MIN_HOURS) rates.push((now.score - base.score) / hoursAll);
    // Recent rate: from the latest day that lies at least RATE_RECENT_HOURS of study back.
    for (let i = this.snaps.length - 1; i > this.firstScoredSnap; i--) {
      const snap = this.snaps[i]!;
      const hours = hoursNow - snap.studyMs / HOUR_MS;
      if (hours >= RATE_RECENT_HOURS) {
        rates.push((now.score - snap.score) / hours);
        break;
      }
    }
    const usable = rates.filter((r) => r >= RATE_MIN_POINTS_PER_HOUR);
    if (usable.length === 0) return null;
    const remaining = (Math.floor(now.score / 100) + 1) * 100 - now.score;
    const fast = Math.max(...usable);
    const slow = Math.min(...usable);
    const lo = Math.max(1, Math.round((remaining / fast) * RATE_RANGE_WIDEN[0]));
    const hi = Math.min(
      RATE_MAX_HOURS,
      Math.max(lo, Math.round((remaining / slow) * RATE_RANGE_WIDEN[1])),
    );
    return { lo, hi };
  }
}

function roundVocab(n: number): number {
  if (n < 100) return Math.round(n / 5) * 5;
  if (n < 2000) return Math.round(n / 10) * 10;
  return Math.round(n / 50) * 50;
}

/**
 * Estimated vocabulary size with a range: the vocabulary the receptive level stands for, and
 * never below the number of words the learner has shown they can recall (`held`). In logs from
 * before set exams were dropped, the latest checkpoint's yes/no estimate is blended in and
 * fades as more study accumulates after it. Null while there is nothing to go on.
 *
 * `abilities` carry σ widened to today, which may widen the RANGE; `sure` are the same levels
 * with σ as it stood when each skill was last scored, and decide whether there is an estimate
 * at all — so that whether a number is shown never depends on the calendar.
 */
export function vocabEstimate(
  abilities: Abilities,
  checkpoints: CheckpointRecord[],
  studyMs: number,
  held: number,
  sure: Abilities = abilities,
): FluencySummary['vocabEstimate'] {
  const receptiveEvidence = abilities.reading.n + abilities.listening.n;
  // A yes/no test with too many false alarms says nothing about vocabulary size.
  let latest: CheckpointRecord | null = null;
  for (const checkpoint of checkpoints)
    if (checkpoint.falseAlarmRate <= CHECKPOINT_MAX_FALSE_ALARMS) latest = checkpoint;
  // The value comes from the levels as they were scored; only the range is widened to today.
  const scored = receptiveAbility(sure);
  const theta = scored.theta;
  const sigma = Math.max(scored.sigma, receptiveAbility(abilities).sigma);
  const modelReady = receptiveEvidence >= 1 && scored.sigma <= VOCAB_MODEL_MAX_SIGMA;
  const floor = Math.max(0, Math.round(held));
  if (!latest && !modelReady) {
    return floor > 0
      ? { value: roundVocab(floor), lo: roundVocab(floor), hi: roundVocab(floor) }
      : null;
  }

  let value = vocabularyAt(theta);
  let lo = vocabularyAt(theta - sigma);
  let hi = vocabularyAt(theta + sigma);

  if (latest && Number.isFinite(latest.vocabEstimate) && latest.vocabEstimate >= 0) {
    const fade = Math.exp(-Math.max(0, studyMs - latest.atStudyMs) / VOCAB_CHECKPOINT_FADE_MS);
    const rel = Math.min(0.9, VOCAB_CHECKPOINT_REL_ERROR + Math.max(0, latest.falseAlarmRate));
    value = fade * latest.vocabEstimate + (1 - fade) * value;
    lo = fade * latest.vocabEstimate * (1 - rel) + (1 - fade) * lo;
    hi = fade * latest.vocabEstimate * (1 + rel) + (1 - fade) * hi;
  }

  value = Math.max(value, floor);
  lo = Math.min(value, Math.max(lo, floor));
  hi = Math.max(hi, value);
  return { value: roundVocab(value), lo: roundVocab(lo), hi: roundVocab(hi) };
}

/** Assemble the summary from the folded pieces. `abilities` are the levels as reported today. */
export function summarise(input: {
  abilities: Abilities;
  /** The same levels with σ as of each skill's last scoring (see vocabEstimate). */
  sure: Abilities;
  outcome: FluencyOutcome;
  wordsKnown: number;
  /** Words the learner has shown they can recall. */
  wordsHeld: number;
  studyMs: number;
  checkpoints: CheckpointRecord[];
}): FluencySummary {
  const { abilities, outcome } = input;
  const { history } = outcome;
  const last = history.length > 0 ? history[history.length - 1]! : null;
  const score = last ? last.score : 0;
  let peak = 0;
  for (const point of history) if (point.score > peak) peak = point.score;
  const { cefr, progress } = scoreToCefr(score);
  let lo = last ? last.lo : 0;
  let hi = last ? last.hi : 0;
  if (!last) {
    const sigmas = {} as Record<Skill, number>;
    for (const skill of SKILLS) sigmas[skill] = abilities[skill].sigma;
    hi = round1(Math.min(600, BAND_Z * headlineError(sigmas)));
    lo = 0;
  }
  const summary: FluencySummary = {
    score,
    lo,
    hi,
    peak,
    cefr,
    levelProgress: Math.round(progress * 1000) / 1000,
    bySkill: abilities,
    history,
    wordsKnown: input.wordsKnown,
    vocabEstimate: vocabEstimate(
      abilities,
      input.checkpoints,
      input.studyMs,
      input.wordsHeld,
      input.sure,
    ),
    studyMs: input.studyMs,
    hoursToNext: outcome.hoursToNext,
  };
  if (outcome.lastStudiedAt > 0) summary.lastStudiedAt = outcome.lastStudiedAt;
  if (outcome.lastMeasuredAt > 0) summary.lastMeasuredAt = outcome.lastMeasuredAt;
  return summary;
}
