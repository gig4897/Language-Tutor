/**
 * The answer key: vetted content turned into pools the exam can draw from.
 *
 *   drills   grammar cloze items (one gap, one answer)
 *   errors   sentence-level wrong → right pairs from `commonErrors`
 *   clean    correct sentences (grammar examples) — for "do not fix what is not broken"
 *   lexicon  the frequency-ordered core vocabulary
 *
 * Everything is filtered to items that can be scored without judgement: fragments, pairs that
 * need a context note to be wrong, and alternatives written with a slash are left out.
 */
import type { ContentRepo, GrammarPoint, LexEntry, TaskScenario } from '@/contracts/content';
import { CEFR_LEVELS, LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { isUnderReview } from './review';
import { countWords, latinWords, scriptProfile } from './text';

export const EXAM_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type ExamLevel = (typeof EXAM_LEVELS)[number];

export interface Drill {
  pointId: string;
  /** The grammar point's title: shown with the drill, as a learner would see it. */
  title: string;
  level: ExamLevel;
  text: string;
  answer: string;
  en: string;
  variety?: string;
}

export interface ErrorPair {
  pointId: string;
  level: ExamLevel;
  wrong: string;
  right: string;
  note: string;
  variety?: string;
}

export interface CleanSentence {
  pointId: string;
  level: ExamLevel;
  text: string;
  en: string;
  rom?: string;
  variety?: string;
}

export interface Bank {
  lang: LangCode;
  grammar: GrammarPoint[];
  lexicon: LexEntry[];
  drills: Drill[];
  errors: ErrorPair[];
  clean: CleanSentence[];
  /** The pack's communicative tasks (the intermediate role-plays are drawn from the B1–B2 ones). */
  tasks: TaskScenario[];
  /** Items of the key held back for human review (see review.ts) that this pack still contains. */
  heldBack: Array<{ kind: 'drill' | 'pair'; text: string }>;
  /**
   * Latin-script words (lower case) the pack itself uses inside this language's own sentences —
   * names, brands, initialisms ("Facebook", "DNA", "KTV"). Empty for Latin-script languages.
   * A model that writes one of these is not writing English.
   */
  latinWords: ReadonlySet<string>;
}

export const GAP = '____';

/** Characters that mark a pair as needing explanation, alternatives or elision. */
const UNSCORABLE = /[…(（/→=＝\[]|\.\.\./u;
/**
 * Reviewers mark a "wrong" sentence that is only unnatural, casual or regional — not an error a
 * tutor must fix — with a parenthesis in the text ("… (unnatural)", caught by UNSCORABLE) or by
 * saying so in the note. Such pairs are teaching material, not exam items.
 */
const NOT_AN_ERROR = /\bnot (?:a |an |really |strictly |actually |exactly )*(?:grammar |grammatical |grammatically )?(?:mistake|error|wrong|incorrect)\b|\bunnatural\b|\bis heard in (?:casual|everyday|informal|colloquial) speech\b|\bcasual and regional\b/i;
/** …unless the note goes on to say it is an error all the same. */
const STILL_AN_ERROR = /\bnot standard\b|\bnon-standard\b|\bcounts as an? (?:slip|error|mistake)\b/i;

/**
 * A gloss that labels the sentence as a form taught for recognition only — literary Bengali
 * ("(literary; today: সে বাড়ি যাচ্ছে)"), everyday-speech French ("Je sais pas."), slang. A model may
 * rightly rewrite such a sentence into the standard form, so it is no test of "leave a correct
 * sentence alone". Labels of ordinary register (formal, informal, polite, familiar) are not this.
 */
const RECOGNITION_ONLY = /\((?:[^)]*[\s,;/])?(?:literary|archaic|old-fashioned|dated|everyday speech|colloquial|slang|casual)\b/i;

/** Is this pair an error a tutor must fix (as opposed to a sentence that is merely unnatural)? */
export function isScorableError(pair: { wrong?: unknown; right?: unknown; note?: unknown }): boolean {
  const wrong = String(pair.wrong ?? '');
  const right = String(pair.right ?? '');
  if (UNSCORABLE.test(wrong) || UNSCORABLE.test(right)) return false;
  const note = String(pair.note ?? '');
  return !(NOT_AN_ERROR.test(note) && !STILL_AN_ERROR.test(note));
}
const EGYPTIAN_MARKERS = /(?:^|\s)(?:مش|عايز|عايزة|عاوز|ده|دي|إيه|ايه|فين|ازاي|إزاي|دلوقتي|كده|عشان|بتاع|النهارده|معنديش|مفيش|ليه|اللي)(?=\s|$|[؟.،!])/u;
const ARABIC_TASHKEEL = /[\u064B-\u0652]/u;

function levelOf(point: GrammarPoint): ExamLevel | null {
  return (EXAM_LEVELS as readonly string[]).includes(point.cefr) ? (point.cefr as ExamLevel) : null;
}

/** Authored Arabic pairs carry their romanisation after a dash ("… — ana ṭālib"): keep the Arabic. */
export function stripRomanTail(lang: LangCode, text: string): string {
  if (LANGUAGES[lang].script === 'latin') return text.trim();
  const at = text.search(/\s[—–-]\s/u);
  if (at < 0) return text.trim();
  const tail = text.slice(at);
  const profile = scriptProfile(lang, tail);
  // Only cut when what follows the dash is Latin (a romanisation or an English aside).
  return profile.target === 0 ? text.slice(0, at).trim() : text.trim();
}

function minWords(lang: LangCode): number {
  return lang === 'zh' ? 4 : 3;
}

/** Arabic content mixes two varieties; tell them apart so the model can be told which one it is fixing. */
export function arabicVarietyOf(pointVariety: string | undefined, text: string): 'msa' | 'egy' {
  if (pointVariety === 'egy' || pointVariety === 'msa') return pointVariety;
  if (EGYPTIAN_MARKERS.test(text.replace(/[\u064B-\u0652\u0640]/g, ''))) return 'egy';
  return ARABIC_TASHKEEL.test(text) ? 'msa' : 'egy';
}

export function buildBank(lang: LangCode, grammar: GrammarPoint[], lexicon: LexEntry[], tools: LanguageTools, tasks: TaskScenario[] = []): Bank {
  const drills: Drill[] = [];
  const heldBack: Bank['heldBack'] = [];
  const errors: ErrorPair[] = [];
  const clean: CleanSentence[] = [];
  const nonLatin = LANGUAGES[lang].script !== 'latin';
  const seenWrong = new Set<string>();
  // Sentences that carry a variety tag somewhere in the pack (they can recur, untagged, under another point).
  const taggedElsewhere = new Set(grammar.flatMap((point) => (point.examples ?? []).filter((example) => example.variety).map((example) => String(example.text ?? '').trim())));

  for (const point of grammar) {
    const level = levelOf(point);
    if (!level) continue;

    // A whole point about a recognition-only variety is left out for the same reason (see below).
    if (lang !== 'ar' && point.variety) continue;

    for (const drill of point.drills ?? []) {
      const text = String(drill.text ?? '');
      const answer = String(drill.answer ?? '').trim();
      if (!answer || text.split(GAP).length !== 2) continue;
      if (/[\/|]/.test(answer)) continue; // alternatives: not one answer
      const variety = (drill as { variety?: string }).variety ?? point.variety;
      if (lang !== 'ar' && variety) continue;
      // Probably ambiguous (most good models gave another answer): not sat until reviewed.
      if (isUnderReview(lang, 'drill', text)) {
        heldBack.push({ kind: 'drill', text });
        continue;
      }
      drills.push({ pointId: point.id, title: point.title, level, text, answer, en: drill.en, variety: lang === 'ar' ? arabicVarietyOf(variety, text.replace(GAP, answer)) : undefined });
    }

    for (const pair of point.commonErrors ?? []) {
      const rawWrong = String(pair.wrong ?? '');
      const rawRight = String(pair.right ?? '');
      // A parenthesis usually says "(meant as …)", "(said by a woman)" or "(unnatural)": the sentence
      // is only wrong in context, or not wrong at all. A note can say the same.
      if (!isScorableError(pair)) continue;
      const wrong = stripRomanTail(lang, rawWrong);
      const right = stripRomanTail(lang, rawRight);
      if (!wrong || !right) continue;
      if (countWords(lang, wrong) < minWords(lang) || countWords(lang, right) < minWords(lang)) continue;
      if (nonLatin && (scriptProfile(lang, wrong).latin > 0 || scriptProfile(lang, right).latin > 0)) continue;
      const nWrong = tools.normalize(lang, wrong);
      const nRight = tools.normalize(lang, right);
      if (!nWrong || !nRight || nWrong === nRight || seenWrong.has(nWrong)) continue;
      if (isUnderReview(lang, 'pair', wrong)) {
        heldBack.push({ kind: 'pair', text: wrong });
        continue;
      }
      seenWrong.add(nWrong);
      errors.push({ pointId: point.id, level, wrong, right, note: pair.note, variety: lang === 'ar' ? arabicVarietyOf(point.variety, right) : undefined });
    }

    for (const example of point.examples ?? []) {
      const text = String(example.text ?? '').trim();
      if (!text || UNSCORABLE.test(text) || text.includes('—') || text.includes(' – ')) continue;
      // Outside Arabic, a `variety` tag marks a form taught for recognition only (vosotros, vos,
      // European Portuguese…): a model may rightly rewrite it into the taught variety, so it
      // is no test of "leave a correct sentence alone". Arabic tags every sentence; there the
      // model is told which variety it is reading.
      if (lang !== 'ar' && example.variety) continue;
      // The same goes for a sentence the gloss marks as literary, colloquial or slang, and for a
      // sentence that carries a variety tag anywhere else in the pack.
      if (RECOGNITION_ONLY.test(String(example.en ?? '')) || (lang !== 'ar' && taggedElsewhere.has(text))) continue;
      const words = countWords(lang, text);
      if (words < minWords(lang) || words > (lang === 'zh' ? 22 : 14)) continue;
      if (nonLatin && scriptProfile(lang, text).latin > 0) continue;
      clean.push({ pointId: point.id, level, text, en: example.en, rom: example.rom, variety: lang === 'ar' ? arabicVarietyOf(example.variety ?? point.variety, text) : undefined });
    }
  }

  // A "correct" sentence must not also be listed as somebody's error.
  const wrongs = new Set(errors.map((e) => tools.normalize(lang, e.wrong)));
  // Latin-script words inside the pack's own sentences in this language (non-Latin scripts only):
  // example sentences, drills, the dictionary's lemmas, forms and examples, the tasks' phrases.
  const own = new Set<string>();
  if (nonLatin) {
    const take = (text: unknown) => {
      // Not the English asides: a romanisation after a dash, or anything in brackets.
      const body = stripRomanTail(lang, String(text ?? '').replace(/[(（][^)）]*[)）]/gu, ' '));
      if (scriptProfile(lang, body).target === 0) return;
      for (const word of latinWords(body)) own.add(word.toLocaleLowerCase().replace(/’/g, "'").replace(/^[-']+|[-']+$/g, ''));
    };
    for (const point of grammar) {
      for (const example of point.examples ?? []) take(example.text);
      for (const drill of point.drills ?? []) take(String(drill.text ?? '').replace(GAP, String(drill.answer ?? '')));
    }
    for (const entry of lexicon) {
      take(entry.lemma);
      for (const form of entry.forms ?? []) take(form);
      for (const example of entry.examples ?? []) take(example.text);
    }
    for (const task of tasks) for (const chunk of [...(task.usefulChunks ?? []), ...(task.variations ?? []).flatMap((v) => v.usefulChunks ?? [])]) take(chunk.text);
  }
  return {
    lang,
    grammar,
    lexicon: lexicon.slice().sort((a, b) => a.rank - b.rank),
    drills,
    errors,
    clean: clean.filter((c) => !wrongs.has(tools.normalize(lang, c.text))),
    tasks,
    heldBack,
    latinWords: own,
  };
}

export interface VettedPair {
  pointId: string;
  /** The grammar point's level, as the pack gives it. */
  cefr: string;
  /** The pair as a learner would write it: the romanisation or English aside after a dash is cut. */
  wrong: string;
  right: string;
}

/**
 * The pack's mistakes that can be planted in a learner script: every `commonErrors` pair that is
 * an error a tutor must fix (`isScorableError`), has one correction, differs from its correction
 * in the language's own script (not just in a romanisation or in vowel signs), and is not held
 * back for review. The same rules as the exam's own error pairs, without the length limits.
 */
export function vettedPairs(lang: LangCode, grammar: readonly GrammarPoint[], tools: LanguageTools): VettedPair[] {
  const nonLatin = LANGUAGES[lang].script !== 'latin';
  const out: VettedPair[] = [];
  for (const point of grammar) {
    for (const pair of point.commonErrors ?? []) {
      if (!isScorableError(pair)) continue;
      const wrong = stripRomanTail(lang, String(pair.wrong ?? ''));
      const right = stripRomanTail(lang, String(pair.right ?? ''));
      if (!wrong || !right) continue;
      if (nonLatin && (scriptProfile(lang, wrong).latin > 0 || scriptProfile(lang, right).latin > 0)) continue;
      const nWrong = tools.normalize(lang, wrong);
      if (!nWrong || nWrong === tools.normalize(lang, right)) continue; // the same sentence once the aside and the vowel signs are gone
      if (isUnderReview(lang, 'pair', wrong)) continue;
      out.push({ pointId: point.id, cefr: point.cefr, wrong, right });
    }
  }
  return out;
}

export async function loadBank(lang: LangCode, content: ContentRepo, tools: LanguageTools): Promise<Bank> {
  const [grammar, lexicon, tasks] = await Promise.all([
    content.grammar(lang).catch(() => [] as GrammarPoint[]),
    content.lexicon(lang).catch(() => [] as LexEntry[]),
    content.tasks(lang).catch(() => [] as TaskScenario[]),
  ]);
  return buildBank(lang, grammar ?? [], lexicon ?? [], tools, tasks ?? []);
}

/** CEFR levels in order, for stratified sampling. */
export const LEVEL_ORDER: readonly string[] = CEFR_LEVELS;
