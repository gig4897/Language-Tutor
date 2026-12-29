/**
 * Reviews: spaced retrieval of due items, sentence-embedded and interleaved (rules 4 and 5).
 *
 * Works entirely from the packs: lexicon examples, grammar drills, chunks, the slang store.
 * A connected model is used for one thing only — a carrier sentence for words that have no
 * example — and each such sentence is checked before use.
 *
 * Prompt mix: at least 70% of prompts require recall or production (cloze, produce, speak,
 * read-aloud, trace). Recognition prompts (recognize, listen) are used for an item's first two
 * exposures and for a little listening practice, never beyond 30% of the set. There are no
 * word banks: ReviewPrompt carries no options at all.
 *
 * New items (`plan.newItemIds`, the engine's no-model "first words" plan) are not tested cold.
 * Each is first MET — its sentence with the word glossed, and its emoji or image — and a few
 * prompts later recalled once, with a hint on offer (rule 3: context first). A meeting is a
 * presentation, so it is not counted in the recall share; it carries `intro` to tell it apart.
 */
import { LANGUAGES } from '@/contracts';
import type {
  ActivityPlan,
  ImageAsset,
  ItemKind,
  ItemState,
  LangCode,
  LearnerContext,
  LearnerState,
  LexEntry,
  PromptKind,
  ReviewContent,
  ReviewPrompt,
  Sentence,
  Skill,
  Text,
  TextToken,
} from '@/contracts';
import { ask, attempt, buildPitch, capFor, entryVariety, styleOf } from '../ctx';
import type { Ctx } from '../ctx';
import { TutorError } from '../errors';
import { glossOf } from '../packs';
import type { LexIndex } from '../packs';
import { carriersPrompt } from '../prompts/review';
import { varietyOf, wantsRom } from '../prompts/shared';
import { mergeSpan, normKey, tokenOffsets } from '../text';
import { kindOfId, rng, shuffle, uniq } from '../util';

export const RECALL_KINDS: ReadonlySet<PromptKind> = new Set([
  'cloze',
  'produce',
  'speak',
  'read-aloud',
  'trace',
]);
export const MAX_RECOGNITION_SHARE = 0.3;
/** The gap marker in authored grammar drills. */
const GAP = '____';
/** How many other prompts should come between meeting a new item and recalling it. */
const MEET_TO_RECALL_GAP = 2;

/**
 * The first meeting with a new item: a `recognize` prompt whose sentence shows the word glossed,
 * plus what to present with it. (`intro` is beyond the ReviewPrompt contract.)
 */
export type FirstMeetingPrompt = ReviewPrompt & {
  intro: { text: Text; entry: LexEntry | null; emoji?: string; image?: ImageAsset };
};

export function isFirstMeeting(prompt: ReviewPrompt): prompt is FirstMeetingPrompt {
  return 'intro' in prompt && !!(prompt as FirstMeetingPrompt).intro;
}

/** Annotation options for this plan: its style, and its new items flagged wherever they appear. */
function style(plan: ActivityPlan, use: 'reading' | 'conversation', explicit?: string) {
  return { ...styleOf(plan, use, explicit), newItemIds: new Set(plan.newItemIds) };
}

/** Everything needed to turn one due item into a prompt, before the prompt kind is chosen. */
export interface Carrier {
  itemId: string;
  kind: ItemKind;
  sentence: Sentence;
  /** Token carrying the item, when the sentence is more than the item itself. */
  gapIndex?: number;
  /** What the learner must supply for recall prompts (as used, then the lemma). */
  answers: string[];
  /** English meaning(s), for cues and for recognition answers. */
  meanings: string[];
  hintRom?: string;
  /** Cue for produce / speak prompts when the meanings are not the right cue (the learner's own errors). */
  cue?: string;
  /** True when recognition makes no sense for this item (a corrected sentence of the learner's own). */
  recallOnly?: boolean;
  recall: PromptKind[];
  recognition: PromptKind[];
  /** True for items that must never be practised productively (offensive slang, sound contrasts). */
  receptiveOnly: boolean;
}

