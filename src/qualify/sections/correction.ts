/**
 * Correction: the pack's `commonErrors` are real English-speaker mistakes with their fixes.
 * The model gets the wrong sentence and must return the right one; and it gets CORRECT
 * sentences (grammar examples) under the same instruction and must leave them alone — a tutor
 * that "fixes" good sentences teaches errors.
 */
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { askText, sys, usr } from '../ask';
import { EXAM_LEVELS } from '../bank';
import type { Bank, CleanSentence, ErrorPair } from '../bank';
import { stratified } from '../rng';
import type { Rng } from '../rng';
import { clip, overlap, similarity, stripNoise } from '../text';
import { languageName, shortName } from '../tutor-seam';
import type { ExamItem, RunContext } from '../types';

const TRAILING_ASIDE = /\s*[(（][^)）]*[)）]\s*$/u;
const LABEL = /^\s*(?:[-*•]\s*)?(?:corrected(?: sentence)?|correction|correct(?: sentence)?|sentence|answer|reply|output)\s*[:：\-–]\s*/i;
const WRAP = /^["'“”‘’«»「」『』`*_\s]+|["'“”‘’«»「」『』`*_\s]+$/gu;
const ROMAN_TAIL = /\s+[—–-]\s+[\p{Script=Latin}\p{M}\s'’ʿʾ.,?!-]+$/u;

function tidy(lang: LangCode, line: string): string {
  let out = line.trim();
  for (let i = 0; i < 2; i++) out = out.replace(LABEL, '').replace(WRAP, '');
  out = out.replace(TRAILING_ASIDE, '');
  // A romanisation added after a dash — only meaningful (and only removed) for non-Latin scripts.
  return (LANGUAGES[lang].script === 'latin' ? out : out.replace(ROMAN_TAIL, '')).trim();
}

/**
 * The model's version of the sentence: the line of its reply that is most like the sentence it
 * was given (so a model that explains itself first, or after, is still read correctly).
 * Empty when no line resembles the sentence at all.
 */
export function versionOf(lang: LangCode, tools: LanguageTools, original: string, reply: string): string {
  const target = tools.normalize(lang, original);
  let best = '';
  let bestSim = 0.4;
  for (const raw of stripNoise(reply).split(/\r?\n/)) {
    const line = tidy(lang, raw);
    if (!line) continue;
    // Order-blind: a fix that only re-orders the words ("什么你喝？" → "你喝什么？") is still the sentence.
    const sim = overlap(lang, tools.normalize(lang, line), target);
    if (sim > bestSim) {
      best = line;
      bestSim = sim;
    }
  }
  return best;
}

/**
 * Broken sentence. A fix can be right without matching the pack word for word, and that cannot
 * be checked without judgement, so credit is given in tiers:
 *   1     the pack's correction (0.85 if only an accent differs)
 *   0.75  a different wording that is nearer to the pack's correction than the error was
 *   0.5   the sentence was changed — the error was noticed — but the fix is unverified
 *   0     returned unchanged (error missed), or no version of the sentence came back
 * Models that change sentences at random gain nothing: they lose the same credit on the
 * correct sentences they also change.
 */
export function scoreFix(lang: LangCode, tools: LanguageTools, pair: Pick<ErrorPair, 'wrong' | 'right'>, reply: string): number {
  const given = versionOf(lang, tools, pair.wrong, reply);
  if (!given) return 0;
  const result = tools.compare(lang, [pair.right], given);
  if (result.correct) return result.accentOnly ? 0.85 : 1;
  const g = tools.normalize(lang, given);
  const right = tools.normalize(lang, pair.right);
  const wrong = tools.normalize(lang, pair.wrong);
  if (!g || g === wrong) return 0;
  return similarity(lang, g, right) > similarity(lang, wrong, right) ? 0.75 : 0.5;
}

/** Correct sentence: 1 = returned unchanged; 0.5 = only accents touched; 0 = "fixed". */
export function scoreKeep(lang: LangCode, tools: LanguageTools, sentence: string, reply: string): number {
  const given = versionOf(lang, tools, sentence, reply);
  if (!given) return 0;
  const result = tools.compare(lang, [sentence], given);
  if (!result.correct) return 0;
  return result.accentOnly ? 0.5 : 1;
}

async function ask(ctx: RunContext, lang: LangCode, sentence: string, variety?: string): Promise<string> {
  return askText(ctx, {
    messages: [
      sys(`You are a careful ${shortName(lang)} teacher. You fix real mistakes and you leave correct sentences exactly as they are.`),
      usr(
        `A learner of ${languageName(lang, variety)} wrote this sentence:\n\n${sentence}\n\n` +
          `If it contains a mistake, rewrite it correctly, changing as little as possible. If it is already correct, repeat it exactly as it is.\n` +
          `Reply with the sentence only — no explanation, no translation.`,
      ),
    ],
    temperature: 0,
    maxTokens: 320,
  });
}

export function correctionItems(bank: Bank, broken: number, clean: number, rng: Rng, exclude: ReadonlySet<string> = new Set()): ExamItem[] {
  const pool = bank.errors.filter((e) => !exclude.has(e.wrong));
  const brokenPairs: ErrorPair[] = stratified(pool, (e) => e.level, EXAM_LEVELS, broken, rng);
  const cleanOnes: CleanSentence[] = stratified(bank.clean, (c) => c.level, EXAM_LEVELS, clean, rng);

  const items: ExamItem[] = [];
  brokenPairs.forEach((pair, i) => {
    items.push({
      id: `correction:${bank.lang}:fix:${i + 1}:${pair.pointId.split(':').pop()}`,
      section: 'correction',
      level: pair.level,
      calls: 1,
      async run(ctx) {
        const reply = await ask(ctx, bank.lang, pair.wrong, pair.variety);
        const score = scoreFix(bank.lang, ctx.deps.tools, pair, reply);
        return { score, metrics: { fixedExactly: score >= 0.85 ? 1 : 0, noticed: score > 0 ? 1 : 0 }, detail: { wrong: pair.wrong, expected: pair.right, reply: clip(reply, 200) } };
      },
    });
  });
  cleanOnes.forEach((sentence, i) => {
    items.push({
      id: `correction:${bank.lang}:keep:${i + 1}:${sentence.pointId.split(':').pop()}`,
      section: 'correction',
      level: sentence.level,
      calls: 1,
      async run(ctx) {
        const reply = await ask(ctx, bank.lang, sentence.text, sentence.variety);
        const score = scoreKeep(bank.lang, ctx.deps.tools, sentence.text, reply);
        return { score, metrics: { kept: score >= 1 ? 1 : 0 }, detail: { correct: sentence.text, reply: clip(reply, 200) } };
      },
    });
  });
  // Interleave so a model cannot learn "the first half are wrong".
  const order = items.map((item, i) => ({ item, key: rng() + i * 1e-9 })).sort((a, b) => a.key - b.key);
  return order.map((o) => o.item);
}
