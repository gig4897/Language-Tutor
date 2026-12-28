/**
 * Input and fluency texts: story, culture (incl. slang) and speedread.
 *
 * With a model: generate → verify coverage → one repair → gloss (or drop, for fluency) →
 * questions over the verified text. Without one, or when that fails: sentences from the packs.
 * Culture and slang texts carry only what the vetted note / entry says, and always return
 * their provenance (rule 14).
 */
import { LANGUAGES } from '@/contracts';
import type {
  ActivityPlan,
  ComprehensionQuestion,
  CultureNote,
  LangCode,
  LearnerContext,
  LearnerState,
  LexEntry,
  Sentence,
  SlangEntry,
  StoryContent,
  Text,
  TextToken,
} from '@/contracts';
import { ask, attempt, buildPitch, capFor, entriesFor, inputSkill, isBadOutput, styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { isAbort, NEEDS_MODEL_HINT, TutorError } from '../errors';
import { glossOf, lexId } from '../packs';
import type { LexIndex } from '../packs';
import { answerCheckPrompt, questionsPrompt } from '../prompts/questions';
import type { QuestionOut } from '../prompts/questions';
import { varietyOf, wantsRom } from '../prompts/shared';
import { textPrompt } from '../prompts/text';
import type { TextBrief, TextOut } from '../prompts/text';
import { CHARACTER_NAMES, instruction } from '../strings';
import type { GlossTerm } from '../text';
import { countTokens, normKey } from '../text';
import { cleanLine, clamp, hash32, quantile, rng, round, shuffle, uniqBy } from '../util';
import type { Line, Verification, Verified } from '../verify';
import { verifyText } from '../verify';
import { capNew, fitMicro, isMicro, packMeaningQuestion, packReading } from './micro';
import { meaningQuestions, packSentences } from './pack-sentences';

/** StoryContent plus how it was verified (extra field; see the tutor team's contract note). */
export type VerifiedStoryContent = StoryContent & { verification: Verification };

type TextKind = 'story' | 'culture' | 'speedread';

export async function realiseText(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
): Promise<VerifiedStoryContent> {
  const lang = plan.lang;
  const kind = plan.kind as TextKind;
  const lex = await ctx.packs.lexicon(lang);

  let culture: CultureNote | undefined;
  let slang: SlangEntry | undefined;
  if (kind === 'culture') {
    if (plan.seed.slangId)
      slang = (await ctx.packs.slang(lang)).find((s) => s.id === plan.seed.slangId);
    if (!slang && plan.seed.cultureId)
      culture = (await ctx.packs.culture(lang)).find((c) => c.id === plan.seed.cultureId);
    if (!slang && !culture) {
      throw new TutorError(
        'missing-content',
        `No vetted culture note or slang entry for this activity (${plan.seed.slangId ?? plan.seed.cultureId ?? 'no seed'}).`,
      );
    }
  }

  const terms = termsFor(lang, lex, culture, slang);
  const base = { culture, slang, terms };

  if (ctx.model && !(slang && slang.offensiveness >= 3)) {
    try {
      const made = await generate(ctx, plan, state, context, lex, base);
      if (made) return made;
    } catch (error) {
      if (isAbort(error)) throw error;
      // fall through to the packs
    }
  }

  const fallback = await fromPacks(ctx, plan, state, context, lex, base);
  if (fallback) return fallback;
  if (kind === 'speedread')
    throw new TutorError(
      'not-enough-material',
      'There are too few sentences this learner fully knows to build a speed read yet.',
      'Read or review a little more first — fluency practice only uses language you already know.',
    );
  if (!ctx.model)
    throw new TutorError(
      'needs-model',
      'There is not enough pack material at this level to build a text without a model.',
      NEEDS_MODEL_HINT,
    );
  throw new TutorError(
    'unverifiable',
    "The model could not produce a text inside this learner's vocabulary, and the packs have nothing suitable to fall back on.",
    'Try again, or connect a stronger model.',
  );
}

interface Seeds {
  culture?: CultureNote;
  slang?: SlangEntry;
  terms: GlossTerm[];
}

function termsFor(
  lang: LangCode,
  lex: LexIndex,
  culture?: CultureNote,
  slang?: SlangEntry,
): GlossTerm[] {
  if (slang) return [{ text: slang.term, en: slang.meaning, rom: slang.rom, itemId: slang.id }];
  if (!culture) return [];
  return culture.keyTerms.map((term) => {
    const entry = lex.byForm.get(normKey(lang, term.text))?.[0];
    return {
      text: term.text,
      en: term.en,
      rom: term.rom,
      itemId: entry?.id ?? lexId(lang, term.text, 'phrase'),
    };
  });
}

/* ───────────────────────────── model path ───────────────────────────── */

async function generate(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
  lex: LexIndex,
  seeds: Seeds,
): Promise<VerifiedStoryContent | null> {
  const model = ctx.model;
  if (!model) return null;
  const lang = plan.lang;
  const kind = plan.kind as TextKind;
  const random = rng(`${plan.id}:text`);
  const micro = isMicro(plan) && !seeds.slang;
  const names = shuffle(CHARACTER_NAMES[lang], random).slice(0, 2);
  // Only stories introduce the plan's new words; culture texts introduce the note's key terms, fluency texts nothing.
  const newEntries =
    kind === 'story'
      ? (await entriesFor(ctx, lang, plan.newItemIds)).slice(
          0,
          Math.max(0, plan.constraints.maxNewItems),
        )
      : [];
  const reviewEntries = (await entriesFor(ctx, lang, plan.reviewItemIds)).slice(0, 10);
  // Slang lives in conversation (for Arabic that means Egyptian, unless the entry says otherwise); everything else here is reading.
  const variety = varietyOf(
    lang,
    seeds.slang ? 'conversation' : 'reading',
    seeds.culture?.keyTerms[0]?.variety ?? seeds.slang?.example.variety,
  );
  const dialogue = !!seeds.slang || (kind !== 'culture' && hash32(plan.id) % 3 === 0);

  const brief: TextBrief = {
    kind: seeds.slang ? 'slang' : kind,
    lang,
    variety,
    pitch: await buildPitch(ctx, lang, state, context),
    lengthTokens: plan.constraints.lengthTokens,
    vowelling: plan.constraints.vowelling,
    rom: wantsRom(lang, plan.constraints.romanization),
    dialogue,
    names,
    micro,
    // A culture text is built around the note's key terms: as many as the plan has room for.
    newWords: seeds.culture
      ? seeds.culture.keyTerms.slice(0, newCap(plan)).map((t) => ({ word: t.text, en: t.en }))
      : newEntries.map((e) => ({ word: e.lemma, en: glossOf(e) ?? '' })),
    reviewWords: reviewEntries.map((e) => e.lemma),
    topic: (plan.seed.interests ?? context.interests)[0],
    culture: seeds.culture,
    slang: seeds.slang,
  };

  let last: TextOut | null = null;
  const toLines = (out: TextOut): Line[] =>
    out.lines.map((l) => ({
      text: l.text,
      en: l.en,
      rom: l.rom,
      speaker: dialogue ? l.speaker : undefined,
    }));
  const maxTokens = capFor(lang, clamp(plan.constraints.lengthTokens * 12 + 300, 500, 2400));

  const first = async (): Promise<Line[]> => {
    try {
      last = await ask(model, {
        id: textPrompt.id,
        messages: textPrompt.build(brief),
        schema: textPrompt.schema({ rom: brief.rom, speaker: dialogue }),
        temperature: 0.8,
        maxTokens,
      });
    } catch (error) {
      if (!isBadOutput(error)) throw error;
      // The model cannot do JSON at all: ask for "sentence | meaning" lines instead.
      let truncated = false;
      const raw = await model.generateText({
        messages: textPrompt.plain(brief),
        temperature: 0.8,
        maxTokens,
        onFinish: (info) => {
          truncated = info.truncated;
        },
      });
      // Cut off by the token limit: the line it was writing is not a whole one.
      last = textPrompt.parsePlain(
        truncated ? raw.slice(0, Math.max(0, raw.lastIndexOf('\n'))) : raw,
      );
      if (!last) throw error;
    }
    return toLines(last);
  };

  const wantLemmas = new Map(newEntries.map((e) => [e.id, e.lemma]));
  const verified = await verifyText(ctx.annotator, {
    lang,
    state,
    min: plan.constraints.coverage[0],
    policy: kind === 'speedread' ? 'drop' : 'gloss',
    annotate: {
      newItemIds: new Set(newEntries.map((e) => e.id)),
      names: CHARACTER_NAMES[lang],
      terms: seeds.terms,
      romanization: plan.constraints.romanization,
      variety,
    },
    want: newEntries.map((e) => e.id),
    check: seeds.culture ? factCheck(lang, seeds.culture) : undefined,
    repairUnknown: !brief.pitch.beginner,
    first,
    repair: async (problem) => {
      const named = { ...problem, missing: problem.missing.map((id) => wantLemmas.get(id) ?? id) };
      last = await ask(model, {
        id: `${textPrompt.id}-repair`,
        messages: textPrompt.repair(brief, last, named),
        schema: textPrompt.schema({ rom: brief.rom, speaker: dialogue }),
        temperature: 0.5,
        maxTokens,
      });
      return toLines(last);
    },
  });

  if (!verified.ok) return null;
  if (micro) {
    // Rule 3 for beginners: two short sentences, five never-met words at most. A text that
    // cannot be cut down to that is not shown; the packs take over.
    const kept = fitMicro(lang, state, verified.sentences);
    if (!kept) return null;
    if (kept.length < verified.sentences.length) {
      const keptTokens = new Set(kept.flatMap((s) => s.tokens));
      verified.sentences = kept;
      verified.glossed = verified.glossed.filter((token) => keptTokens.has(token));
      verified.coverage = ctx.annotator.coverage(kept);
    }
  }
  // A fluency text that lost most of its lines is no longer a text; use the packs instead.
  if (
    kind === 'speedread' &&
    verified.sentences.reduce((n, s) => n + countTokens(lang, s.text), 0) <
      Math.min(20, plan.constraints.lengthTokens * 0.5)
  )
    return null;

  const title = await titleFor(ctx, plan, state, seeds, last as TextOut | null);
  const b = textDifficulty(lex, verified.sentences, plan.level);
  const count =
    seeds.slang || kind === 'speedread' || micro
      ? 1
      : plan.constraints.lengthTokens > 60
        ? 3
        : 2;
  const questions =
    (await modelQuestions(ctx, plan, state, verified.sentences, count, b, variety)) ??
    meaningQuestions(plan, verified.sentences, count, b);

  return assemble(ctx, plan, state, lex, seeds, verified, title, questions);
}

/** Numbers and proper names in a culture text must come from the note — nothing invented. */
export function factCheck(lang: LangCode, note: CultureNote): (line: Line) => string[] {
  const source = [
    note.title,
    note.en,
    note.region.place ?? '',
    note.region.country,
    ...note.keyTerms.flatMap((t) => [t.text, t.en]),
  ].join(' ');
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const folded = fold(source);
  const sourceWords = new Set(folded.match(/[\p{L}]+/gu) ?? []);
  const numberWords = [
    'zero',
    'one',
    'two',
    'three',
    'four',
    'five',
    'six',
    'seven',
    'eight',
    'nine',
    'ten',
    'eleven',
    'twelve',
  ];
  const plainNumbers = (s: string) =>
    s.normalize('NFKC').replace(/(?<=\p{Nd})[,.\u066C\u00A0 ](?=\p{Nd}{3}(?!\p{Nd}))/gu, '');
  const sourceNumbers = new Set(plainNumbers(source).match(/\p{Nd}+/gu) ?? []);
  numberWords.forEach((word, n) => {
    if (sourceWords.has(word)) sourceNumbers.add(String(n));
  });
  const hasPrefix = (word: string) => {
    const w = fold(word);
    if (sourceWords.has(w)) return true;
    if (w.length < 4) return false;
    const stem = w.slice(0, Math.max(3, Math.min(5, w.length - 2)));
    for (const s of sourceWords) if (s.startsWith(stem)) return true;
    return false;
  };
  // The language's own name is always sayable ("in Spanish, this is called…"); a country is not, unless the note names it.
  const ALWAYS = new Set([
    'i',
    "i'm",
    "i'll",
    "i've",
    'ok',
    ...LANGUAGES[lang].name.toLowerCase().split(/\s+/),
  ]);

  return (line) => {
    const bad: string[] = [];
    for (const n of plainNumbers(`${line.text} ${line.en}`).match(/\p{Nd}+/gu) ?? []) {
      const western = n.replace(/\p{Nd}/gu, (d) => String(digitValue(d)));
      if (!sourceNumbers.has(n) && !sourceNumbers.has(western)) bad.push(n);
    }
    // Proper nouns show up reliably in the English meaning, whatever the target script.
    const words = line.en.match(/[\p{L}'’]+/gu) ?? [];
    words.forEach((word, i) => {
      if (i === 0 || !/^\p{Lu}/u.test(word)) return;
      const prev = line.en.slice(0, line.en.indexOf(word)).trimEnd();
      if (/[.!?:"“]$/.test(prev)) return; // sentence-initial inside the line
      if (ALWAYS.has(word.toLowerCase()) || hasPrefix(word.replace(/['’]s$/, ''))) return;
      bad.push(word);
    });
    return [...new Set(bad)];
  };
}

function digitValue(digit: string): number {
  const cp = digit.codePointAt(0) ?? 48;
  // Unicode decimal digits come in contiguous runs of ten starting at a "zero".
  for (const zero of [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xff10])
    if (cp >= zero && cp <= zero + 9) return cp - zero;
  return 0;
}

async function titleFor(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  seeds: Seeds,
  out: TextOut | null,
): Promise<Text> {
  const lang = plan.lang;
  const english =
    seeds.culture?.title ??
    (seeds.slang ? `“${seeds.slang.term}”` : cleanLine(out?.title_en ?? '')) ??
    '';
  const candidate = seeds.slang ? seeds.slang.term : cleanLine(out?.title ?? '');
  const fallbackEn =
    english || instruction(plan.kind === 'speedread' ? 'speedread' : 'reading', lang).en;
  if (candidate) {
    const tokens = await ctx.annotator.tokens(lang, candidate, state, {
      names: CHARACTER_NAMES[lang],
      terms: seeds.terms,
      newItemIds: new Set(plan.newItemIds),
    });
    const readable = tokens.every((t) => !t.isWord || t.known || t.isNew);
    if (readable || seeds.slang) {
      const title: Text = { text: candidate, en: fallbackEn };
      const rom = seeds.slang?.rom ?? (await ctx.annotator.romanize(lang, candidate));
      if (rom) title.rom = rom;
      const variety = varietyOf(
        lang,
        seeds.slang ? 'conversation' : 'reading',
        seeds.slang?.example.variety,
      );
      if (variety) title.variety = variety;
      return title;
    }
  }
  // A title the learner cannot read is shown in English instead.
  return { text: fallbackEn, en: fallbackEn };
}

/** Difficulty of a comprehension question about this text: the 90th-percentile word, bounded near the plan level. */
function textDifficulty(lex: LexIndex, sentences: readonly Sentence[], level: number): number {
  const bs = sentences
    .flatMap((s) =>
      s.tokens.filter((t) => t.isWord).map((t) => lex.byId.get(t.itemIds[0] ?? '')?.b),
    )
    .filter((b): b is number => typeof b === 'number');
  const p90 = quantile(bs, 0.9) ?? level;
  return round(clamp(p90, Math.max(0.3, level - 1), level + 1), 2);
}

async function modelQuestions(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  sentences: readonly Sentence[],
  count: number,
  b: number,
  variety: string | undefined,
): Promise<ComprehensionQuestion[] | null> {
  const model = ctx.model;
  if (!model || !sentences.length) return null;
  const lang = plan.lang;
  // In the target language from A2 (level ≥ 2); in English before that.
  const inTarget = plan.level >= 2;
  const out = await attempt(() =>
    ask(model, {
      id: questionsPrompt.id,
      messages: questionsPrompt.build({
        lang,
        variety,
        cefr: cefrOf(plan.level),
        count,
        inTarget,
        lines: sentences.map((s) => ({ text: s.text, en: s.en })),
      }),
      schema: questionsPrompt.schema(inTarget),
      temperature: 0.4,
      maxTokens: capFor(lang, 900),
    }),
  );
  if (!out) return null;
  const random = rng(`${plan.id}:q`);
  const questions: ComprehensionQuestion[] = [];
  for (const q of out.questions.slice(0, count)) {
    const built = await buildQuestion(ctx, plan, state, q, inTarget, random, questions.length, b);
    if (built) questions.push(built);
  }
  if (!questions.length) return null;

  // Blind second pass: keep a question only if the model, answering it cold, agrees with its own key.
  const check = await attempt(() =>
    ask(model, {
      id: answerCheckPrompt.id,
      messages: answerCheckPrompt.build({
        lang,
        lines: sentences.map((s) => ({ text: s.text, en: s.en })),
        questions: questions.map((q) => ({
          q: q.question.text,
          options: q.options.map((o) => o.text),
        })),
      }),
      schema: answerCheckPrompt.schema,
      temperature: 0,
      maxTokens: 120,
    }),
  );
  if (!check) return null; // unverified keys are not used: the caller builds meaning questions locally
  const picked = (answer: string | undefined) => {
    const letter = /^\W*([abc])\b/i.exec(answer ?? '')?.[1]?.toLowerCase();
    return letter ? 'abc'.indexOf(letter) : -1;
  };
  const agreed = questions.filter((q, i) => picked(check.answers[i]) === q.answerIndex);
  return agreed.length ? agreed : null;
}

async function buildQuestion(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  q: QuestionOut,
  inTarget: boolean,
  random: () => number,
  index: number,
  b: number,
): Promise<ComprehensionQuestion | null> {
  const letter = /[abc]/i.exec(q.answer ?? '')?.[0]?.toLowerCase() as 'a' | 'b' | 'c' | undefined;
  if (!letter || !q.q?.trim()) return null;
  const raw = (['a', 'b', 'c'] as const).map((key) => ({
    key,
    text: cleanLine(q[key] ?? ''),
    en: cleanLine(q[`${key}_en`] ?? ''),
  }));
  if (raw.some((o) => !o.text) || new Set(raw.map((o) => o.text.toLowerCase())).size < 3)
    return null;

  let useTarget = inTarget && !!q.q_en?.trim() && raw.every((o) => o.en);
  if (useTarget) {
    // Target-language questions are input too: if the learner cannot read one, ask it in English.
    const tokens = (
      await Promise.all(
        [q.q, ...raw.map((o) => o.text)].map((t) =>
          ctx.annotator.tokens(plan.lang, t, state, {
            names: CHARACTER_NAMES[plan.lang],
            newItemIds: new Set(plan.newItemIds),
          }),
        ),
      )
    ).flat();
    if (ctx.engine.coverage(tokens) + 1e-9 < plan.constraints.coverage[0]) useTarget = false;
  }
  if (inTarget && !useTarget && !(q.q_en?.trim() && raw.every((o) => o.en))) return null;

  const text = async (target: string, en: string): Promise<Text> => {
    if (!useTarget) return { text: en, en };
    const t: Text = { text: target, en };
    const rom = await ctx.annotator.romanize(plan.lang, target);
    if (rom) t.rom = rom;
    return t;
  };
  const english = (target: string, en: string | undefined) =>
    inTarget ? (en ?? '').trim() : target;
  const shuffled = shuffle(raw, random);
  const options: Text[] = [];
  for (const o of shuffled) options.push(await text(o.text, english(o.text, o.en)));
  return {
    question: await text(cleanLine(q.q), english(cleanLine(q.q), q.q_en)),
    options,
    answerIndex: shuffled.findIndex((o) => o.key === letter),
    skill: inputSkill(plan, index),
    b,
  };
}

function cefrOf(level: number): string {
  return ['pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'][clamp(Math.floor(level), 0, 6)] as string;
}

/* ───────────────────────────── assembly ───────────────────────────── */

/**
 * How many words this text may present as new. A slang entry is always the one new thing; a
 * plan from before culture texts carried their own room still gets a note's first few terms.
 */
function newCap(plan: ActivityPlan, seeds?: Seeds): number {
  const cap = Math.max(0, plan.constraints.maxNewItems);
  if (seeds?.slang) return Math.max(1, cap);
  if (plan.kind === 'culture') return cap > 0 ? cap : CULTURE_TERMS_DEFAULT;
  return cap;
}
const CULTURE_TERMS_DEFAULT = 5;

async function assemble(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  lex: LexIndex,
  seeds: Seeds,
  verified: Pick<Verified, 'sentences' | 'coverage' | 'glossed' | 'verification'>,
  title: Text,
  questions: ComprehensionQuestion[],
): Promise<VerifiedStoryContent> {
  const lang = plan.lang;
  const tokens = verified.sentences.flatMap((s) => s.tokens);
  const seen = new Set(tokens.flatMap((t) => t.itemIds));
  const newItems: StoryContent['newItems'] = [];

  const push = async (itemId: string, entry: LexEntry | null, text: Text) => {
    const item: StoryContent['newItems'][number] = { itemId, entry, text };
    if (entry?.emoji) item.emoji = entry.emoji;
    const image = await ctx.packs.image(lang, entry?.imageId, null);
    if (image) item.image = image;
    newItems.push(item);
  };
  const textOf = (entry: LexEntry): Text => {
    const t: Text = { text: entry.lemma, en: entry.glosses.slice(0, 2).join(', ') };
    if (entry.rom) t.rom = entry.rom;
    return t;
  };

  if (plan.kind === 'story') {
    for (const id of plan.newItemIds) {
      const entry = lex.byId.get(id);
      if (entry && seen.has(id)) await push(id, entry, textOf(entry));
    }
  }
  for (const term of seeds.terms) {
    if (!seen.has(term.itemId)) continue;
    const t: Text = { text: term.text, en: term.en };
    if (term.rom) t.rom = term.rom;
    await push(term.itemId, lex.byId.get(term.itemId) ?? null, t);
  }
  for (const token of verified.glossed) await pushGlossed(lang, lex, token, push);

  // The text presents at most `maxNewItems` words as new to learn: what it was built around
  // first, then words that only had to be glossed. The rest keep their gloss and lose the flag.
  const builtAround = [
    ...(plan.kind === 'story' ? plan.newItemIds : []),
    ...seeds.terms.map((term) => term.itemId),
  ];
  const shown = capNew(lang, state, verified.sentences, builtAround, newCap(plan, seeds));

  const content: VerifiedStoryContent = {
    kind: plan.kind as TextKind,
    title,
    sentences: verified.sentences,
    questions,
    coverage: round(verified.coverage, 4),
    newItems: uniqBy(newItems, (n) => n.itemId).filter((n) => shown.has(n.itemId)),
    verification: verified.verification,
  };
  if (seeds.culture) {
    content.culture = seeds.culture;
    content.provenance = { asOf: seeds.culture.asOf, sources: seeds.culture.sources };
    const image = await ctx.packs.image(lang, seeds.culture.imageId, seeds.culture.region.country);
    if (image) content.image = image;
  }
  if (seeds.slang) {
    content.slang = seeds.slang;
    content.provenance = { asOf: seeds.slang.asOf, sources: seeds.slang.sources };
  }
  return content;
}

async function pushGlossed(
  lang: LangCode,
  lex: LexIndex,
  token: TextToken,
  push: (itemId: string, entry: LexEntry | null, text: Text) => Promise<void>,
): Promise<void> {
  const itemId = token.itemIds[0] ?? lexId(lang, token.surface, 'other');
  const entry = lex.byId.get(itemId) ?? null;
  const text: Text = { text: entry?.lemma ?? token.surface, en: token.gloss ?? '' };
  const rom = entry?.rom ?? token.rom;
  if (rom) text.rom = rom;
  if (text.en) await push(itemId, entry, text);
}

/* ───────────────────────────── pack fallback ───────────────────────────── */

async function fromPacks(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
  lex: LexIndex,
  seeds: Seeds,
): Promise<VerifiedStoryContent | null> {
  const lang = plan.lang;
  let sentences: Sentence[];
  let title: Text;
  let glossed: TextToken[] = [];
  let short = false;

  if (seeds.slang) {
    // The vetted example is the whole text: nothing is invented around it.
    const ex = seeds.slang.example;
    sentences = [
      await ctx.annotator.sentence(lang, ex.text, state, {
        en: ex.en,
        rom: ex.rom,
        terms: seeds.terms,
        ...styleOf(plan, 'conversation', ex.variety),
      }),
    ];
    title = { text: seeds.slang.term, en: `“${seeds.slang.term}”` };
    if (seeds.slang.rom) title.rom = seeds.slang.rom;
  } else if (seeds.culture) {
    // Without a model the note itself is read in English; its key terms are the target-language
    // input — as many as the plan has room for (five below A1).
    sentences = [];
    for (const term of seeds.culture.keyTerms.slice(0, newCap(plan)))
      sentences.push(
        await ctx.annotator.sentence(lang, term.text, state, {
          en: term.en,
          rom: term.rom,
          terms: seeds.terms,
          ...styleOf(plan, 'reading', term.variety),
        }),
      );
    title = { text: seeds.culture.title, en: seeds.culture.title };
  } else {
    // A reading planned for the packs (no model), and any beginner's reading: a few example
    // sentences around the plan's words, every unknown word glossed.
    const reading =
      plan.kind === 'story' && (!plan.needsModel || isMicro(plan))
        ? await packReading(ctx, plan, state, lex)
        : null;
    if (reading) {
      sentences = reading.sentences;
      glossed = reading.glossed;
      short = true;
    } else {
      // Below A1 nothing longer is shown: a text the learner cannot read is not a fallback.
      if (isMicro(plan)) return null;
      const maxTokens = Math.max(12, plan.constraints.lengthTokens);
      sentences = await packSentences(ctx, plan, state, context, {
        min: plan.constraints.coverage[0],
        maxTokens,
        maxSentences: clamp(Math.round(maxTokens / 6), 3, 14),
      });
      if (sentences.length < 2) return null;
    }
    const key = plan.kind === 'speedread' ? 'speedread' : 'reading';
    title = instruction(key, lang, await ctx.annotator.romanize(lang, instruction(key, lang).text));
  }

  const coverage = ctx.annotator.coverage(sentences);
  const b = textDifficulty(lex, sentences, plan.level);
  const questions =
    seeds.slang || seeds.culture
      ? []
      : short
        ? packMeaningQuestion(plan, lex, sentences, b)
        : meaningQuestions(plan, sentences, plan.kind === 'speedread' ? 1 : 2, b);
  const verification: Verification = {
    source: 'pack',
    attempts: 0,
    repaired: false,
    rawCoverage: coverage,
    extraGlossed: [],
    droppedLines: 0,
    inBand: coverage + 1e-9 >= plan.constraints.coverage[0],
  };
  return assemble(
    ctx,
    plan,
    state,
    lex,
    seeds,
    { sentences, coverage, glossed, verification },
    title,
    questions,
  );
}