export async function realiseReview(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
): Promise<ReviewContent> {
  const lang = plan.lang;
  const lex = await ctx.packs.lexicon(lang);
  // New means never met: an item listed as both new and due is met first, unless it already has been.
  const newIds = uniq(plan.newItemIds).filter((id) => !state.items.get(id)?.encounters);
  const ids = uniq([
    ...plan.reviewItemIds,
    ...plan.newItemIds.filter((id) => state.items.get(id)?.encounters),
  ]).filter((id) => !newIds.includes(id));
  const carriers = await carriersFor(ctx, plan, state, context, lex, ids);
  const fresh = await carriersFor(ctx, plan, state, context, lex, newIds);

  if (!carriers.length && !fresh.length)
    throw new TutorError(
      'missing-content',
      "None of the items in this review could be found in the packs or the learner's own items.",
    );
  const regular = carriers.length ? assignPrompts(plan, state, carriers) : [];
  if (!fresh.length) return { kind: 'review', prompts: regular };

  const firsts: Array<{ meet: ReviewPrompt; recall: ReviewPrompt }> = [];
  for (const carrier of fresh) {
    firsts.push(await firstMeeting(ctx, plan, state, lex, carrier));
  }
  return { kind: 'review', prompts: weave(firsts, regular) };
}

/** A carrier for each id that can be found, in order; ids that exist nowhere are skipped. */
async function carriersFor(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
  lex: LexIndex,
  ids: readonly string[],
): Promise<Carrier[]> {
  const found = new Map<string, Carrier>();
  const bare: Array<{ id: string; lemma: string; en: string; rom?: string }> = [];
  for (const id of ids) {
    const built = await carrierFor(ctx, plan, state, lex, id);
    if (built === 'bare') {
      const entry = lex.byId.get(id);
      const snapshot = state.items.get(id)?.snapshot;
      const lemma = entry?.lemma ?? snapshot?.text;
      const en = glossOf(entry) ?? snapshot?.en;
      if (lemma && en) bare.push({ id, lemma, en, rom: entry?.rom ?? snapshot?.rom });
    } else if (built) found.set(id, built);
    else {
      // Not in the packs: an error the engine turned into an item, or something the learner captured.
      const fromSnapshot = await snapshotCarrier(ctx, plan, state, id);
      if (fromSnapshot) found.set(id, fromSnapshot);
    }
  }
  if (bare.length) {
    for (const carrier of await carriersFromModel(ctx, plan, state, context, lex, bare))
      found.set(carrier.itemId, carrier);
  }
  return ids.map((id) => found.get(id)).filter((c): c is Carrier => !!c);
}

/* ───────────────────────────── new items: meet, then recall ───────────────────────────── */

async function firstMeeting(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  lex: LexIndex,
  carrier: Carrier,
): Promise<{ meet: ReviewPrompt; recall: ReviewPrompt }> {
  const lang = plan.lang;
  const item = state.items.get(carrier.itemId);
  const entry = lex.byId.get(carrier.itemId) ?? null;
  const shown =
    carrier.gapIndex === undefined ? undefined : carrier.sentence.tokens[carrier.gapIndex];

  const text: Text = entry
    ? { text: entry.lemma, en: entry.glosses.slice(0, 2).join(', ') }
    : {
        text: carrier.answers[0] ?? carrier.sentence.text,
        en: carrier.meanings[0] ?? carrier.cue ?? '',
      };
  const rom = entry?.rom ?? carrier.hintRom;
  if (rom) text.rom = rom;
  const intro: FirstMeetingPrompt['intro'] = { text, entry };
  if (entry?.emoji) intro.emoji = entry.emoji;
  const image = await ctx.packs.image(lang, entry?.imageId, null);
  if (image) intro.image = image;

  // Meeting: the sentence is read (and heard), the word is glossed — nothing is hidden.
  if (shown && !shown.gloss && text.en) shown.gloss = text.en;
  const meet: FirstMeetingPrompt = {
    ...buildPrompt(
      lang,
      { ...carrier, meanings: carrier.meanings.length ? carrier.meanings : [text.en] },
      'recognize',
      item,
      true,
    ),
    intro,
  };

  // Recall: once, a little later, in another sentence if the packs have one, with a hint on offer.
  const again = await carrierFor(ctx, plan, state, lex, carrier.itemId, carrier.sentence.text);
  const other = again && again !== 'bare' ? again : carrier;
  const canSpeak = plan.skills.length === 0 || plan.skills.includes('speaking');
  const canWrite = plan.skills.length === 0 || plan.skills.includes('writing');
  const easy: PromptKind[] =
    canWrite || !canSpeak
      ? ['cloze', 'produce', 'trace', 'speak', 'read-aloud']
      : ['speak', 'read-aloud', 'cloze', 'produce'];
  // Items taught for understanding only (rude slang, sound contrasts) are recognised again, never produced.
  const allowed = other.receptiveOnly
    ? []
    : other.recall.filter((k) => (k === 'speak' || k === 'read-aloud' ? canSpeak : true));
  const kind =
    easy.find((k) => allowed.includes(k)) ??
    (other.recognition.includes('listen') ? 'listen' : 'recognize');
  return { meet, recall: buildPrompt(lang, other, kind, item, true) };
}

