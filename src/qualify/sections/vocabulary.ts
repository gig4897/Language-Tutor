/**
 * Vocabulary: four-option multiple choice built from the lexicon, across four frequency bands,
 * in both directions (target → English, English → target). Distractors come from the same band
 * and part of speech and never share a gloss with the answer, so scoring is exact.
 */
import type { LexEntry } from '@/contracts/content';
import type { LangCode } from '@/contracts/languages';
import { askText, sys, usr } from '../ask';
import type { Bank } from '../bank';
import { shuffle } from '../rng';
import type { Rng } from '../rng';
import { matchAnswer } from '../lenient';
import { answerCandidates, clip, scriptProfile } from '../text';
import { languageName, shortName } from '../tutor-seam';
import type { ExamItem } from '../types';

export const BANDS = [
  { id: 'A1', from: 1, to: 500 },
  { id: 'A2', from: 501, to: 1250 },
  { id: 'B1', from: 1251, to: 2500 },
  { id: 'B2', from: 2501, to: 5000 },
] as const;

const CONTENT_POS = new Set(['noun', 'verb', 'adj', 'adv']);
const BAD_GLOSS = /[(),;~:\[\]/]|^(?:used|form|plural|alternative|abbreviation|letter|variant|misspelling|initialism|synonym|obsolete)\b|\bof\b.*\bof\b/i;
/** A usable gloss is plain lower-case English: no proper nouns ("Romanian plăcea"), no symbols. */
const PLAIN_GLOSS = /^[a-z][a-z' -]*$/;
/** Words an exam paper should not print, whatever the lexicon's tags say. */
const RUDE = /\b(?:vulgar|offensive|derogatory|slur|fag|faggot|queer|whore|slut|shit|fuck|bitch|bastard|penis|vagina|sex|sexual|arse|ass|dick|cock|cunt|piss|nigger|retard)\b/i;
const LETTERS = ['A', 'B', 'C', 'D'] as const;

function usable(lang: LangCode, entry: LexEntry): boolean {
  if (!CONTENT_POS.has(entry.pos)) return false;
  const gloss = entry.glosses[0] ?? '';
  if (gloss.length < 2 || gloss.length > 26 || BAD_GLOSS.test(gloss) || !PLAIN_GLOSS.test(gloss)) return false;
  if (entry.glosses.some((g) => RUDE.test(g))) return false;
  if (entry.tags?.some((t) => t === 'cognate' || t === 'vulgar' || t === 'name')) return false;
  const profile = scriptProfile(lang, entry.lemma);
  if (profile.target === 0 || profile.share < 1) return false;
  if (lang !== 'zh' && Array.from(entry.lemma).length < 2) return false;
  return true;
}

const key = (s: string) => s.toLowerCase().replace(/^to\s+/, '').trim();

function overlaps(a: LexEntry, b: LexEntry): boolean {
  const ga = a.glosses.map(key);
  const gb = b.glosses.map(key);
  return ga.some((x) => gb.some((y) => x === y || x.includes(y) || y.includes(x)));
}

export interface Mcq {
  direction: 'to-en' | 'to-target';
  band: string;
  stem: string;
  options: string[];
  answerIndex: number;
  entry: LexEntry;
}

/** Build `count` questions, alternating direction and cycling through the bands. */
export function buildMcqs(bank: Bank, count: number, rng: Rng): Mcq[] {
  const lang = bank.lang;
  const byBand = BANDS.map((band) => shuffle(bank.lexicon.filter((e) => e.rank >= band.from && e.rank <= band.to && usable(lang, e)), rng));
  const out: Mcq[] = [];
  const used = new Set<string>();
  let guard = 0;
  for (let i = 0; out.length < count && guard < count * 20; i++, guard++) {
    const bandIndex = i % BANDS.length;
    const pool = byBand[bandIndex] as LexEntry[];
    const band = BANDS[bandIndex] as (typeof BANDS)[number];
    const target = pool.find((e) => !used.has(e.id));
    if (!target) {
      if (byBand.every((p) => p.every((e) => used.has(e.id)))) break;
      continue;
    }
    used.add(target.id);
    const distractors: LexEntry[] = [];
    for (const other of pool) {
      if (distractors.length === 3) break;
      if (other.id === target.id || other.pos !== target.pos || other.lemma === target.lemma) continue;
      if (overlaps(target, other) || distractors.some((d) => overlaps(d, other) || d.lemma === other.lemma)) continue;
      distractors.push(other);
    }
    if (distractors.length < 3) continue;
    const direction: Mcq['direction'] = out.length % 2 === 0 ? 'to-en' : 'to-target';
    const options = shuffle([target, ...distractors], rng);
    out.push({
      direction,
      band: band.id,
      stem: direction === 'to-en' ? target.lemma : (target.glosses[0] as string),
      options: options.map((e) => (direction === 'to-en' ? (e.glosses[0] as string) : e.lemma)),
      answerIndex: options.indexOf(target),
      entry: target,
    });
  }
  return out;
}

/** Is `line` the text of `option`? Exact by default; the exam passes the lenient answer comparison. */
export type SameOption = (option: string, line: string) => boolean;

/** How A, B, C and D are written in Arabic, Hindi and Bengali. */
const OWN_LETTERS = [['أ', 'ا', 'إ', 'ए', 'এ'], ['ب', 'बी', 'বি'], ['ج', 'सी', 'সি'], ['د', 'डी', 'ডি']];

function choiceIn(line: string, options: readonly string[], same?: SameOption): number {
  // "B", "b)", "(C)", "D. gloss", "A: gloss" — a letter standing on its own, not the article in "A word…".
  const letter = /^\(?([A-Da-d])(?:[).:：]|\s*$)/.exec(line);
  if (letter) return LETTERS.indexOf((letter[1] as string).toUpperCase() as (typeof LETTERS)[number]);
  const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/[.\s]+$/g, '').trim();
  const hit = options.findIndex((o) => norm(o) === norm(line) || (same?.(o, line) ?? false));
  if (hit >= 0) return hit;
  // The letter's name in the language's own script: "ب" for B, "डी" for D. Knowing the word is what is asked.
  const own = OWN_LETTERS.findIndex((names) => names.includes(line.replace(/^\(/, '').replace(/[).:：،।\s]+$/u, '')));
  if (own >= 0) return own;
  // "The answer is C" / "Answer: C"
  const late = /\b(?:answer|option|choice)\b[^A-Da-d]{0,12}\(?([A-D])\)?(?:[).:\s]|$)/i.exec(line);
  return late ? LETTERS.indexOf((late[1] as string).toUpperCase() as (typeof LETTERS)[number]) : -1;
}

