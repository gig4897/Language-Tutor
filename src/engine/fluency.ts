/**
 * The fluency score (PLAN §4): one estimate for EVERY calendar day from the first day to
 * today — days away included — with a confidence band and a peak marker, plus the secondary
 * numbers (vocabulary estimate, hours to the next level).
 *
 * The estimate has two parts.
 *
 *  1. What the evidence says: the four abilities from comprehension, tasks, graded production,
 *     checkpoints and placement, lightly smoothed over the learner's study days. It stands
 *     still while they are away.
 *  2. What time away has taken: the learner's own predicted forgetting (FSRS retrievability of
 *     the words they have recalled), turned into a loss of lexical level and applied to each
 *     skill. See vocabulary.ts. This part is never smoothed.
 *
 * Honesty rules encoded here:
 *  - the score never depends on time on the app;
 *  - fluency slips without practice, and the history shows it: the estimate declines during
 *    time away, flattens as only stable memories remain, and recovers as reviews restore them;
 *  - reviews never raise the estimate above what the evidence supports — they can only win
 *    back what time away took;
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
  DAY_MS,
  HOUR_MS,
  RATE_MAX_HOURS,
  RATE_MIN_HOURS,
  RATE_MIN_POINTS_PER_HOUR,
  RATE_RANGE_WIDEN,
  RATE_RECENT_HOURS,
  SMOOTHING_DAYS,
  VOCAB_CHECKPOINT_FADE_MS,
  VOCAB_CHECKPOINT_REL_ERROR,
  VOCAB_MODEL_MAX_SIGMA,
} from './params';
import { dayKeyOf } from './time';
import { EMPTY_MEMORY, vocabularyAt, withAwayLoss, type MemoryPicture } from './vocabulary';

const round1 = (x: number): number => Math.round(x * 10) / 10;

/** Share of the gap between the smoothed evidence and the evidence that is closed on each study day. */
const ALPHA = 2 / (SMOOTHING_DAYS + 1);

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
  /** Memory as of the last point (today). */
  memory: MemoryPicture;
  /** Score points currently lost to time away. */
  awayLoss: number;
  lastStudiedAt: number;
  atLastStudy: number;
}

/**
 * Builds the day-by-day fluency history while the event log is folded in order. `memoryAt`
 * answers "what does the learner's memory hold at this instant?" from the memory states as
 * they are when it is called; it is asked once per calendar day.
 */
export class FluencyTracker {
  private readonly points: FluencyPoint[] = [];
  private readonly snaps: DaySnapshot[] = [];
  private smoothed: number | null = null;
  private curIdx: number | null = null;
  private curStart = 0;
  private evidenceEver = false;
  private firstEvidenceSnap = -1;
  /** The learner did something today that tells us about them: evidence or reviews. */
  private activeToday = false;
  private studiedToday = false;
  private studyToday = 0;
  private lastStudyScore = 0;
  private lastStudiedAt = 0;
  private loss = 0;
  private memory: MemoryPicture = EMPTY_MEMORY;
  private readonly skillIdx: Record<Skill, number | null> = {
    listening: null,
    speaking: null,
    reading: null,
    writing: null,
  };

  constructor(private readonly memoryAt: (at: number) => MemoryPicture) {}

  /**
   * Lexical deficit as of the end of yesterday. Today's evidence is read against abilities
   * lowered by it: that is what we expect of the learner when they sit down.
   */
  get deficit(): number {
    return this.memory.deficit;
  }

  /**
   * Move to the day an event falls on (`dayStart` = the instant that local day began), closing
   * every day before it — studied or not — with the state as it was.
   */
  advance(dayIdx: number, dayStart: number, abilities: Abilities, studyMs: number): void {
    if (this.curIdx === null) {
      this.curIdx = dayIdx;
      this.curStart = dayStart;
      return;
    }
    while (this.curIdx < dayIdx) {
      this.close(this.curIdx, this.curStart + DAY_MS, abilities, studyMs);
      this.curIdx++;
      this.curStart += DAY_MS;
    }
    if (this.curIdx === dayIdx) this.curStart = dayStart;
  }

  /** A skill received ability evidence today. */
  markEvidence(skill: Skill): void {
    this.evidenceEver = true;
    this.activeToday = true;
    this.skillIdx[skill] = this.curIdx;
  }

  /** The learner reviewed something today (memory was refreshed). */
  markReview(ts: number): void {
    this.activeToday = true;
    this.studiedToday = true;
    if (ts > this.lastStudiedAt) this.lastStudiedAt = ts;
  }

  /** Active study time recorded today. Time alone never moves the estimate. */
  addStudy(ts: number, ms: number): void {
    if (!(ms > 0)) return;
    this.studyToday += ms;
    this.studiedToday = true;
    if (ts > this.lastStudiedAt) this.lastStudiedAt = ts;
  }