/** Meetings first, each recall a few prompts after its meeting, due reviews in between. */
function weave(
  firsts: Array<{ meet: ReviewPrompt; recall: ReviewPrompt }>,
  regular: ReviewPrompt[],
): ReviewPrompt[] {
  const out: ReviewPrompt[] = [];
  const pending: Array<{ prompt: ReviewPrompt; readyAt: number }> = [];
  let m = 0;
  let r = 0;
  while (m < firsts.length || r < regular.length || pending.length) {
    const ready = pending.findIndex((p) => out.length >= p.readyAt);
    if (ready >= 0) out.push((pending.splice(ready, 1)[0] as { prompt: ReviewPrompt }).prompt);
    else if (m < firsts.length && pending.length < 3) {
      const first = firsts[m++] as { meet: ReviewPrompt; recall: ReviewPrompt };
      out.push(first.meet);
      pending.push({ prompt: first.recall, readyAt: out.length + MEET_TO_RECALL_GAP });
    } else if (r < regular.length) out.push(regular[r++] as ReviewPrompt);
    else out.push((pending.shift() as { prompt: ReviewPrompt }).prompt);
  }
  return out;
}

/* ───────────────────────────── carriers ───────────────────────────── */

async function carrierFor(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  lex: LexIndex,
  id: string,
  /** A sentence already used for this item in this set: pick another if there is one. */
  avoidText?: string,
): Promise<Carrier | 'bare' | null> {
  const lang = plan.lang;
  const kind = kindOfId(id);
  const variation =
    (state.items.get(id)?.encounters ?? 0) +
    (state.items.get(id)?.lapses ?? 0) +
    (avoidText ? 1 : 0);

  if (kind === 'lex') {
    const entry = lex.byId.get(id);
    if (!entry) return state.items.get(id)?.snapshot ? 'bare' : null;
    let best: { sentence: Sentence; gap: number; score: number } | undefined;
    const examples = entry.examples ?? [];
    for (let i = 0; i < examples.length; i++) {
      const ex = examples[(i + variation) % examples.length];
      if (!ex) continue;
      const sentence = await ctx.annotator.sentence(lang, ex.text, state, {
        en: ex.en,
        rom: ex.rom,
        ...style(plan, 'reading', entryVariety(entry)),
      });
      const gap = findItemToken(lang, sentence, id, [entry.lemma, ...(entry.forms ?? [])]);
      if (gap < 0) continue;
      const others = sentence.tokens.filter((t, k) => t.isWord && k !== gap);
      const fresh = avoidText && sentence.text === avoidText ? -1 : 0;
      const score =
        (others.length ? others.filter((t) => t.known).length / others.length : 1) + fresh;
      if (!best || score > best.score + 1e-9) best = { sentence, gap, score };
    }
    if (!best) return 'bare';
    const surface = best.sentence.tokens[best.gap]?.surface ?? entry.lemma;
    return {
      itemId: id,
      kind: 'lex',
      sentence: best.sentence,
      gapIndex: best.gap,
      answers: uniq([surface, entry.lemma]),
      meanings: entry.glosses,
      hintRom: hintRomFor(lang, best.sentence.tokens[best.gap], entry),
      recall: ['cloze', 'produce', 'speak'],
      recognition: ['recognize', 'listen'],
      receptiveOnly: false,
    };
  }

  if (kind === 'gram') {
    const point = (await ctx.packs.grammar(lang)).find((g) => g.id === id);
    if (!point) return null;
    const drill = point.drills.length ? point.drills[variation % point.drills.length] : undefined;
    if (drill && drill.text.includes(GAP)) {
      // The drill is used exactly as authored: no-break spaces stay, and an elided answer stays
      // attached to the next word ("____amie" + "l'" → "l'amie", with only "l'" hidden).
      const built = await drillSentence(ctx, plan, state, drill, id, point.variety);
      const sentence = built?.sentence;
      const gap = built?.gap ?? -1;
      if (sentence && gap >= 0) {
        return {
          itemId: id,
          kind: 'gram',
          sentence,
          gapIndex: gap,
          answers: [drill.answer],
          meanings: [drill.en],
          recall: ['cloze', 'speak'],
          recognition: [],
          receptiveOnly: false,
        };
      }
    }
    const ex = point.examples[variation % point.examples.length];
    if (!ex) return null;
    const sentence = await ctx.annotator.sentence(lang, ex.text, state, {
      en: ex.en,
      rom: ex.rom,
      ...style(plan, 'reading', ex.variety ?? point.variety),
    });
    return {
      itemId: id,
      kind: 'gram',
      sentence,
      answers: [ex.text],
      meanings: [ex.en],
      hintRom: ex.rom,
      recall: ['produce', 'speak'],
      recognition: ['listen'],
      receptiveOnly: false,
    };
  }

  if (kind === 'chunk') {
    const chunk = (await ctx.packs.chunks(lang)).find((c) => c.id === id);
    if (!chunk) return null;
    const sentence = await ctx.annotator.sentence(lang, chunk.text, state, {
      en: chunk.en,
      rom: chunk.rom,
      ...style(plan, 'conversation', chunk.variety),
    });
    return {
      itemId: id,
      kind: 'chunk',
      sentence,
      answers: [chunk.text],
      meanings: [chunk.en],
      hintRom: chunk.rom,
      recall: ['produce', 'speak'],
      recognition: ['listen', 'recognize'],
      receptiveOnly: chunk.register === 'vulgar',
    };
  }

  if (kind === 'slang') {
    const entry = (await ctx.packs.slang(lang)).find((s) => s.id === id);
    if (!entry) return null;
    const sentence = await ctx.annotator.sentence(lang, entry.example.text, state, {
      en: entry.example.en,
      rom: entry.example.rom,
      terms: [{ text: entry.term, en: entry.meaning, rom: entry.rom, itemId: id }],
      ...style(plan, 'conversation', entry.example.variety),
    });
    const gap = sentence.tokens.findIndex((t) => t.itemIds.includes(id));
    // Rude or offensive slang is taught for understanding only, never productively.
    const receptiveOnly = entry.offensiveness >= 2;
    return {
      itemId: id,
      kind: 'slang',
      sentence,
      gapIndex: gap >= 0 ? gap : undefined,
      answers: [entry.term],
      meanings: [entry.meaning],
      hintRom: entry.rom,
      recall: gap >= 0 ? ['cloze', 'produce'] : ['produce'],
      recognition: ['recognize', 'listen'],
      receptiveOnly,
    };
  }

  if (kind === 'script') {
    const unit = (await ctx.packs.script(lang)).find((u) => u.id === id);
    if (!unit) return null;
    const example = unit.examples[variation % unit.examples.length];
    // Alternate between the bare symbol and a word that uses it, so the symbol is read in context too.
    const inWord = !!example && variation % 2 === 1;
    const shown =
      inWord && example
        ? example
        : {
            text: unit.symbol,
            en: unit.name ?? unit.note ?? `the sound “${unit.rom}”`,
            rom: unit.rom,
          };
    const sentence = await ctx.annotator.sentence(lang, shown.text, state, {
      en: shown.en,
      rom: shown.rom,
      ...style(plan, 'reading'),
    });
    if (shown.rom) sentence.rom = shown.rom;
    return {
      itemId: id,
      kind: 'script',
      sentence,
      answers: uniq([shown.rom ?? unit.rom, shown.text]),
      meanings: [shown.rom ?? unit.rom],
      recall: ['read-aloud', 'trace'],
      recognition: ['recognize', 'listen'],
      receptiveOnly: false,
    };
  }

  if (kind === 'sound') {
    const contrast = (await ctx.packs.sounds(lang)).find((s) => s.id === id);
    const pair = contrast?.pairs[variation % (contrast?.pairs.length || 1)];
    if (!contrast || !pair) return null;
    const side = variation % 2 === 0 ? pair.a : pair.b;
    const sentence = await ctx.annotator.sentence(lang, side.text, state, {
      en: side.en,
      rom: side.rom,
      ...style(plan, 'reading', side.variety),
    });
    return {
      itemId: id,
      kind: 'sound',
      sentence,
      answers: [side.text],
      meanings: [side.en],
      hintRom: side.rom,
      recall: [],
      recognition: ['listen'],
      receptiveOnly: true,
    };
  }

  return null;
}

