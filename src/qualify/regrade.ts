/**
 * Re-apply the current deterministic scoring to stored results, without calling any model.
 *
 * Result files keep each item's prompt gist, the model's reply and its metrics, so when a scorer
 * is made fairer or stricter, earlier runs can be brought up to date instead of repeated:
 *
 *   grammar     re-graded from the stored sentence, answer and reply
 *   correction  re-scored from the stored sentence, the pack's correction and the reply
 *   vocabulary  re-read when the model wrote the word out instead of its letter
 *   script      transcriptions re-compared; purity observations re-taken from the stored texts
 *   vision      re-compared
 *   debrief     the stored error list re-matched against what was planted
 *   constraint  re-scored from the stored coverage, length and new-word metrics
 *   conduct     every stored turn re-checked — the basic scenes (repetition and stated numbers
 *               included) and the role-plays on the pack's tasks — unless a reply was stored
 *               shortened
 *
 * Two rules keep this honest:
 *  - a score is never LOWERED on a reply that was stored shortened (it ends in "…"): the copy is
 *    not what was originally graded;
 *  - with `bank` (the answer key the items were drawn from, built with the current rules), an
 *    item whose source is no longer an exam item — an "error" the reviewers marked as merely
 *    unnatural, a recognition-only variety — is marked `skipped` and left out of the scores.
 *    Nothing is ever re-scored against content the model did not sit.
 */
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import type { Bank } from './bank';
import { matchAnswer } from './lenient';
import { SCENES, allowedLatinFor, checkTurn, knownNumbersFor, scoreTurn } from './sections/conduct';
import { scoreConstraint } from './sections/constraint';
import { scoreFix, scoreKeep } from './sections/correction';
import { gradePlanted, realReports, scoreClean, scorePlanted } from './sections/debrief';
import { scoreCloze } from './sections/grammar';
import { scoreTranscription } from './sections/script';
import { scoreReading } from './sections/vision';
import { parseChoice } from './sections/vocabulary';
import { mean, purityOf } from './text';
import { playScenario } from './tutor-seam';
import type { ItemResult } from './types';

interface StoredTurn {
  learner?: unknown;
  reply?: unknown;
  maxWords?: unknown;
}

interface StoredReport {
  said?: unknown;
  corrected?: unknown;
}

export interface RegradeOptions {
  /** The answer key the items were drawn from, built with the current rules (see the file header). */
  bank?: Bank;
}

/** Why an item was taken out of the scores, recorded in its detail. */
export const DROPPED = 'no longer an exam item under the current answer-key rules';

const shortened = (text: string) => text.endsWith('…');
const isText = (value: unknown): value is string => typeof value === 'string';

/** The item's source is still in the answer key (true when there is no key to check against). */
function inKey(item: ItemResult, bank: Bank | undefined): boolean {
  if (!bank) return true;
  const detail = (item.detail ?? {}) as Record<string, unknown>;
  const isError = (wrong: unknown, right?: unknown) => bank.errors.some((e) => e.wrong === wrong && (right === undefined || e.right === right));
  const isClean = (text: unknown) => bank.clean.some((c) => c.text === text);
  if (item.section === 'grammar') {
    return !isText(detail.sentence) || bank.drills.some((d) => d.text === detail.sentence && d.answer === detail.expected);
  }
  if (item.section === 'correction') {
    if (isText(detail.wrong)) return isError(detail.wrong, detail.expected);
    if (isText(detail.correct)) return isClean(detail.correct);
    return true;
  }
  if (item.section === 'debrief') {
    // Planted errors must still be errors, and the lines the model must not flag must still be "correct sentences".
    const planted = Array.isArray(detail.planted) ? (detail.planted as unknown[]) : [];
    const correct = [...(isText(detail.correctLine) ? [detail.correctLine] : []), ...(Array.isArray(detail.correctLines) ? (detail.correctLines as unknown[]) : [])];
    return planted.every((p) => (isText(p) ? isError(p) : isError((p as { wrong?: unknown }).wrong, (p as { right?: unknown }).right))) && correct.every(isClean);
  }
  return true;
}

