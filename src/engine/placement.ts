/**
 * Quick placement: a self-reported level, optionally refined by a short adaptive yes/no
 * vocabulary probe.
 *
 * The outcome is written to the log as ability evidence with origin 'placement': for each
 * skill, a handful of identical "half right at difficulty b" observations. In the Elo model
 * that is exactly evidence that ability ≈ b, and because the observations are identical the
 * result does not depend on the order in which they are replayed. The pull stops a little
 * short of b (≈ 7 %), which is a deliberate discount on self-assessment, and the uncertainty
 * is left wide so that real evidence corrects the placement quickly.
 */
import { bToRank, cefrToB, rankToB } from '@/contracts/difficulty';
import type { LangCode } from '@/contracts/languages';
import { SKILLS, type AbilityEstimate, type NewEvent, type Skill } from '@/contracts/learner';
import { applyEvidence } from './ability';
import {
  PLACEMENT_ANCHOR_EVENTS,
  PLACEMENT_ANCHOR_WEIGHT,
  PLACEMENT_PROBE_FIRST_STEP,
  PLACEMENT_PROBE_ITEMS,
  PLACEMENT_PROBE_MIN_STEP,
  PLACEMENT_PROBE_SKILL_SHARE,
  PLACEMENT_PRODUCTIVE_LAG,
  SIGMA_INITIAL,
  THETA_MAX,
  W_PLACEMENT_PROBE,
} from './params';
import { isStartedLevel } from './profile';

export interface ProbeAnswer {
  rank: number;
  known: boolean;
}

function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

/** The ability a self-report stands for: 0 for a new learner, else the midpoint of working towards that level. */
function selfReportTheta(selfReport: string): number {
  return isStartedLevel(selfReport) && selfReport !== 'new' ? cefrToB(selfReport) : 0;
}

/**
 * The frequency rank to ask about next in the vocabulary probe, or null when it is finished.
 * A simple staircase in difficulty: harder after "I know it", easier after "I don't", with the
 * step halving at each reversal. The caller shows a real word at (or near) the returned rank.
 */
export function nextProbeRank(selfReport: string, answers: ProbeAnswer[]): number | null {
  if (answers.length >= PLACEMENT_PROBE_ITEMS) return null;
  let b = clamp(selfReportTheta(selfReport) || 1, 0.4, THETA_MAX);
  let step = PLACEMENT_PROBE_FIRST_STEP;
  let lastDirection = 0;
  for (const answer of answers) {
    const direction = answer.known ? 1 : -1;
    if (lastDirection !== 0 && direction !== lastDirection)
      step = Math.max(PLACEMENT_PROBE_MIN_STEP, step / 2);
    b = clamp(b + direction * step, 0.25, THETA_MAX + 0.5);
    lastDirection = direction;
  }
  let rank = bToRank(b);
  const asked = new Set(answers.map((a) => a.rank));
  while (asked.has(rank)) rank += 7;
  return rank;
}

/** The per-skill abilities a placement stands for (before the small discount applied on replay). */
export function placementTargets(selfReport: string, probe?: ProbeAnswer[]): Record<Skill, number> {
  const base = selfReportTheta(selfReport);
  const targets = {} as Record<Skill, number>;
  for (const skill of SKILLS) {
    const productive = skill === 'speaking' || skill === 'writing';
    targets[skill] = Math.max(0, base - (productive ? PLACEMENT_PRODUCTIVE_LAG : 0));
  }
  const answers = (probe ?? []).filter((a) => a && Number.isFinite(a.rank) && a.rank >= 1);
  if (answers.length > 0) {
    // Refine the self-report with the probe, then move each skill by its share of the correction.
    let est: AbilityEstimate = { theta: base, sigma: SIGMA_INITIAL, n: 0, updatedAt: 0 };
    for (const answer of answers) {
      est = applyEvidence(
        est,
        {
          b: rankToB(answer.rank),
          score: answer.known ? 1 : 0,
          weight: W_PLACEMENT_PROBE,
          origin: 'placement',
        },
        0,
      );
    }
    const correction = est.theta - base;
    for (const skill of SKILLS) {
      targets[skill] = clamp(
        targets[skill] + PLACEMENT_PROBE_SKILL_SHARE[skill] * correction,
        0,
        THETA_MAX,
      );
    }
  }
  for (const skill of SKILLS) targets[skill] = Math.round(targets[skill] * 100) / 100;
  return targets;
}

export function placementEvents(input: {
  lang: LangCode;
  selfReport: 'new' | string;
  probe?: ProbeAnswer[];
}): NewEvent[] {
  const { lang } = input;
  const level = isStartedLevel(input.selfReport) ? input.selfReport : 'new';
  const events: NewEvent[] = [{ type: 'profile.set', lang, key: 'startedLevel', value: level }];
  const targets = placementTargets(level, input.probe);
  for (const skill of SKILLS) {
    for (let i = 0; i < PLACEMENT_ANCHOR_EVENTS; i++) {
      events.push({
        type: 'ability.evidence',
        lang,
        skill,
        b: targets[skill],
        score: 0.5,
        weight: PLACEMENT_ANCHOR_WEIGHT,
        origin: 'placement',
      });
    }
  }
  return events;
}