/**
 * Romanisation to offer as a hint for a word as used. The lemma's own reading stands in when the
 * tools give none — except in Arabic, where the form in the sentence may well be read differently.
 */
function hintRomFor(
  lang: LangCode,
  token: TextToken | undefined,
  word: { lemma: string; rom?: string },
): string | undefined {
  return token?.rom ?? (lang !== 'ar' || token?.surface === word.lemma ? word.rom : undefined);
}

/** Index of the token that carries `itemId` (by resolved id first, then by surface form). */
function findItemToken(
  lang: LangCode,
  sentence: Sentence,
  itemId: string,
  forms: string[],
): number {
  const byId = sentence.tokens.findIndex((t) => t.isWord && t.itemIds.includes(itemId));
  if (byId >= 0) return byId;
  const keys = new Set(forms.map((f) => normKey(lang, f)));
  return sentence.tokens.findIndex((t) => t.isWord && keys.has(normKey(lang, t.surface)));
}

/**
 * A grammar drill as a sentence with its answer in place and that answer as exactly one token.
 *
 * The drill is tokenised AS AUTHORED, gap included: the language tools keep a gap apart from a
 * word glued to it ("____amie" → gap + "amie"), so the neighbours are lemmatised as themselves
 * and the answer ("l'") simply takes the gap's place. No-break spaces and elisions are untouched.
 * If a tokeniser swallows the gap, the answer is cut out of the filled-in sentence instead.
 */
