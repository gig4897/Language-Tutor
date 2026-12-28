/**
 * From section scores to a verdict.
 *
 *   good      fit to tutor this language
 *   marginal  usable, expect mistakes — the app's guardrails will be doing real work
 *   poor      not recommended
 *
 * The overall score is a weighted mean of the quality sections. On top of it sit HARD GATES:
 * a model cannot be "good" with unreliable structured output, the wrong script or shaky
 * grammar, however well it does elsewhere, because those failures reach the learner directly.
 * Speed and vision are reported but never move the verdict: speed belongs to the learner's
 * hardware, and the camera is optional.
 *
 * The numbers below were calibrated against the model ladder in docs/models (see
 * "How the thresholds were chosen" there). They are a proposal, kept in one place to be changed.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { ModelFitness } from '@/contracts/model';
import { round } from './text';
import type { SectionId, SectionSummary, SpeedSummary } from './types';
import { EXAM_VERSION } from './version';

/** A minimum a section's score — or one named metric of it — must reach. */
export interface Gate {
  section: SectionId;
  /** A metric of the section (e.g. script `purity`); the section score when omitted. */
  metric?: string;
  min: number;
}

export interface Thresholds {
  /** Weight of each section in the overall score (renormalised over the sections that ran). */
  weights: Record<SectionId, number>;
  good: { overall: number; gates: Gate[] };
  marginal: { overall: number; gates: Gate[] };
}

export const THRESHOLDS: Thresholds = {
  // Grammar carries the most weight: across the ladder it separated models best, and it tracked
  // what a reader saw in the models' own texts. Vocabulary and structure were near the ceiling
  // for every model from 3B up, so they count for little (structure still gates).
  weights: { grammar: 0.3, correction: 0.15, debrief: 0.15, conduct: 0.15, constraint: 0.1, vocabulary: 0.05, structure: 0.05, script: 0.05, speed: 0, vision: 0 },
  good: {
    overall: 0.86,
    gates: [
      { section: 'structure', min: 0.9 },
      { section: 'script', metric: 'purity', min: 0.85 },
      { section: 'grammar', min: 0.8 },
      { section: 'conduct', min: 0.6 },
    ],
  },
  marginal: {
    overall: 0.74,
    gates: [
      { section: 'structure', min: 0.7 },
      { section: 'script', metric: 'purity', min: 0.6 },
      { section: 'grammar', min: 0.65 },
    ],
  },
};

/** 0..1 from speed numbers: full marks at ≥ 8 words/s with the first text inside 3 s. */
export function speedScore(speed: SpeedSummary): number {
  const flow = Math.min(1, speed.wordsPerSec / 8);
  const wait = speed.ttftMs <= 3000 ? 1 : Math.max(0, 1 - (speed.ttftMs - 3000) / 27000);
  return round(Math.min(flow, wait));
}

export interface Judgement {
  verdict: ModelFitness['verdict'];
  score: number;
  /** Gates that kept the verdict down, e.g. "structure 0.67 < 0.90". */
  failedGates: string[];
  notes: string[];
}

function failed(sections: Partial<Record<SectionId, SectionSummary>>, gates: readonly Gate[]): string[] {
  const out: string[] = [];
  for (const gate of gates) {
    const section = sections[gate.section];
    if (!section || section.n === 0) continue; // a section that did not run cannot fail
    const value = gate.metric ? section.metrics[gate.metric] : section.score;
    if (value === undefined) continue;
    if (value + 1e-9 < gate.min) out.push(`${gate.section}${gate.metric ? ` ${gate.metric}` : ''} ${value.toFixed(2)} < ${gate.min.toFixed(2)}`);
  }
  return out;
}

export function overallScore(sections: Partial<Record<SectionId, SectionSummary>>, thresholds: Thresholds = THRESHOLDS): number {
  let total = 0;
  let weight = 0;
  for (const [id, w] of Object.entries(thresholds.weights) as Array<[SectionId, number]>) {
    const section = sections[id];
    if (!w || !section || section.n === 0) continue;
    total += w * section.score;
    weight += w;
  }
  return weight ? total / weight : 0;
}

