/**
 * Local text analysis: tokens, glosses, romanisation, known/new flags and coverage are all
 * computed here from LanguageTools, the lexicon and the engine — the model is never asked for
 * them (it only supplies target-language text and its English meaning).
 */
import { LANGUAGES, rankToB } from '@/contracts';
import type {
  Engine,
  ItemState,
  LangCode,
  LanguageTools,
  LearnerState,
  LexEntry,
  RawToken,
  Sentence,
  TextToken,
} from '@/contracts';
import { bOfDict, glossOf, lexId, OFF_LIST_RANK } from './packs';
import type { LexIndex, Packs } from './packs';

/** A pack-supplied term (culture key term, slang, chunk) to pre-gloss wherever it appears. */
export interface GlossTerm {
  text: string;
  en: string;
  rom?: string;
  itemId: string;
}

export interface AnnotateOptions {
  en?: string;
  /**
   * A romanisation that came with the text, used only when the language tools return none:
   * the pack's authored one, or (for hi/bn) the model's. See `romIsGuess`.
   */
  rom?: string;
  /**
   * True when `rom` was written by a model rather than authored in a pack. A model's reading of
   * unvowelled Arabic is a guess, so for Arabic it is never used: the sentence then has no `rom`.
   */
  romIsGuess?: boolean;
  speaker?: string;
  /** The plan's new items: flagged `isNew`, pre-glossed and excluded from coverage. */
  newItemIds?: ReadonlySet<string>;
  /** Proper names to treat as known (story characters, scenario places). */
  names?: readonly string[];
  terms?: readonly GlossTerm[];
  /** Variety label for the sentence ('msa' / 'egy', 'br' / 'pt'), when it is known. */
  variety?: string;
  /** The plan's romanisation setting; 'shown' (beginner, or "always show") overrides per-item fading. */
  romanization?: 'shown' | 'on-tap' | 'off';
}

/** Per-item romanisation fading (rule 10). The engine exports the real one; injectable for tests and for binding a11y. */
export type RomanizationFor = (
  lang: LangCode,
  item: Pick<ItemState, 'encounters' | 'stage'> | undefined,
) => 'shown' | 'on-tap' | 'off';

const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;
const HAN_RE = /\p{Script=Han}/gu;
const NUMBER_RE = /^[\p{N}]+(?:[.,:/٫٬][\p{N}]+)*[%٪]?$/u;
const LETTER_RE = /[\p{L}\p{M}\p{N}]/u;
const ARABIC_MARKS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/u;
const TERMINATOR_RE = /[.!?…。！？।॥؟]/u;

/**
 * Cheap, synchronous token count used for the tutor/learner talk ratio and length targets:
 * words for spaced scripts, Han characters (plus any embedded Latin words) for Chinese.
 */
export function countTokens(lang: LangCode, text: string): number {
  if (lang === 'zh') {
    const han = text.match(HAN_RE)?.length ?? 0;
    const other = text.replace(HAN_RE, ' ').match(WORD_RE)?.length ?? 0;
    return han + other;
  }
  return text.match(WORD_RE)?.length ?? 0;
}

export function wordTokens(tokens: readonly TextToken[]): TextToken[] {
  return tokens.filter((t) => t.isWord);
}

/** Start offset of each token in `text` (tokenisers may or may not emit whitespace tokens). */
export function tokenOffsets(text: string, tokens: readonly { surface: string }[]): number[] {
  const out: number[] = [];
  let cursor = 0;
  for (const token of tokens) {
    const at = token.surface ? text.indexOf(token.surface, cursor) : -1;
    const start = at < 0 ? cursor : at;
    out.push(start);
    cursor = start + token.surface.length;
  }
  return out;
}