async function drillSentence(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  drill: { text: string; rom?: string; answer: string; en: string },
  itemId: string,
  variety?: string,
): Promise<{ sentence: Sentence; gap: number } | null> {
  const lang = plan.lang;
  const text = drill.text.normalize('NFC').trim();
  const answer = drill.answer.normalize('NFC');
  const full = text.replace(GAP, answer);
  const options = style(plan, 'reading', variety);

  const gapped = await ctx.annotator.tokens(lang, text, state, options);
  const at = gapped.findIndex((t) => /^_{2,}$/.test(t.surface));
  if (at >= 0 && gapped.map((t) => t.surface).join('') === text) {
    const parts = (await ctx.annotator.tokens(lang, answer, state, options)).filter(
      (t) => t.isWord,
    );
    const answerRom = (await ctx.annotator.romanize(lang, answer)) ?? undefined;
    const token: TextToken = {
      surface: answer,
      isWord: true,
      itemIds: uniq([itemId, ...parts.flatMap((t) => t.itemIds)]),
      gloss: parts.length === 1 ? parts[0]?.gloss : undefined,
      known: parts.length > 0 && parts.every((t) => t.known),
      isNew: false,
    };
    if (answerRom) token.rom = answerRom;
    const sentence: Sentence = {
      text: full,
      en: drill.en.trim(),
      tokens: [...gapped.slice(0, at), token, ...gapped.slice(at + 1)],
    };
    const rom =
      (await ctx.annotator.romanize(lang, full)) ?? drill.rom?.replace(/_{2,}/, answerRom ?? '…');
    if (rom) sentence.rom = rom;
    if (options.variety) sentence.variety = options.variety;
    return { sentence, gap: at };
  }

  const sentence = await ctx.annotator.sentence(lang, full, state, {
    en: drill.en,
    rom: drill.rom?.replace(/_{2,}/, '…'),
    ...options,
  });
  const gap = gapAt(sentence, text.indexOf(GAP), answer.length, itemId);
  return gap >= 0 ? { sentence, gap } : null;
}

/**
 * Make exactly the characters [start, start + length) one token and return its index. Tokens
 * that straddle an edge are split there (an elided "l'" inside "l'amie"); several tokens inside
 * the range are merged ("se ha ido"). The gap token's surface is therefore always the answer.
 */
