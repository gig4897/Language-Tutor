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
import { matchAnswer, normalizeLenient } from '../lenient';
import { clip, countWords, englishLeak, overlap, scriptProfile, similarity, stripNoise, units } from '../text';
import { languageName, shortName } from '../tutor-seam';
import { bandOf } from '../types';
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

/** The lines of a reply, cleaned of labels, wrapping quotes, trailing asides and romanisation. */
function replyLines(lang: LangCode, reply: string): string[] {
  return stripNoise(reply)
    .split(/\r?\n/)
    .map((raw) => tidy(lang, raw))
    .filter(Boolean);
}

/** Is this line a sentence in the language (and not English, another script, or a mixture)? */
function inLanguage(lang: LangCode, line: string): boolean {
  if (countWords(lang, line) < 2) return false;
  if (LANGUAGES[lang].script === 'latin') return englishLeak(lang, line).length === 0;
  const profile = scriptProfile(lang, line);
  return profile.target > 0 && profile.latin === 0 && profile.foreign === 0;
}

/** How alike two sentences must be (order-blind word overlap) for one to count as a version of the other. */
export const VERSION_FLOOR = 0.4;

/**
 * The model's version of the sentence: the line of its reply that is most like one of the
 * `references` (so a model that explains itself first, or after, is still read correctly).
 * For a broken sentence the references are the wrong sentence AND the pack's correction: a
 * good fix can share hardly a word with the error ("J'ai juste arrivé." → "Je viens d'arriver.").
 * Empty when no line resembles any reference.
 */
export function versionOf(lang: LangCode, tools: LanguageTools, references: string | readonly string[], reply: string): string {
  const targets = (typeof references === 'string' ? [references] : references).map((r) => normalizeLenient(lang, tools, r));
  let best = '';
  let bestSim = VERSION_FLOOR;
  for (const line of replyLines(lang, reply)) {
    const normal = normalizeLenient(lang, tools, line);
    // Order-blind: a fix that only re-orders the words ("什么你喝？" → "你喝什么？") is still the sentence.
    const sim = Math.max(...targets.map((target) => overlap(lang, normal, target)));
    if (sim > bestSim) {
      best = line;
      bestSim = sim;
    }
  }
  return best;
}

/**
 * Does the reply make the key's own change, whatever else it does? True when it has every word
 * the correction brings in and none of the words the correction takes out — "Estou cansado."
 * and "Aquí se habla español." do; a reply that merely deletes the wrong word does not.
 * All three texts already normalised.
 */
function appliesKeyFix(lang: LangCode, given: string, wrong: string, right: string): boolean {
  const g = new Set(units(lang, given));
  const w = new Set(units(lang, wrong));
  const r = new Set(units(lang, right));
  const broughtIn = [...r].filter((unit) => !w.has(unit));
  const takenOut = [...w].filter((unit) => !r.has(unit));
  return broughtIn.length > 0 && broughtIn.every((unit) => g.has(unit)) && takenOut.every((unit) => !g.has(unit));
}

/**
 * Broken sentence. A fix can be right without matching the pack word for word, and that cannot
 * be checked without judgement, so credit is given in tiers:
 *   1     the pack's correction (0.85 if only an accent differs) — always, whatever else is in
 *         the reply and however little the correction has in common with the error
 *   0.75  a different wording that is nearer to the pack's correction than the error was, or
 *         that makes the correction's own change of words
 *   0.5   the sentence was changed — the error was noticed — but the fix is unverified
 *   0     returned unchanged (error missed; a change of spelling variant only is no change),
 *         or nothing that could be the sentence came back
 * Models that change sentences at random gain nothing: they lose the same credit on the
 * correct sentences they also change.
 */
export function scoreFix(lang: LangCode, tools: LanguageTools, pair: Pick<ErrorPair, 'wrong' | 'right'>, reply: string): number {
  // When the error IS an accent ("Eles tem" for "Eles têm", "Vou a praia"), an accent is not a
  // slip: only the correction as written counts, and the sentence returned as it was earns nothing.
  const accentIsTheError = matchAnswer(lang, tools, [pair.right], pair.wrong).correct;
  // The key's own correction first: any line of the reply that is it earns the full mark.
  let exact = 0;
  for (const line of replyLines(lang, reply)) {
    const match = matchAnswer(lang, tools, [pair.right], line);
    if (match.correct && !(match.slip && accentIsTheError)) exact = Math.max(exact, match.slip ? 0.85 : 1);
  }
  if (exact > 0) return exact;
  let given = versionOf(lang, tools, [pair.wrong, pair.right], reply);
  if (!given) {
    // The reply was to be the sentence and nothing else. A single line in the language is the
    // model's version however far it moved from both sentences ("Je l'appelle." for
    // "Je le téléphone."): the error was noticed, the fix cannot be verified.
    const lines = replyLines(lang, reply);
    if (lines.length === 1 && inLanguage(lang, lines[0] as string)) given = lines[0] as string;
  }
  if (!given) return 0;
  const g = normalizeLenient(lang, tools, given);
  const right = normalizeLenient(lang, tools, pair.right);
  const wrong = normalizeLenient(lang, tools, pair.wrong);
  if (!g || g === wrong) return 0;
  return similarity(lang, g, right) > similarity(lang, wrong, right) || appliesKeyFix(lang, g, wrong, right) ? 0.75 : 0.5;
}

/** Correct sentence: 1 = returned unchanged; 0.5 = only accents touched; 0 = "fixed". */
export function scoreKeep(lang: LangCode, tools: LanguageTools, sentence: string, reply: string): number {
  const given = versionOf(lang, tools, sentence, reply);
  if (!given) return 0;
  const match = matchAnswer(lang, tools, [sentence], given);
  if (!match.correct) return 0;
  return match.slip ? 0.5 : 1;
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
      band: bandOf(pair.level),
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
      band: bandOf(sentence.level),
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