/** Replace tokens[from..to] (inclusive) with one token — used for multi-word answers and terms. */
export function mergeSpan(
  tokens: TextToken[],
  from: number,
  to: number,
  patch: Partial<TextToken>,
): TextToken[] {
  const slice = tokens.slice(from, to + 1);
  const first = slice[0];
  if (!first) return tokens;
  const merged: TextToken = {
    ...first,
    surface: slice.map((t) => t.surface).join(''),
    isWord: true,
    itemIds: [...new Set(slice.flatMap((t) => t.itemIds))],
    rom: slice.some((t) => t.rom)
      ? slice
          .map((t) => t.rom ?? '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      : undefined,
    known: slice.filter((t) => t.isWord).every((t) => t.known),
    isNew: slice.some((t) => t.isNew),
    ...patch,
  };
  return [...tokens.slice(0, from), merged, ...tokens.slice(to + 1)];
}

/**
 * A comparison-friendly projection of text that remembers where each character came from:
 * lower-cased for Latin scripts, vowel marks dropped and alif forms unified for Arabic.
 */
export function project(lang: LangCode, text: string): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  const latin = LANGUAGES[lang].script === 'latin';
  let i = 0;
  for (const ch of text) {
    let out = ch;
    if (lang === 'ar') {
      if (ARABIC_MARKS_RE.test(ch)) out = '';
      else if ('\u0622\u0623\u0625\u0671'.includes(ch)) out = '\u0627';
    } else if (latin) {
      const lower = ch.toLocaleLowerCase(lang);
      out = lower.length === ch.length ? lower : ch;
      if (out === '’' || out === 'ʼ') out = "'";
    }
    for (let k = 0; k < out.length; k++) map.push(i);
    norm += out;
    i += ch.length;
  }
  map.push(text.length);
  return { norm, map };
}

export function normKey(lang: LangCode, text: string): string {
  return project(lang, text.normalize('NFC').trim()).norm;
}

interface Span {
  start: number;
  end: number;
  index: number;
}

/** Non-overlapping occurrences of any needle in text, longest needle first, with word boundaries. */
export function findSpans(lang: LangCode, text: string, needles: readonly string[]): Span[] {
  if (!needles.length) return [];
  const { norm, map } = project(lang, text);
  const boundaries = lang !== 'zh';
  const order = needles
    .map((needle, index) => ({ key: project(lang, needle.trim()).norm, index }))
    .filter((n) => n.key.length > 0)
    .sort((a, b) => b.key.length - a.key.length);
  const taken: Span[] = [];
  for (const { key, index } of order) {
    let from = 0;
    for (;;) {
      const at = norm.indexOf(key, from);
      if (at < 0) break;
      from = at + key.length;
      const start = map[at] as number;
      const end = map[at + key.length] as number;
      if (boundaries) {
        const before = at > 0 ? (norm[at - 1] as string) : ' ';
        const after = at + key.length < norm.length ? (norm[at + key.length] as string) : ' ';
        if (LETTER_RE.test(before) || LETTER_RE.test(after)) continue;
      }
      if (taken.some((s) => start < s.end && end > s.start)) continue;
      taken.push({ start, end, index });
    }
  }
  return taken.sort((a, b) => a.start - b.start);
}

export class Annotator {
  private romCache = new Map<string, Promise<string | undefined>>();
  private captures = new WeakMap<LearnerState, Map<string, string>>();

  constructor(
    private readonly tools: LanguageTools,
    private readonly engine: Engine,
    private readonly packs: Packs,
    private readonly now: () => number,
    private readonly romanizationFor?: RomanizationFor,
  ) {}

  /**
   * How a token's romanisation should be offered. Tracked items fade individually; a plan-wide
   * 'shown' wins (early beginners, or the learner asked to always see it); anything else is
   * left to the plan's setting, so words a placed learner simply knows are not re-scaffolded.
   */
  private fade(
    lang: LangCode,
    state: LearnerState,
    itemId: string | undefined,
    isNew: boolean,
    options: AnnotateOptions,
  ): TextToken['romanization'] {
    if (LANGUAGES[lang].romanization === 'none') return undefined;
    if (options.romanization === 'shown') return 'shown';
    const item = itemId ? state.items.get(itemId) : undefined;
    if (item && this.romanizationFor) return this.romanizationFor(lang, item);
    return isNew ? 'shown' : undefined;
  }

  private stamp(
    token: TextToken,
    lang: LangCode,
    state: LearnerState,
    options: AnnotateOptions,
  ): TextToken {
    const romanization = token.isWord
      ? this.fade(lang, state, token.itemIds[0], token.isNew, options)
      : undefined;
    if (romanization) token.romanization = romanization;
    return token;
  }