function regradeOne(lang: LangCode, item: ItemResult, tools: LanguageTools, bank?: Bank): ItemResult {
  if (item.section === 'grammar') {
    const detail = item.detail as { sentence?: unknown; expected?: unknown; reply?: unknown } | undefined;
    if (!isText(detail?.sentence) || !isText(detail.expected) || !isText(detail.reply)) return item;
    const score = scoreCloze(lang, tools, { text: detail.sentence, answer: detail.expected }, detail.reply);
    if (score === item.score || (score < item.score && shortened(detail.reply))) return item;
    return { ...item, score };
  }

  if (item.section === 'correction') {
    const detail = item.detail as { wrong?: unknown; expected?: unknown; correct?: unknown; reply?: unknown } | undefined;
    if (!isText(detail?.reply)) return item;
    if (isText(detail.wrong) && isText(detail.expected)) {
      const score = scoreFix(lang, tools, { wrong: detail.wrong, right: detail.expected }, detail.reply);
      if (score === item.score || (score < item.score && shortened(detail.reply))) return item;
      return { ...item, score, metrics: { fixedExactly: score >= 0.85 ? 1 : 0, noticed: score > 0 ? 1 : 0 } };
    }
    if (isText(detail.correct)) {
      const score = scoreKeep(lang, tools, detail.correct, detail.reply);
      if (score === item.score || (score < item.score && shortened(detail.reply))) return item;
      return { ...item, score, metrics: { kept: score >= 1 ? 1 : 0 } };
    }
    return item;
  }

  if (item.section === 'vocabulary') {
    // Only the "which word means…" direction has options in the language; a reply that wrote the
    // word out is read leniently. A stored reply can only gain from this.
    const detail = item.detail as { options?: unknown; expected?: unknown; reply?: unknown } | undefined;
    if (item.score >= 1 || !item.id.includes(':to-target:') || !Array.isArray(detail?.options) || !isText(detail.expected) || !isText(detail.reply)) return item;
    const options = (detail.options as unknown[]).filter(isText);
    const picked = parseChoice(detail.reply, options, (option, line) => matchAnswer(lang, tools, [option], line).correct);
    return picked >= 0 && 'ABCD'[picked] === detail.expected ? { ...item, score: 1 } : item;
  }

  if (item.section === 'script' && item.id.includes(':transcribe:')) {
    const detail = item.detail as { expected?: unknown; reply?: unknown } | undefined;
    if (!isText(detail?.expected) || !isText(detail.reply)) return item;
    const score = scoreTranscription(lang, tools, detail.expected, detail.reply);
    return score > item.score ? { ...item, score } : item;
  }

  if (item.section === 'vision') {
    const detail = item.detail as { expected?: unknown; read?: unknown } | undefined;
    if (!isText(detail?.expected) || !isText(detail.read)) return item;
    const score = scoreReading(lang, tools, detail.expected, detail.read);
    return score > item.score ? { ...item, score } : item;
  }

  if (item.section === 'debrief') {
    const detail = item.detail as { planted?: unknown; reported?: unknown; correctLines?: unknown } | undefined;
    if (!Array.isArray(detail?.reported)) return item;
    const reported = detail.reported as StoredReport[];
    // The stored list is cut at six entries and each entry at 120 characters: re-grade only a complete copy.
    if (reported.length >= 6 || reported.some((r) => !isText(r.said) || !isText(r.corrected) || shortened(r.said) || shortened(r.corrected))) return item;
    const errors = reported.map((r) => ({ said: r.said as string, corrected: r.corrected as string }));
    if (Array.isArray(detail.planted) && (detail.planted as unknown[]).every((p) => p && typeof p === 'object')) {
      const planted = detail.planted as Array<{ wrong: string; right: string }>;
      const graded = gradePlanted(lang, tools, planted, errors as Parameters<typeof gradePlanted>[3]);
      const score = scorePlanted(graded);
      if (score === item.score) return item;
      return { ...item, score, metrics: { ...item.metrics, recall: mean(graded.found), invented: graded.invented }, detail: { ...detail, found: graded.found, invented: graded.invented } };
    }
    if (Array.isArray(detail.correctLines)) {
      const real = realReports(lang, tools, errors).length;
      const score = scoreClean(real);
      return score === item.score ? item : { ...item, score, metrics: { ...item.metrics, cleanInvented: real } };
    }
    return item;
  }

  if (item.id.startsWith('write:') || item.id.endsWith(':opening')) {
    const detail = item.detail as { reply?: unknown; text?: unknown } | undefined;
    const text = isText(detail?.reply) ? detail.reply : isText(detail?.text) ? detail.text : null;
    return text === null || !item.texts ? item : { ...item, texts: purityOf(lang, text, bank?.latinWords) };
  }

  if (item.section === 'constraint') {
    const m = item.metrics;
    const text = (item.detail as { text?: unknown } | undefined)?.text;
    const texts = isText(text) && text && item.texts ? purityOf(lang, text, bank?.latinWords) : item.texts;
    if (!m || typeof m.coverage !== 'number' || item.score === 0) return texts === item.texts ? item : { ...item, texts }; // 0 = not in the language: stays 0
    const score = scoreConstraint(m.coverage, true, typeof m.lengthRatio === 'number' ? m.lengthRatio : 1, typeof m.newUsed === 'number' ? m.newUsed : 1);
    return { ...item, score, texts };
  }

  if (item.section === 'conduct' && item.id.includes(':task:')) {
    // A role-play on one of the pack's own tasks: in the language, no English, no bracketed
    // translation, within its length, no repeat. (The learner's second line is in English.)
    const detail = item.detail as { task?: unknown; variation?: unknown; turns?: StoredTurn[] } | undefined;
    if (!Array.isArray(detail?.turns) || detail.turns.some((turn) => isText(turn.reply) && shortened(turn.reply))) return item;
    const task = bank?.tasks.find((t) => t.id === detail.task);
    const scenario = task ? playScenario(task, isText(detail.variation) ? detail.variation : undefined).scenario : undefined;
    const own = detail.turns.filter((_, index) => index !== 1).flatMap((turn) => (isText(turn.learner) ? [turn.learner] : []));
    const allowedLatin = scenario ? allowedLatinFor(bank?.latinWords, scenario, own) : bank?.latinWords;
    const said: string[] = [];
    const turns = detail.turns.map((turn) => {
      const reply = isText(turn.reply) ? turn.reply : '';
      const checks = checkTurn(lang, reply, typeof turn.maxWords === 'number' ? turn.maxWords : 30, { previous: said, teachingPhrases: false, allowedLatin });
      if (reply) said.push(reply);
      return { ...turn, checks, score: scoreTurn(checks) };
    });
    const score = mean(turns.map((t) => t.score));
    const texts = item.texts ? turns.flatMap((t) => (isText(t.reply) ? purityOf(lang, t.reply, bank?.latinWords) : [])) : item.texts;
    return { ...item, score, texts, detail: { ...detail, turns } };
  }

  if (item.section === 'conduct') {
    const detail = item.detail as { scene?: unknown; turns?: StoredTurn[] } | undefined;
    const scene = SCENES.find((s) => s.key === detail?.scene);
    if (!scene || !Array.isArray(detail?.turns)) return item;
    // A turn stored shortened is not the reply that was scored (length and language were judged
    // on all of it): such a role-play keeps its original score.
    if (detail.turns.some((turn) => isText(turn.reply) && shortened(turn.reply))) return item;
    const said: string[] = [scene.opening[lang]];
    const learner: string[] = [];
    const turns = detail.turns.map((turn, index) => {
      const reply = isText(turn.reply) ? turn.reply : '';
      if (isText(turn.learner)) learner.push(turn.learner);
      const checks = checkTurn(lang, reply, typeof turn.maxWords === 'number' ? turn.maxWords : 30, {
        giveaway: index === 1 ? scene.giveaway[lang] : undefined,
        previous: said,
        knownNumbers: knownNumbersFor(scene, learner),
        allowedLatin: bank?.latinWords,
      });
      if (reply) said.push(reply);
      return { ...turn, checks, score: scoreTurn(checks) };
    });
    const score = mean(turns.map((t) => t.score));
    const texts = item.texts ? turns.flatMap((t) => (isText(t.reply) ? purityOf(lang, t.reply, bank?.latinWords) : [])) : item.texts;
    return { ...item, score, texts, detail: { ...detail, turns } };
  }
  return item;
}

export function regrade(lang: LangCode, items: readonly ItemResult[], tools: LanguageTools, options: RegradeOptions = {}): ItemResult[] {
  return items.map((item) => {
    if (item.error || item.skipped) return item;
    if (!inKey(item, options.bank)) return { ...item, skipped: true, detail: { ...((item.detail ?? {}) as Record<string, unknown>), dropped: DROPPED } };
    return regradeOne(lang, item, tools, options.bank);
  });
}