function gapAt(sentence: Sentence, start: number, length: number, itemId: string): number {
  const end = start + length;
  let tokens = sentence.tokens;
  const splitAt = (position: number) => {
    const offsets = tokenOffsets(sentence.text, tokens);
    const i = tokens.findIndex(
      (t, k) =>
        t.isWord &&
        position > (offsets[k] as number) &&
        position < (offsets[k] as number) + t.surface.length,
    );
    const token = tokens[i];
    if (!token) return;
    const cut = position - (offsets[i] as number);
    // A romanisation cannot be divided with the surface, so the two halves carry none.
    const { rom: _rom, ...rest } = token;
    tokens = [
      ...tokens.slice(0, i),
      { ...rest, surface: token.surface.slice(0, cut) },
      { ...rest, surface: token.surface.slice(cut) },
      ...tokens.slice(i + 1),
    ];
  };
  splitAt(start);
  splitAt(end);
  const offsets = tokenOffsets(sentence.text, tokens);
  let from = -1;
  let to = -1;
  tokens.forEach((token, i) => {
    const a = offsets[i] as number;
    if (!token.isWord || a < start || a + token.surface.length > end) return;
    if (from < 0) from = i;
    to = i;
  });
  if (from < 0) return -1;
  sentence.tokens = mergeSpan(tokens, from, to, {
    itemIds: uniq([itemId, ...tokens.slice(from, to + 1).flatMap((t) => t.itemIds)]),
  });
  return from;
}

/**
 * A carrier for an item that exists only in the learner's own state: an error the engine
 * turned into an item (`chunk:<lang>:err-…`, snapshot = the corrected form) or a capture that
 * is not a single word. The snapshot is the material; nothing is invented around it.
 */
async function snapshotCarrier(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  id: string,
): Promise<Carrier | null> {
  const lang = plan.lang;
  const item = state.items.get(id);
  const snapshot = item?.snapshot;
  const text = snapshot?.text?.trim();
  if (!item || !snapshot || !text) return null;
  const fromError = item.source === 'error';
  const error = fromError
    ? state.errors.find(
        (e) => e.itemId === id || normKey(lang, e.corrected) === normKey(lang, text),
      )
    : undefined;
  // For an error item the engine stores the note (or the corrected form itself) as `en`: that is not a meaning.
  const meaning =
    snapshot.en?.trim() && normKey(lang, snapshot.en) !== normKey(lang, text) && !fromError
      ? snapshot.en.trim()
      : '';
  const sentence = await ctx.annotator.sentence(lang, text, state, {
    en: meaning,
    rom: snapshot.rom,
    ...style(plan, fromError ? 'conversation' : 'reading'),
  });
  const cue = error
    ? `Say it again, corrected: “${error.said}”`
    : meaning ||
      snapshot.note?.trim() ||
      (fromError && snapshot.en?.trim() && normKey(lang, snapshot.en) !== normKey(lang, text)
        ? snapshot.en.trim()
        : 'Say this the way you were shown.');
  return {
    itemId: id,
    kind: item.kind,
    sentence,
    answers: [text],
    meanings: meaning ? [meaning] : [],
    hintRom: snapshot.rom,
    cue,
    recallOnly: !meaning,
    recall: ['produce', 'speak'],
    recognition: meaning ? ['recognize', 'listen'] : [],
    receptiveOnly: false,
  };
}