  coverage(sentences: readonly Sentence[]): number {
    return this.engine.coverage(sentences.flatMap((s) => s.tokens));
  }

  async romanize(lang: LangCode, text: string): Promise<string | undefined> {
    if (LANGUAGES[lang].romanization === 'none' || !text.trim()) return undefined;
    const key = `${lang}:${text}`;
    let p = this.romCache.get(key);
    if (!p) {
      p = this.tools.romanize(lang, text).then(
        (rom) => rom?.trim() || undefined,
        () => undefined,
      );
      this.romCache.set(key, p);
      if (this.romCache.size > 3000)
        this.romCache.delete(this.romCache.keys().next().value as string);
    }
    return p;
  }

  /** Is this lexical item known to the learner right now (the engine decides; we supply `b`)? */
  isKnownItem(state: LearnerState, itemId: string, lex: LexIndex): boolean {
    const b = lex.byId.get(itemId)?.b ?? state.items.get(itemId)?.b ?? rankToB(OFF_LIST_RANK);
    return this.engine.isKnown(state, itemId, b, this.now());
  }

  /** Lexicon entries the learner knows, most frequent first. */
  async knownEntries(lang: LangCode, state: LearnerState): Promise<LexEntry[]> {
    const lex = await this.packs.lexicon(lang);
    const now = this.now();
    return lex.entries.filter((e) => this.engine.isKnown(state, e.id, e.b, now));
  }

  private captureIndex(lang: LangCode, state: LearnerState): Map<string, string> {
    let index = this.captures.get(state);
    if (!index) {
      index = new Map();
      for (const item of state.items.values()) {
        if (item.snapshot?.text && item.kind === 'lex')
          index.set(normKey(lang, item.snapshot.text), item.itemId);
      }
      this.captures.set(state, index);
    }
    return index;
  }

  /** Tokenise + gloss + known flags for one stretch of target-language text. */
  async tokens(
    lang: LangCode,
    text: string,
    state: LearnerState,
    options: AnnotateOptions = {},
  ): Promise<TextToken[]> {
    const lex = await this.packs.lexicon(lang);
    const terms = options.terms ?? [];
    const names = options.names ?? [];
    // Protect multi-word pack terms everywhere, and names where the tokeniser would split them (zh).
    const needles = [...terms.map((t) => t.text), ...(lang === 'zh' ? names : [])];
    const spans = findSpans(lang, text, needles);
    const nameKeys = new Set(names.map((n) => normKey(lang, n)));

    const out: TextToken[] = [];
    let cursor = 0;
    let sentenceStart = true;
    const plain = async (segment: string) => {
      if (!segment) return;
      const raw = await this.tools.tokenize(lang, segment);
      for (const token of raw) {
        const resolved = this.stamp(
          await this.resolve(lang, token, state, lex, options, nameKeys, sentenceStart),
          lang,
          state,
          options,
        );
        out.push(resolved);
        if (resolved.isWord) sentenceStart = false;
        else if (TERMINATOR_RE.test(resolved.surface)) sentenceStart = true;
      }
    };
    for (const span of spans) {
      await plain(text.slice(cursor, span.start));
      const surface = text.slice(span.start, span.end);
      const term = terms[span.index];
      if (term) {
        const token: TextToken = {
          surface,
          isWord: true,
          itemIds: [term.itemId],
          rom: term.rom ?? (await this.romanize(lang, surface)),
          gloss: term.en,
          known: this.isKnownItem(state, term.itemId, lex),
          isNew: true,
        };
        out.push(this.stamp(token, lang, state, options));
      } else {
        out.push({
          surface,
          isWord: true,
          itemIds: [],
          rom: await this.romanize(lang, surface),
          gloss: 'a name',
          known: true,
          isNew: false,
        });
      }
      sentenceStart = false;
      cursor = span.end;
    }
    await plain(text.slice(cursor));
    return out;
  }

