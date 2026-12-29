/**
 * Constraint (product rule 2): "write a short text using only these words, plus these new ones".
 *
 * The exam plays a learner who knows exactly the N most frequent lemmas. It sends the tutor's
 * real text prompt (allowed-word list, new words, names) through the real structured-output
 * ladder, tokenises the result with the app's language tools, and measures the share of running
 * word tokens that are known. Below 95 % the tutor's real repair prompt is sent once, naming the
 * unknown words. Pass = ≥ 95 % within that one repair.
 *
 * Coverage is counted here the way the tutor's annotator counts it — names, numbers and the
 * requested new words do not count against the text — but against this synthetic learner
 * instead of a learner state, so the exam needs no engine.
 */
import type { ContentRepo, LexEntry } from '@/contracts/content';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts/languages';
import type { LanguageTools } from '@/contracts/services';
import { askObject } from '../ask';
import type { Bank } from '../bank';
import { shuffle } from '../rng';
import type { Rng } from '../rng';
import { clamp01, clip, countWords, purityOf, scriptProfile } from '../text';
import { textPrompt } from '../tutor-seam';
import type { Pitch, TextBrief, TextOut } from '../tutor-seam';
import { bandOf } from '../types';
import type { ExamItem } from '../types';

export const COVERAGE_PASS = 0.95;
/** Coverage at or below this scores 0; between it and the pass mark, partial credit. */
export const COVERAGE_FLOOR = 0.75;

const NAMES: Record<LangCode, string[]> = {
  zh: ['小明', '丽丽'],
  hi: ['राहुल', 'प्रिया'],
  es: ['Ana', 'Luis'],
  ar: ['أحمد', 'ليلى'],
  fr: ['Léa', 'Hugo'],
  bn: ['রাহুল', 'মিতা'],
  pt: ['Ana', 'Pedro'],
};

export interface ConstraintSpec {
  level: 'A1' | 'A2' | 'B1';
  /** How many of the most frequent lemmas the learner knows. */
  known: number;
  lengthTokens: number;
  newWords: number;
}

export const CONSTRAINT_SPECS: Record<'A1' | 'A2' | 'B1', ConstraintSpec> = {
  A1: { level: 'A1', known: 200, lengthTokens: 40, newWords: 2 },
  A2: { level: 'A2', known: 300, lengthTokens: 60, newWords: 3 },
  // Intermediate: a longer text for a learner who knows the 600 commonest words.
  B1: { level: 'B1', known: 600, lengthTokens: 90, newWords: 3 },
};

const NUMBER = /^[\p{N}]+(?:[.,:/٫٬][\p{N}]+)*[%٪]?$/u;
const ARABIC_MARKS = /[\u064B-\u065F\u0670\u0640]/g;