  private close(idx: number, at: number, abilities: Abilities, studyMs: number): void {
    // Each skill's σ as of this day (widened by the days since its last evidence), then the reported blend.
    const widened = {} as Abilities;
    for (const skill of SKILLS) {
      const since = this.skillIdx[skill];
      const est = abilities[skill];
      widened[skill] =
        since === null ? est : { ...est, sigma: widenedSigma(est.sigma, idx - since) };
    }
    const evidenced = reportAbilities(widened);
    const evidence = headline(evidenced);

    // Part 1: the evidence, smoothed over study days. On a day away it stands still, so the
    // only thing that moves the estimate then is part 2.
    if (this.smoothed === null) {
      if (this.evidenceEver) {
        this.smoothed = evidence;
        this.firstEvidenceSnap = this.snaps.length;
      }
    } else if (this.activeToday) {
      this.smoothed += ALPHA * (evidence - this.smoothed);
    }

    // Part 2: what forgetting has taken as of this instant. Never smoothed.
    const memory = this.memoryAt(at);
    const today = withAwayLoss(evidenced, memory.deficit);
    const loss = Math.max(0, evidence - headline(today));
    const score = Math.max(0, (this.smoothed ?? 0) - loss);

    const sigmas = {} as Record<Skill, number>;
    for (const skill of SKILLS) sigmas[skill] = today[skill].sigma;
    const half = BAND_Z * headlineError(sigmas);
    const point: FluencyPoint = {
      day: dayKeyOf(idx),
      score: round1(score),
      lo: round1(Math.max(0, score - half)),
      hi: round1(Math.min(600, score + half)),
      studyMs: this.studyToday,
    };
    this.points.push(point);
    this.snaps.push({ idx, studyMs, score });
    if (this.studiedToday) this.lastStudyScore = point.score;

    this.memory = memory;
    this.loss = loss;
    this.activeToday = false;
    this.studiedToday = false;
    this.studyToday = 0;
  }

  /** Close the history through today (evaluated at `at`, normally now) and return it. */
  finish(todayIdx: number, at: number, abilities: Abilities, studyMs: number): FluencyOutcome {
    if (this.curIdx === null) {
      return {
        history: [],
        hoursToNext: null,
        memory: this.memoryAt(at),
        awayLoss: 0,
        lastStudiedAt: 0,
        atLastStudy: 0,
      };
    }
    const last = Math.max(this.curIdx, todayIdx);
    while (this.curIdx < last) {
      this.close(this.curIdx, this.curStart + DAY_MS, abilities, studyMs);
      this.curIdx++;
      this.curStart += DAY_MS;
    }
    this.close(last, Math.max(at, this.curStart), abilities, studyMs);
    return {
      history: this.points,
      hoursToNext: this.hoursToNext(),
      memory: this.memory,
      awayLoss: round1(this.loss),
      lastStudiedAt: this.lastStudiedAt,
      atLastStudy: this.lastStudyScore,
    };
  }

  /**
   * Study hours to the next CEFR level at the learner's own rate: the range spanned by the
   * all-time rate and the recent rate, widened a little. Null until there is enough study time
   * and measurable progress. The first evidence day (which includes any placement jump) is the
   * baseline, so placing yourself at B1 does not count as progress.
   */
  private hoursToNext(): FluencySummary['hoursToNext'] {
    if (this.firstEvidenceSnap < 0 || this.snaps.length === 0) return null;
    const base = this.snaps[this.firstEvidenceSnap]!;
    const now = this.snaps[this.snaps.length - 1]!;
    if (now.score >= 600) return null;
    const hoursNow = now.studyMs / HOUR_MS;
    const rates: number[] = [];
    const hoursAll = hoursNow - base.studyMs / HOUR_MS;
    if (hoursAll >= RATE_MIN_HOURS) rates.push((now.score - base.score) / hoursAll);
    // Recent rate: from the latest day that lies at least RATE_RECENT_HOURS of study back.
    for (let i = this.snaps.length - 1; i > this.firstEvidenceSnap; i--) {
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
 * Estimated vocabulary size with a range: the vocabulary the receptive ability stands for,
 * blended with the latest checkpoint's yes/no estimate (which fades as more study accumulates
 * after it), and never below the number of words the learner's memory is expected to hold
 * right now. Null while there is nothing to go on.
 */
export function vocabEstimate(
  abilities: Abilities,
  checkpoints: CheckpointRecord[],
  studyMs: number,
  held: number,
): FluencySummary['vocabEstimate'] {
  const receptiveEvidence = abilities.reading.n + abilities.listening.n;
  // A yes/no test with too many false alarms says nothing about vocabulary size.
  let latest: CheckpointRecord | null = null;
  for (const checkpoint of checkpoints)
    if (checkpoint.falseAlarmRate <= CHECKPOINT_MAX_FALSE_ALARMS) latest = checkpoint;
  const { theta, sigma } = receptiveAbility(abilities);
  const modelReady = receptiveEvidence >= 1 && sigma <= VOCAB_MODEL_MAX_SIGMA;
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

/** Assemble the summary from the folded pieces. `abilities` are today's (away loss applied). */
export function summarise(input: {
  abilities: Abilities;
  outcome: FluencyOutcome;
  wordsKnown: number;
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
    awayLoss: outcome.awayLoss,
    cefr,
    levelProgress: Math.round(progress * 1000) / 1000,
    bySkill: abilities,
    history,
    wordsKnown: input.wordsKnown,
    vocabEstimate: vocabEstimate(
      abilities,
      input.checkpoints,
      input.studyMs,
      outcome.memory.expected,
    ),
    studyMs: input.studyMs,
    hoursToNext: outcome.hoursToNext,
  };
  if (outcome.lastStudiedAt > 0) {
    summary.lastStudiedAt = outcome.lastStudiedAt;
    summary.atLastStudy = outcome.atLastStudy;
  }
  return summary;
}
