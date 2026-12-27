/**
 * The fluency score (PLAN §4): daily history with a smoothed value, a confidence band and a
 * peak marker, plus the secondary numbers (vocabulary estimate, hours to the next level).
 *
 * Honesty rules encoded here:
 *  - the score is a function of ability evidence only — never of time on the app;
 *  - the smoothed value advances only on days with new evidence, so a break leaves the mean
 *    where it was and widens the band instead;
 *  - nothing ratchets: evidence of lower ability lowers the score.
 */
import { bToRank, scoreToCefr } from '@/contracts/difficulty';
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
  SMOOTHING_DAYS,
  VOCAB_CHECKPOINT_FADE_MS,
  VOCAB_CHECKPOINT_REL_ERROR,
  VOCAB_MODEL_MAX_SIGMA,
} from './params';
import { dayKeyOf } from './time';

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

/** Builds the day-by-day fluency history while the event log is folded in order. */
export class FluencyTracker {
  private readonly points: FluencyPoint[] = [];
  private readonly snaps: DaySnapshot[] = [];
  private smoothed: number | null = null;
  private lastEvidenceIdx = 0;
  private curIdx: number | null = null;
  private dirty = false;
  private firstEvidenceSnap = -1;
  private readonly skillIdx: Record<Skill, number | null> = {
    listening: null,
    speaking: null,
    reading: null,
    writing: null,
  };

  /** Move to the day an event falls on, closing every day before it with the state as it was. */
  advance(dayIdx: number, abilities: Abilities, studyMs: number): void {
    if (this.curIdx === null) {
      this.curIdx = dayIdx;
      return;
    }
    while (this.curIdx < dayIdx) {
      this.close(this.curIdx, abilities, studyMs);
      this.curIdx++;
    }
  }

  /** Note that a skill received evidence on the current day. */
  markEvidence(skill: Skill): void {
    this.dirty = true;
    this.skillIdx[skill] = this.curIdx;
  }

  private close(idx: number, abilities: Abilities, studyMs: number): void {
    // Each skill's σ as of this day (widened by the days since its last evidence), then the reported blend.
    const widened = {} as Abilities;
    for (const skill of SKILLS) {
      const at = this.skillIdx[skill];
      const est = abilities[skill];
      widened[skill] = at === null ? est : { ...est, sigma: widenedSigma(est.sigma, idx - at) };
    }
    const reported = reportAbilities(widened);
    if (this.dirty) {
      const raw = headline(reported);
      if (this.smoothed === null) {
        this.smoothed = raw;
      } else {
        const gap = Math.max(1, idx - this.lastEvidenceIdx);
        const alpha = 1 - Math.pow(1 - 2 / (SMOOTHING_DAYS + 1), gap);
        this.smoothed += alpha * (raw - this.smoothed);
      }
      this.lastEvidenceIdx = idx;
      this.dirty = false;
      if (this.firstEvidenceSnap < 0) this.firstEvidenceSnap = this.snaps.length;
    }
    const score = this.smoothed ?? 0;
    const sigmas = {} as Record<Skill, number>;
    for (const skill of SKILLS) sigmas[skill] = reported[skill].sigma;
    const half = BAND_Z * headlineError(sigmas);
    this.points.push({
      day: dayKeyOf(idx),
      score: round1(score),
      lo: round1(Math.max(0, score - half)),
      hi: round1(Math.min(600, score + half)),
    });
    this.snaps.push({ idx, studyMs, score });
  }

  /** Close the history through today and return it with the derived rate estimate. */
  finish(
    todayIdx: number,
    abilities: Abilities,
    studyMs: number,
  ): { history: FluencyPoint[]; hoursToNext: FluencySummary['hoursToNext'] } {
    if (this.curIdx === null) return { history: [], hoursToNext: null };
    const last = Math.max(this.curIdx, todayIdx);
    this.advance(last, abilities, studyMs);
    this.close(last, abilities, studyMs);
    return { history: this.points, hoursToNext: this.hoursToNext() };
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

function rankAt(theta: number): number {
  // bToRank bottoms out at rank 1 for b ≤ 0.2; below that the model says "no words yet".
  return theta <= 0.2 ? 0 : bToRank(theta);
}

/**
 * Estimated vocabulary size with a range: the ability model's estimate (how far down the
 * frequency list the receptive ability reaches), blended with the latest checkpoint's yes/no
 * estimate (which fades as more study accumulates after it), and never below the number of
 * words with solid evidence. Null while there is nothing to go on.
 */
export function vocabEstimate(
  abilities: Abilities,
  checkpoints: CheckpointRecord[],
  studyMs: number,
  wordsKnown: number,
): FluencySummary['vocabEstimate'] {
  const receptiveEvidence = abilities.reading.n + abilities.listening.n;
  // A yes/no test with too many false alarms says nothing about vocabulary size.
  let latest: CheckpointRecord | null = null;
  for (const checkpoint of checkpoints)
    if (checkpoint.falseAlarmRate <= CHECKPOINT_MAX_FALSE_ALARMS) latest = checkpoint;
  const { theta, sigma } = receptiveAbility(abilities);
  const modelReady = receptiveEvidence >= 1 && sigma <= VOCAB_MODEL_MAX_SIGMA;
  if (!latest && !modelReady) {
    return wordsKnown > 0
      ? { value: roundVocab(wordsKnown), lo: roundVocab(wordsKnown), hi: roundVocab(wordsKnown) }
      : null;
  }

  let value = rankAt(theta);
  let lo = rankAt(theta - sigma);
  let hi = rankAt(theta + sigma);

  if (latest && Number.isFinite(latest.vocabEstimate) && latest.vocabEstimate >= 0) {
    const fade = Math.exp(-Math.max(0, studyMs - latest.atStudyMs) / VOCAB_CHECKPOINT_FADE_MS);
    const rel = Math.min(0.9, VOCAB_CHECKPOINT_REL_ERROR + Math.max(0, latest.falseAlarmRate));
    value = fade * latest.vocabEstimate + (1 - fade) * value;
    lo = fade * latest.vocabEstimate * (1 - rel) + (1 - fade) * lo;
    hi = fade * latest.vocabEstimate * (1 + rel) + (1 - fade) * hi;
  }

  value = Math.max(value, wordsKnown);
  lo = Math.min(value, Math.max(lo, wordsKnown));
  hi = Math.max(hi, value);
  return { value: roundVocab(value), lo: roundVocab(lo), hi: roundVocab(hi) };
}

/** Assemble the summary from the folded pieces. */
export function summarise(input: {
  abilities: Abilities;
  history: FluencyPoint[];
  hoursToNext: FluencySummary['hoursToNext'];
  wordsKnown: number;
  studyMs: number;
  checkpoints: CheckpointRecord[];
}): FluencySummary {
  const { abilities, history } = input;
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
  return {
    score,
    lo,
    hi,
    peak,
    cefr,
    levelProgress: Math.round(progress * 1000) / 1000,
    bySkill: abilities,
    history,
    wordsKnown: input.wordsKnown,
    vocabEstimate: vocabEstimate(abilities, input.checkpoints, input.studyMs, input.wordsKnown),
    studyMs: input.studyMs,
    hoursToNext: input.hoursToNext,
  };
}