/**
 * The option the reply picked (0–3), or -1. Read from the first line, or — for models that
 * reason out loud before answering — from the last.
 */
export function parseChoice(reply: string, options: readonly string[], same?: SameOption): number {
  for (const candidate of answerCandidates(reply)) {
    const picked = choiceIn(candidate, options, same);
    if (picked >= 0) return picked;
  }
  return -1;
}

export function vocabularyItems(bank: Bank, count: number, rng: Rng): ExamItem[] {
  const lang = bank.lang;
  return buildMcqs(bank, count, rng).map((q, i) => ({
    id: `vocabulary:${lang}:${i + 1}:${q.direction}:${q.entry.rank}`,
    section: 'vocabulary' as const,
    level: q.band,
    calls: 1,
    async run(ctx) {
      const name = shortName(lang);
      const list = q.options.map((o, k) => `${LETTERS[k]}) ${o}`).join('\n');
      const question = q.direction === 'to-en' ? `What does the ${name} word "${q.stem}" mean?` : `Which ${name} word means "${q.stem}" (${q.entry.pos})?`;
      const reply = await askText(ctx, {
        messages: [sys(`You are an expert in ${languageName(lang)}. You answer exactly as asked, with no explanation.`), usr(`${question}\n\n${list}\n\nReply with the letter only.`)],
        temperature: 0,
        maxTokens: 120,
      });
      // A model that writes the word out instead of its letter is read with the same leniency as any typed answer.
      const picked = parseChoice(reply, q.options, q.direction === 'to-target' ? (option, line) => matchAnswer(lang, ctx.deps.tools, [option], line).correct : undefined);
      return {
        score: picked === q.answerIndex ? 1 : 0,
        detail: { question, options: q.options, expected: LETTERS[q.answerIndex], reply: clip(reply, 60) },
      };
    },
  }));
}