/** One batch call for words with no example in the packs; every sentence is verified. */
async function carriersFromModel(
  ctx: Ctx,
  plan: ActivityPlan,
  state: LearnerState,
  context: LearnerContext,
  lex: LexIndex,
  words: Array<{ id: string; lemma: string; en: string; rom?: string }>,
): Promise<Carrier[]> {
  const lang = plan.lang;
  const made = new Map<string, Carrier>();
  const model = ctx.model;
  if (model) {
    const rom = wantsRom(lang, plan.constraints.romanization);
    const batch = words.slice(0, 12);
    const out = await attempt(async () =>
      ask(model, {
        id: carriersPrompt.id,
        messages: carriersPrompt.build({
          lang,
          variety: varietyOf(lang, 'reading'),
          pitch: await buildPitch(ctx, lang, state, context),
          vowelling: plan.constraints.vowelling,
          rom,
          words: batch.map((w) => ({ word: w.lemma, en: w.en })),
        }),
        schema: carriersPrompt.schema(rom),
        temperature: 0.6,
        maxTokens: capFor(lang, 120 + batch.length * 80),
      }),
    );
    for (const row of out?.items ?? []) {
      const word = batch[Math.round(row.n) - 1];
      if (!word || made.has(word.id) || !row.text?.trim()) continue;
      const sentence = await ctx.annotator.sentence(lang, row.text, state, {
        en: row.en,
        rom: row.rom,
        romIsGuess: true,
        ...style(plan, 'reading'),
      });
      const entry = lex.byId.get(word.id);
      const gap = findItemToken(lang, sentence, word.id, [word.lemma, ...(entry?.forms ?? [])]);
      // The sentence must really carry the word, and nothing else in it may be unknown.
      if (gap < 0 || sentence.tokens.some((t, i) => t.isWord && i !== gap && !t.known)) continue;
      made.set(word.id, {
        itemId: word.id,
        kind: 'lex',
        sentence,
        gapIndex: gap,
        answers: uniq([sentence.tokens[gap]?.surface ?? word.lemma, word.lemma]),
        meanings: entry?.glosses ?? [word.en],
        hintRom: hintRomFor(lang, sentence.tokens[gap], word),
        recall: ['cloze', 'produce', 'speak'],
        recognition: ['recognize', 'listen'],
        receptiveOnly: false,
      });
    }
  }
  const out: Carrier[] = [];
  for (const word of words) {
    const viaModel = made.get(word.id);
    if (viaModel) {
      out.push(viaModel);
      continue;
    }
    // No sentence available: the word on its own, English → target.
    const sentence = await ctx.annotator.sentence(lang, word.lemma, state, {
      en: word.en,
      rom: word.rom,
      ...style(plan, 'reading'),
    });
    out.push({
      itemId: word.id,
      kind: 'lex',
      sentence,
      answers: [word.lemma],
      meanings: lex.byId.get(word.id)?.glosses ?? [word.en],
      hintRom: word.rom,
      recall: ['produce', 'speak'],
      recognition: ['recognize', 'listen'],
      receptiveOnly: false,
    });
  }
  return out;
}

/* ───────────────────────────── prompt mix ───────────────────────────── */

const SKILL_OF: Record<PromptKind, Skill> = {
  cloze: 'writing',
  produce: 'writing',
  trace: 'writing',
  speak: 'speaking',
  'read-aloud': 'speaking',
  listen: 'listening',
  recognize: 'reading',
};

/** Recall kinds in rotation: half cloze, the rest split between typing and saying. */
const RECALL_CYCLE: PromptKind[] = [
  'cloze',
  'produce',
  'cloze',
  'speak',
  'cloze',
  'produce',
  'read-aloud',
  'trace',
];