  private async resolve(
    lang: LangCode,
    raw: RawToken,
    state: LearnerState,
    lex: LexIndex,
    options: AnnotateOptions,
    nameKeys: ReadonlySet<string>,
    sentenceStart: boolean,
  ): Promise<TextToken> {
    if (!raw.isWord)
      return { surface: raw.surface, isWord: false, itemIds: [], known: true, isNew: false };
    const latin = LANGUAGES[lang].script === 'latin';
    const key = normKey(lang, raw.surface);

    if (nameKeys.has(key)) {
      return {
        surface: raw.surface,
        isWord: true,
        itemIds: [],
        rom: raw.rom ?? (await this.romanize(lang, raw.surface)),
        gloss: 'a name',
        known: true,
        isNew: false,
      };
    }
    if (NUMBER_RE.test(raw.surface)) {
      return {
        surface: raw.surface,
        isWord: true,
        itemIds: raw.itemIds,
        rom: raw.rom,
        known: true,
        isNew: false,
      };
    }

    let itemIds = raw.itemIds.slice();
    let gloss: string | undefined;
    let rom = raw.rom;
    let known = false;
    let isNew = false;

    if (!itemIds.length) {
      // The tokeniser found nothing: try our own form index, then the learner's captures.
      const hits = lex.byForm.get(key);
      if (hits?.length) itemIds = hits.slice(0, 3).map((e) => e.id);
      else {
        const captured = this.captureIndex(lang, state).get(key);
        if (captured) itemIds = [captured];
      }
    }

    if (itemIds.length) {
      const entry = itemIds.map((id) => lex.byId.get(id)).find((e): e is LexEntry => !!e);
      const item = state.items.get(itemIds[0] as string);
      gloss = glossOf(entry) ?? item?.snapshot?.en;
      isNew = !!options.newItemIds && itemIds.some((id) => options.newItemIds?.has(id));
      known = itemIds.slice(0, 3).some((id) => this.isKnownItem(state, id, lex));
    } else {
      const found = (await this.packs.lookup(lang, raw.surface))[0];
      if (found) {
        gloss = found.glosses[0];
        if (found.pos === 'name') known = true;
        else {
          const id = lexId(lang, found.formOf ?? found.headword, found.pos);
          itemIds = [id];
          const b = lex.byId.get(id)?.b ?? state.items.get(id)?.b ?? bOfDict(found);
          known = this.engine.isKnown(state, id, b, this.now());
          isNew = !!options.newItemIds?.has(id);
        }
      } else if (latin && !sentenceStart && /^\p{Lu}/u.test(raw.surface)) {
        // A capitalised word mid-sentence that no pack knows is a proper noun, not vocabulary.
        gloss = 'a name';
        known = true;
      }
    }

    // The language tools are the single source of a token's romanisation: a homograph's lemma
    // or a dictionary sense would be a guess (unvowelled الكتب is not "kataba"). None → undefined.
    if (!rom && !latin) rom = await this.romanize(lang, raw.surface);
    return { surface: raw.surface, isWord: true, itemIds, rom, gloss, known, isNew };
  }

  /**
   * A full Sentence: tokens plus sentence-level romanisation — the language tools' own first,
   * then one that came with the text (never a model's for Arabic), otherwise none at all.
   */
  async sentence(
    lang: LangCode,
    text: string,
    state: LearnerState,
    options: AnnotateOptions = {},
  ): Promise<Sentence> {
    const clean = text.normalize('NFC').trim();
    const tokens = await this.tokens(lang, clean, state, options);
    const supplied = options.romIsGuess && lang === 'ar' ? undefined : options.rom?.trim();
    const rom = (await this.romanize(lang, clean)) ?? (supplied || undefined);
    const sentence: Sentence = { text: clean, en: options.en?.trim() ?? '', tokens };
    if (rom) sentence.rom = rom;
    if (options.speaker?.trim()) sentence.speaker = options.speaker.trim();
    if (options.variety) sentence.variety = options.variety;
    return sentence;
  }
}

/** Share of letters that belong to the language's own script — catches a model answering in English. */
export function scriptShare(lang: LangCode, text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return 0;
  const re: Record<string, RegExp> = {
    latin: /\p{Script=Latin}/u,
    han: /\p{Script=Han}/u,
    devanagari: /\p{Script=Devanagari}/u,
    arabic: /\p{Script=Arabic}/u,
    bengali: /\p{Script=Bengali}/u,
  };
  const test = re[LANGUAGES[lang].script] as RegExp;
  return letters.filter((ch) => test.test(ch)).length / letters.length;
}