function notesFor(lang: LangCode, sections: Partial<Record<SectionId, SectionSummary>>, speed: SpeedSummary | null): string[] {
  const name = LANGUAGES[lang].name;
  const notes: string[] = [];
  const s = (id: SectionId) => sections[id];
  const low = (id: SectionId, below: number) => {
    const section = s(id);
    return !!section && section.n > 0 && section.score < below;
  };
  if (low('structure', 0.9)) notes.push('Sometimes returns data the app cannot read, so some activities will fall back to built-in material.');
  const purity = s('script')?.metrics.purity;
  if (purity !== undefined && purity < 0.85) notes.push(`${purity < 0.6 ? 'Often' : 'Sometimes'} writes ${name} in the wrong script or mixes in Latin letters.`);
  const skill = s('script')?.metrics.skill;
  if (skill !== undefined && skill < 0.6) notes.push(lang === 'zh' ? 'Pinyin is unreliable.' : lang === 'ar' ? 'Mixes up Modern Standard and Egyptian Arabic.' : `Spelling in ${LANGUAGES[lang].endonym} script is unreliable.`);
  if (low('grammar', 0.8)) notes.push(`Makes grammar mistakes in ${name} (${Math.round((s('grammar')?.score ?? 0) * 100)}% on grammar drills).`);
  const kept = s('correction')?.metrics.kept;
  if (kept !== undefined && kept < 0.75) notes.push('Sometimes "corrects" sentences that were already right.');
  else if (low('correction', 0.6)) notes.push('Often misses common learner mistakes.');
  if (low('vocabulary', 0.8)) notes.push(`Shaky on ${name} vocabulary beyond the most common words.`);
  if (low('constraint', 0.6)) notes.push('Struggles to stay inside the words you know, so texts will need more glosses.');
  if (low('conduct', 0.7)) notes.push('Does not always follow the conversation rules: may switch to English, correct you mid-conversation or talk too much.');
  if (low('debrief', 0.5)) notes.push('Feedback after conversations may miss errors or flag things that were fine.');
  if (speed) {
    if (speed.wordsPerSec < 3) notes.push(`Slow: about ${Math.max(0.1, Math.round(speed.wordsPerSec * 10) / 10)} words per second.`);
    if (speed.ttftMs > 8000) notes.push(`Long wait before a reply starts (about ${Math.round(speed.ttftMs / 1000)} s).`);
  }
  const vision = s('vision');
  if (vision && vision.n > 0 && vision.score < 0.6) notes.push(`Reads ${name} text in photos unreliably.`);
  return notes;
}

export function judge(lang: LangCode, sections: Partial<Record<SectionId, SectionSummary>>, speed: SpeedSummary | null = null, thresholds: Thresholds = THRESHOLDS): Judgement {
  const score = overallScore(sections, thresholds);
  const goodGates = failed(sections, thresholds.good.gates);
  const marginalGates = failed(sections, thresholds.marginal.gates);
  let verdict: ModelFitness['verdict'];
  let failedGates: string[] = [];
  if (score + 1e-9 >= thresholds.good.overall && goodGates.length === 0) verdict = 'good';
  else if (score + 1e-9 >= thresholds.marginal.overall && marginalGates.length === 0) {
    verdict = 'marginal';
    failedGates = score + 1e-9 >= thresholds.good.overall ? goodGates : [];
  } else {
    verdict = 'poor';
    failedGates = marginalGates;
  }
  return { verdict, score: round(score), failedGates, notes: notesFor(lang, sections, speed) };
}

export function toFitness(lang: LangCode, sections: Partial<Record<SectionId, SectionSummary>>, speed: SpeedSummary | null, checkedAt: number, thresholds: Thresholds = THRESHOLDS): ModelFitness {
  const judgement = judge(lang, sections, speed, thresholds);
  const flat: Record<string, number> = {};
  for (const [id, section] of Object.entries(sections)) if (section && section.n > 0) flat[id] = round(section.score);
  return { verdict: judgement.verdict, score: judgement.score, sections: flat, notes: judgement.notes, examVersion: EXAM_VERSION, checkedAt };
}