export function assignPrompts(
  plan: ActivityPlan,
  state: LearnerState,
  carriers: readonly Carrier[],
): ReviewPrompt[] {
  const random = rng(`${plan.id}:review`);
  const canSpeak = plan.skills.length === 0 || plan.skills.includes('speaking');
  const canListen = plan.skills.length === 0 || plan.skills.includes('listening');
  const canWrite = plan.skills.length === 0 || plan.skills.includes('writing');
  const usable = (kinds: PromptKind[]) => {
    const out = kinds.filter((k) =>
      k === 'speak' || k === 'read-aloud' ? canSpeak : k === 'listen' ? canListen : true,
    );
    // A speaking-only plan says things aloud wherever the item can be said; typing stays the fallback.
    return !canWrite && out.some((k) => k === 'speak' || k === 'read-aloud')
      ? out.filter((k) => k !== 'cloze' && k !== 'produce' && k !== 'trace')
      : out;
  };

  // Items that can only be met receptively come first so the cap is applied to them fairly.
  const mustRecogniseOnly = (c: Carrier) =>
    !c.recallOnly && (c.receptiveOnly || !usable(c.recall).length);
  let pool = shuffle(carriers, random).sort(
    (a, b) => Number(mustRecogniseOnly(b)) - Number(mustRecogniseOnly(a)),
  );
  const receptive = pool.filter(mustRecogniseOnly);
  const cap = (n: number) => Math.floor(n * MAX_RECOGNITION_SHARE + 1e-9);
  // Drop receptive-only items that would push recognition past 30% (unless nothing else is left).
  while (receptive.length > cap(pool.length) && pool.length > receptive.length) {
    const drop = receptive.pop() as Carrier;
    pool = pool.filter((c) => c !== drop);
  }

  const maxRecognition = pool.length === receptive.length ? pool.length : cap(pool.length);
  let recognition = 0;
  let turn = 0;
  const prompts: ReviewPrompt[] = [];

  for (const carrier of pool) {
    const item = state.items.get(carrier.itemId);
    // A recall-only item that cannot be spoken (no microphone in this plan) is typed instead.
    const recall =
      usable(carrier.recall).length || !carrier.recallOnly
        ? usable(carrier.recall)
        : (['produce'] as PromptKind[]);
    const recog = carrier.recallOnly
      ? []
      : usable(carrier.recognition.length ? carrier.recognition : ['recognize']);
    const firstExposures = (item?.encounters ?? 0) < 2;
    const mustRecognise = !carrier.recallOnly && (carrier.receptiveOnly || !recall.length);
    // Recognition is for first exposures, plus the occasional listening prompt.
    const wantsRecognition =
      mustRecognise ||
      firstExposures ||
      (canListen && recog.includes('listen') && prompts.length % 5 === 3);

    let kind: PromptKind;
    if (mustRecognise || (wantsRecognition && recognition < maxRecognition && recog.length)) {
      kind =
        firstExposures && recog.includes('recognize')
          ? 'recognize'
          : (recog.find((k) => k === 'listen') ?? (recog[0] as PromptKind));
      recognition++;
    } else {
      kind = nextRecall(recall, turn++);
    }
    prompts.push(buildPrompt(plan.lang, carrier, kind, item, firstExposures));
  }
  return interleave(prompts);
}

function nextRecall(allowed: PromptKind[], turn: number): PromptKind {
  for (let i = 0; i < RECALL_CYCLE.length; i++) {
    const kind = RECALL_CYCLE[(turn + i) % RECALL_CYCLE.length] as PromptKind;
    if (allowed.includes(kind)) return kind;
  }
  return allowed[0] as PromptKind;
}

function buildPrompt(
  lang: LangCode,
  carrier: Carrier,
  kind: PromptKind,
  item: ItemState | undefined,
  firstExposures: boolean,
): ReviewPrompt {
  const recall = RECALL_KINDS.has(kind);
  const prompt: ReviewPrompt = {
    itemId: carrier.itemId,
    prompt: kind,
    skill: SKILL_OF[kind],
    sentence: carrier.sentence,
    answers: recall ? carrier.answers : carrier.meanings,
    item: {
      itemId: carrier.itemId,
      kind: item?.kind ?? carrier.kind,
      stage: item?.stage ?? 'introduced',
    },
  };
  if (recall && carrier.gapIndex !== undefined) prompt.gapTokenIndex = carrier.gapIndex;
  if (kind === 'produce' || kind === 'speak')
    prompt.cue = carrier.cue ?? carrier.meanings.slice(0, 2).join(', ');
  if (recall && kind !== 'read-aloud' && kind !== 'trace') {
    const answer = carrier.answers[0] ?? '';
    // A hint is a scaffold the learner asks for (it marks the attempt as assisted): the
    // romanisation for non-Latin scripts, otherwise the first letter. Offered more readily early on.
    const first = [...answer][0] ?? '';
    if (LANGUAGES[lang].script !== 'latin' && carrier.hintRom) prompt.hint = carrier.hintRom;
    else if (first && (firstExposures || [...answer].length > 3)) prompt.hint = `${first}…`;
  }
  return prompt;
}

/** Spread item kinds and prompt kinds so neighbours differ where possible (interleaving). */
function interleave(prompts: ReviewPrompt[]): ReviewPrompt[] {
  const rest = prompts.slice();
  const out: ReviewPrompt[] = [];
  while (rest.length) {
    const prev = out[out.length - 1];
    let index = rest.findIndex(
      (p) => !prev || (p.item.kind !== prev.item.kind && p.prompt !== prev.prompt),
    );
    if (index < 0)
      index = rest.findIndex(
        (p) => !prev || p.prompt !== prev.prompt || p.item.kind !== prev.item.kind,
      );
    if (index < 0) index = 0;
    out.push(...rest.splice(index, 1));
  }
  return out;
}