function namePattern(lang: LangCode, name: string): RegExp {
  const plain = (lang === 'ar' ? name.replace(ARABIC_MARKS, '') : name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  switch (lang) {
    case 'zh':
      return new RegExp(plain, 'gu');
    case 'bn':
      return new RegExp(`(?<![\\p{L}\\p{M}])${plain}[\\p{L}\\p{M}]*`, 'gu');
    case 'ar':
      return new RegExp(`(?<![\\p{L}])[وفبلك]{0,2}${plain}(?![\\p{L}])`, 'gu');
    default:
      return new RegExp(`(?<![\\p{L}\\p{M}])${plain}(?![\\p{L}\\p{M}])`, 'gu');
  }
}

export interface CoverageReport {
  coverage: number;
  words: number;
  /** Unknown surface forms, most frequent first. */
  unknown: string[];
  /** Ids of the requested new items that appear. */
  present: string[];
}

/**
 * Share of running word tokens the synthetic learner knows. New items are left out of the
 * count (they would be glossed); names and numbers count as known.
 */
export async function measureCoverage(
  lang: LangCode,
  text: string,
  known: ReadonlySet<string>,
  fresh: ReadonlySet<string>,
  names: readonly string[],
  tools: LanguageTools,
  content?: ContentRepo,
): Promise<CoverageReport> {
  let body = text.normalize('NFC');
  if (lang === 'ar') body = body.replace(ARABIC_MARKS, '');
  let nameTokens = 0;
  for (const name of names) {
    // A name counts as one known word together with what is written onto it: Bengali case
    // endings (রাহুলের), Arabic one-letter prefixes (وأحمد, لأحمد).
    body = body.replace(namePattern(lang, name), () => {
      nameTokens++;
      return ' ';
    });
  }
  const latin = LANGUAGES[lang].script === 'latin';
  const tokens = await tools.tokenize(lang, body);
  let words = nameTokens;
  let knownCount = nameTokens;
  const unknown = new Map<string, number>();
  const present = new Set<string>();
  let sentenceStart = true;
  for (const token of tokens) {
    if (!token.isWord) {
      if (/[.!?…。！？।॥؟\n]/u.test(token.surface)) sentenceStart = true;
      continue;
    }
    const start = sentenceStart;
    sentenceStart = false;
    const ids = token.itemIds.slice(0, 3);
    const isNew = ids.some((id) => fresh.has(id));
    if (isNew) {
      for (const id of ids) if (fresh.has(id)) present.add(id);
      continue; // glossed new item: not counted either way
    }
    words++;
    if (NUMBER.test(token.surface) || ids.some((id) => known.has(id))) {
      knownCount++;
      continue;
    }
    if (!ids.length) {
      // A capitalised word mid-sentence that the lexicon does not know is a proper noun.
      if (latin && !start && /^\p{Lu}/u.test(token.surface)) {
        knownCount++;
        continue;
      }
      const found = content ? await content.lookup(lang, token.surface).catch(() => []) : [];
      if (found[0]?.pos === 'name') {
        knownCount++;
        continue;
      }
    }
    const key = token.surface.toLocaleLowerCase();
    unknown.set(key, (unknown.get(key) ?? 0) + 1);
  }
  return {
    coverage: words ? knownCount / words : 0,
    words,
    unknown: [...unknown.entries()].sort((a, b) => b[1] - a[1]).map(([surface]) => surface),
    present: [...present],
  };
}

/** A text shorter than this share of the length asked for is not the text that was asked for. */
export const MIN_LENGTH_RATIO = 0.6;

/**
 * 1 at ≥ 95 % coverage (within the one repair); partial credit down to 75 %; 0 below, or not in
 * the language. Staying inside the word list is easy if you write one line or leave the new
 * words out, so the score is scaled down for a text much shorter than asked (below 60 % of the
 * target length) and for one that uses none of the new words it was given (× 0.6).
 */
export function scoreConstraint(finalCoverage: number, inLanguage: boolean, lengthRatio = 1, newUsed = 1): number {
  if (!inLanguage) return 0;
  const coverage = finalCoverage + 1e-9 >= COVERAGE_PASS ? 1 : 0.8 * clamp01((finalCoverage - COVERAGE_FLOOR) / (COVERAGE_PASS - COVERAGE_FLOOR));
  const length = Math.min(1, Math.max(0, lengthRatio) / MIN_LENGTH_RATIO);
  return coverage * length * (newUsed > 0 ? 1 : 0.6);
}

/**
 * Words a story should not be seeded with. Random pairs of frequent words can push a model
 * towards an ugly sentence (a colour adjective plus "to steal" produced "the black man wants to
 * steal" from three different models), so the new words are plain nouns only, and nothing
 * about crime, violence, death, bodies, belief or kinds of people.
 */
const UNSUITABLE =
  /\b(?:rob|robbery|steal|thief|theft|crime|criminal|kill|killer|murder|dead|death|die|corpse|gun|weapon|knife|war|blood|bomb|attack|fight|enemy|prison|jail|police|drug|drunk|sex|sexual|naked|god|devil|hell|religion|church|race|black|white|slave|servant|hate|fat|ugly|stupid|idiot|crazy|mad|poor|beggar|whore|bitch|bastard|shit|ass|damn|suicide|rape|victim|terror|terrorist|nazi|jew|muslim|christian|gay|foreigner|immigrant|indian|negro|gypsy)\b/i;

function pickNewWords(bank: Bank, spec: ConstraintSpec, rng: Rng): LexEntry[] {
  const pool = bank.lexicon.filter(
    (e) =>
      e.rank > spec.known + 20 &&
      e.rank <= spec.known + 500 &&
      e.pos === 'noun' &&
      /^[a-z][a-z -]{1,18}$/.test(e.glosses[0] ?? '') &&
      !e.glosses.some((g) => UNSUITABLE.test(g)) &&
      !e.tags?.some((t) => t === 'vulgar' || t === 'slang' || t === 'name'),
  );
  return shuffle(pool, rng).slice(0, spec.newWords);
}

const TOPICS = ['a morning at home', 'meeting a friend', 'going to the shop', 'a day at work', 'dinner with family', 'a walk in the city'];

export function constraintItems(bank: Bank, specs: readonly ConstraintSpec[], rng: Rng): ExamItem[] {
  const lang = bank.lang;
  return specs.map((spec, i) => {
    const knownEntries = bank.lexicon.filter((e) => e.rank <= spec.known);
    const fresh = pickNewWords(bank, spec, rng);
    const topic = TOPICS[Math.floor(rng() * TOPICS.length)] as string;
    const id = `constraint:${lang}:${i + 1}:${spec.level}`;
    return {
      id,
      section: 'constraint' as const,
      level: spec.level,
      band: bandOf(spec.level),
      calls: 2,
      async run(ctx) {
        const allowed = [...new Set(knownEntries.map((e) => e.lemma))];
        const pitch: Pitch = { cefr: spec.level, level: spec.level === 'A1' ? 1.2 : spec.level === 'A2' ? 2.2 : 3.2, allowed, topRank: spec.known, extra: [], avoid: [], grammar: [] };
        const names = NAMES[lang];
        const brief: TextBrief = {
          kind: 'story',
          lang,
          variety: lang === 'ar' ? 'msa' : undefined,
          pitch,
          lengthTokens: spec.lengthTokens,
          vowelling: lang === 'ar' ? 'none' : undefined,
          rom: false,
          dialogue: false,
          names,
          newWords: fresh.map((e) => ({ word: e.lemma, en: e.glosses[0] ?? '' })),
          reviewWords: [],
          topic,
        };
        const schema = textPrompt.schema({ rom: false, speaker: false });
        const maxTokens = Math.min(2400, Math.max(500, spec.lengthTokens * 12 + 300));
        const knownIds = new Set(knownEntries.map((e) => e.id));
        const freshIds = new Set(fresh.map((e) => e.id));
        const structured = [];

        const first = await askObject<TextOut>(ctx, { id: textPrompt.id, messages: textPrompt.build(brief), schema, temperature: 0.8, maxTokens });
        structured.push(first.obs);
        const textOf = (out: TextOut | null) => (out?.lines ?? []).map((l) => String(l.text ?? '').trim()).filter(Boolean).join('\n');
        const measure = (text: string) => measureCoverage(lang, text, knownIds, freshIds, names, ctx.deps.tools, ctx.deps.content);

        let out = first.value;
        let text = textOf(out);
        let report = text ? await measure(text) : { coverage: 0, words: 0, unknown: [], present: [] };
        const coverageFirst = report.coverage;
        let inLanguage = !!text && scriptProfile(lang, text).share >= 0.6;
        let repaired = 0;

        if (!(inLanguage && report.coverage + 1e-9 >= COVERAGE_PASS)) {
          repaired = 1;
          const missing = fresh.filter((e) => !report.present.includes(e.id)).map((e) => e.lemma);
          const problem = { unknown: inLanguage ? report.unknown.slice(0, 12) : [], missing: inLanguage ? missing : [], violations: [], previous: [] };
          const second = await askObject<TextOut>(ctx, { id: `${textPrompt.id}-repair`, messages: textPrompt.repair(brief, out, problem), schema, temperature: 0.5, maxTokens });
          structured.push(second.obs);
          const fixedText = textOf(second.value);
          if (fixedText && scriptProfile(lang, fixedText).share >= 0.6) {
            const fixed = await measure(fixedText);
            if (!inLanguage || fixed.coverage > report.coverage) {
              out = second.value;
              text = fixedText;
              report = fixed;
              inLanguage = true;
            }
          }
        }

        const newUsed = fresh.length ? report.present.length / fresh.length : 1;
        const lengthRatio = spec.lengthTokens ? countWords(lang, text) / spec.lengthTokens : 0;
        const score = scoreConstraint(report.coverage, inLanguage, lengthRatio, newUsed);
        const english = (out?.lines ?? []).map((l) => String(l.en ?? '').trim()).filter(Boolean).join(' ');
        return {
          score,
          structured,
          texts: text ? purityOf(lang, text, bank.latinWords) : [],
          metrics: {
            coverageFirst,
            coverage: report.coverage,
            passed: report.coverage + 1e-9 >= COVERAGE_PASS ? 1 : 0,
            passedFirstTry: coverageFirst + 1e-9 >= COVERAGE_PASS ? 1 : 0,
            repaired,
            newUsed,
            lengthRatio,
          },
          detail: { level: spec.level, known: spec.known, newWords: fresh.map((e) => e.lemma), unknown: report.unknown.slice(0, 15), text: clip(text, 900) },
          samples: text ? [{ itemId: id, kind: 'story', ask: `${spec.level} story, ~${spec.lengthTokens} ${lang === 'zh' ? 'characters' : 'words'}, top-${spec.known} words + ${fresh.map((e) => e.lemma).join(', ')}`, text: clip(text, 900), en: clip(english, 900) }] : [],
        };
      },
    };
  });
}
