/**
 * `createLanguageTools(content)` — the `LanguageTools` service: tokenise + lemmatise, romanise,
 * and check answers, for zh, hi, es, ar, fr, bn and pt.
 *
 * Everything heavy is loaded once per language and then reused: the lexicon's form index, and
 * for Mandarin the pinyin library. After that first load, tokenising is synchronous work — a
 * 200-token text takes a few milliseconds — except for the optional dictionary fallback, which
 * is bounded in both the number of lookups and the time it may take.
 */
import { readingsOf, sameWord, type Readings } from '@/content/core';
import { getLexIndex, type LexHit, type LexIndex } from '@/content/lex-index';
import type { ContentRepo, DictEntry, LexEntry } from '@/contracts/content';
import { dictKey } from '@/contracts/dict-key';
import { LANGUAGES, type LangCode } from '@/contracts/languages';
import type { LanguageTools, RawToken } from '@/contracts/services';
import { asciiDigits, hasTargetScript } from './fold';
import { compareAnswer, normalizeAnswer, type CompareResult } from './normalize';
import { loadPinyin, pinyinIfLoaded, pinyinReadings } from './pinyin';
import {
  reorderCandidates,
  settleArabic,
  tokenizeNaively,
  tokenizeSync,
  unknownHanSegments,
  type Draft,
  type TokenizeEnv,
} from './tokenize';

export interface LanguageToolsOptions {
  /**
   * Consult the wider dictionary. It lemmatises forms the core lexicon cannot place (through
   * form-of data), keeps real Chinese words whole, puts a form's readings in the pack's order
   * (the most frequent first — the lexicon alone can only estimate it), and supplies the
   * romanisation of inflected Arabic and Bengali forms. Default: true. Without it everything
   * still works from the lexicon, a little less exactly.
   */
  dictFallback?: boolean;
  /** New dictionary lookups started per `tokenize` call (cached answers are free). Default: 12. */
  maxDictLookups?: number;
  /**
   * How long one `tokenize` call waits for lookups of words it cannot place otherwise before
   * answering without them. Default: 1200 ms. Lookups that only refine a result (the order of
   * readings, a better romanisation) are given 300 ms at most; late answers are kept for the
   * next call.
   */
  dictBudgetMs?: number;
}

export interface ExtendedLanguageTools extends LanguageTools {
  /**
   * Load everything a language needs (lexicon index; for zh, the pinyin library) ahead of
   * time. Call it when the learner picks or opens a language: the first `tokenize` is then
   * instant, and `compare('zh', …)` can accept pinyin for character answers straight away.
   */
  preload(lang: LangCode): Promise<void>;
}

interface LangState {
  index: LexIndex;
}

/** What the wider dictionary said about a form: its readings in the pack's order, its romanisation. */
interface DictAnswer {
  /** Lexicon entries reached through the dictionary's form-of data. */
  hits: LexHit[];
  /** The dictionary lists the form itself (as a headword or an inflected form). */
  listed: boolean;
  rom?: string;
}

const NO_ENTRIES: LexEntry[] = [];
const DICT_CACHE_LIMIT = 4000;
/** How long a call waits for dictionary answers that only refine a result it already has. */
const REFINE_BUDGET_MS = 300;

const PUNCTUATION: Record<string, string> = {
  '，': ',',
  '。': '.',
  '？': '?',
  '！': '!',
  '：': ':',
  '；': ';',
  '、': ',',
  '（': '(',
  '）': ')',
  '「': '"',
  '」': '"',
  '『': '"',
  '』': '"',
  '《': '"',
  '》': '"',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '«': '"',
  '»': '"',
  '।': '.',
  '॥': '.',
  '،': ',',
  '؟': '?',
  '؛': ';',
};
const OPENERS = new Set(['（', '(', '「', '『', '《', '“', '‘', '«', '[', '{', '¿', '¡']);

export function createLanguageTools(
  content: ContentRepo,
  options: LanguageToolsOptions = {},
): ExtendedLanguageTools {
  const dictFallback = options.dictFallback ?? true;
  const maxDictLookups = Math.max(0, options.maxDictLookups ?? 12);
  const dictBudgetMs = Math.max(0, options.dictBudgetMs ?? 1200);

  // The readings of a form cost one shard read from our own repos; any other `ContentRepo`
  // is asked through `lookup`, which answers the same question with more work.
  const askReadings: Readings = readingsOf(content) ?? ((lang, form) => content.lookup(lang, form));

  const states = new Map<LangCode, Promise<LangState>>();
  const ready = new Map<LangCode, LangState>();
  const dictCache = new Map<string, DictAnswer>();
  const dictPending = new Map<string, Promise<DictAnswer>>();

  function state(lang: LangCode): Promise<LangState> {
    let promise = states.get(lang);
    if (!promise) {
      promise = (async () => {
        let entries: LexEntry[];
        let failed = false;
        try {
          entries = await content.lexicon(lang);
        } catch {
          // No lexicon (offline first run, missing pack): still tokenise, just resolve nothing.
          entries = NO_ENTRIES;
          failed = true;
        }
        const loaded: LangState = { index: getLexIndex(lang, entries) };
        if (failed)
          states.delete(lang); // try again next time
        else ready.set(lang, loaded);
        return loaded;
      })();
      states.set(lang, promise);
    }
    return promise;
  }

  async function preload(lang: LangCode): Promise<void> {
    await Promise.all([state(lang), lang === 'zh' ? loadPinyin() : undefined]);
  }

  /* ───────────── dictionary fallback ───────────── */

  /**
   * What a dictionary lookup says about one form. `content.lookup` returns the lemma entries
   * of the form's readings in the pack's order — the most frequent reading first — and then
   * the form's own "form of" entries. Only readings of this very form count: a lookup may also
   * answer with words it found inside the form.
   */
  function toAnswer(index: LexIndex, key: string, entries: DictEntry[]): DictAnswer {
    const lang = index.lang;
    const hits: LexHit[] = [];
    let rom: string | undefined;
    let listed = false;
    /** lemma key → what the form's "form of" entries point at: spelling and part of speech. */
    const pointedAt = new Map<string, Array<{ word: string; pos: string }>>();
    for (const entry of entries) {
      if (!entry || typeof entry.headword !== 'string' || dictKey(lang, entry.headword) !== key)
        continue;
      listed = true;
      if (!rom && entry.rom) rom = entry.rom;
      if (!entry.formOf) continue;
      const lemmaKey = dictKey(lang, entry.formOf);
      const pointers = pointedAt.get(lemmaKey) ?? [];
      pointers.push({ word: entry.formOf, pos: entry.pos });
      pointedAt.set(lemmaKey, pointers);
    }
    const own = new Set(index.hits(key).map((hit) => hit.entry)); // the lexicon lists the form itself
    for (const entry of entries) {
      if (!entry || typeof entry.headword !== 'string' || entry.formOf) continue;
      const lemmaKey = dictKey(lang, entry.headword);
      // The lexicon entry this reading is: by spelling (vowelled Arabic homographs share a
      // key), or failing that by part of speech.
      const samePos = index
        .hits(lemmaKey)
        .filter((hit) => hit.exact && hit.entry.pos === entry.pos);
      const sameSpelling = samePos.filter((hit) => sameWord(hit.entry.lemma, entry.headword));
      const pointers = pointedAt.get(lemmaKey) ?? [];
      for (const hit of sameSpelling.length ? sameSpelling : samePos) {
        if (hits.some((h) => h.entry === hit.entry)) continue;
        const pointed =
          pointers.some((p) => sameWord(p.word, hit.entry.lemma)) ||
          (pointers.length > 0 &&
            !samePos.some((h) => pointers.some((p) => sameWord(p.word, h.entry.lemma))));
        if (lemmaKey === key || pointed || own.has(hit.entry))
          hits.push({ entry: hit.entry, exact: lemmaKey === key });
      }
    }
    const answer: DictAnswer = { hits, listed };
    if (rom) answer.rom = rom;
    return answer;
  }

  function ask(index: LexIndex, surface: string, key: string): Promise<DictAnswer> {
    const id = `${index.lang}:${key}`;
    let pending = dictPending.get(id);
    if (!pending) {
      pending = askReadings(index.lang, surface)
        .then(
          (entries) => toAnswer(index, key, Array.isArray(entries) ? entries : []),
          (): DictAnswer => ({ hits: [], listed: false }),
        )
        .then((answer) => {
          if (dictCache.size >= DICT_CACHE_LIMIT)
            for (const old of [...dictCache.keys()].slice(0, DICT_CACHE_LIMIT / 2))
              dictCache.delete(old);
          dictCache.set(id, answer);
          dictPending.delete(id);
          return answer;
        });
      dictPending.set(id, pending);
    }
    return pending;
  }

  /**
   * Answers for the given forms: cached ones immediately, and up to `maxDictLookups` new ones.
   * The call waits `dictBudgetMs` for the forms it must have (the first `needed` of the list)
   * and only `REFINE_BUDGET_MS` for the rest, which merely refine what the lexicon already
   * gave. Late answers still land in the cache for next time. With `cachedOnly`, nothing new
   * is asked.
   */
  async function consult(
    index: LexIndex,
    forms: Array<{ surface: string; key: string }>,
    cachedOnly = false,
    needed = forms.length,
  ): Promise<Map<string, DictAnswer>> {
    const out = new Map<string, DictAnswer>();
    // Without a lexicon there is nothing to map answers onto (and nothing worth caching).
    if (!dictFallback || !index.entries.length) return out;
    const must: Array<Promise<void>> = [];
    const may: Array<Promise<void>> = [];
    const asked = new Set<string>();
    let started = 0;
    forms.forEach(({ surface, key }, at) => {
      if (out.has(key) || asked.has(key)) return;
      const cached = dictCache.get(`${index.lang}:${key}`);
      if (cached) {
        out.set(key, cached);
        return;
      }
      if (cachedOnly) return;
      const inFlight = dictPending.has(`${index.lang}:${key}`);
      if (!inFlight && started >= maxDictLookups) return;
      if (!inFlight) started++;
      asked.add(key);
      (at < needed ? must : may).push(
        ask(index, surface, key).then((answer) => void out.set(key, answer)),
      );
    });
    const within = async (waiting: Array<Promise<void>>, ms: number) => {
      if (!waiting.length) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const budget = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      });
      await Promise.race([Promise.all(waiting), budget]);
      clearTimeout(timer);
    };
    const refineBudget = Math.min(dictBudgetMs, REFINE_BUDGET_MS);
    const began = Date.now();
    await within([...must, ...may], refineBudget);
    await within(must, dictBudgetMs - (Date.now() - began));
    return out;
  }

  /* ───────────── tokenising ───────────── */

  async function drafts(
    lang: LangCode,
    text: string,
    purpose: 'tokens' | 'romanisation',
  ): Promise<Draft[]> {
    const useDictionary = purpose === 'tokens';
    const { index } = await state(lang);
    const env: TokenizeEnv = {};
    if (lang === 'zh') {
      const pinyin = await loadPinyin();
      if (pinyin) env.pinyin = pinyin;
      if (dictFallback) {
        // Romanising only reuses what tokenising already learnt, so that both segment alike.
        const candidates = unknownHanSegments(index, text).map((key) => ({ surface: key, key }));
        if (candidates.length) {
          const answers = await consult(index, candidates, !useDictionary);
          const words = new Set<string>();
          for (const [key, answer] of answers) if (answer.listed) words.add(key);
          if (words.size) env.dictWords = words;
        }
      }
      return tokenizeSync(index, text, env);
    }

    const out = tokenizeSync(index, text, env);
    if (!dictFallback) return out;
    const approximate = (draft: Draft) => lang === 'bn' && draft.romSource === 'rule';
    // What to ask the dictionary about, whichever of tokens or romanisation is wanted (so that
    // both come out the same):
    //  - forms the lexicon cannot place at all: its form-of data may, and has their romanisation;
    //  - forms with several readings: which is the most frequent one (the pack's order). Arabic
    //    is asked about every word: unvowelled, half its words are homographs, and the lexicon's
    //    form lists (trimmed to the commonest) miss a reading for one word in five;
    //  - the romanisation of a form that is not a headword (ar: there is none otherwise; bn:
    //    the rule-based one is an approximation).
    const wanted = (draft: Draft): boolean => {
      if (!draft.isWord || !hasTargetScript(lang, draft.surface)) return false;
      if (draft.unknown) return purpose === 'tokens' || !draft.rom || approximate(draft);
      return draft.hits.length > 1 || lang === 'ar' || approximate(draft);
    };
    // Worth the full wait: a word that would otherwise stay unknown, or leave the text unromanised.
    const must = out.filter(
      (draft) => draft.unknown && wanted(draft) && (purpose === 'tokens' || !draft.rom),
    );
    const may = out.filter((draft) => wanted(draft) && !must.includes(draft));
    if (!must.length && !may.length) return out;
    const answers = await consult(index, [...must, ...may], false, must.length);
    for (const draft of [...must, ...may]) {
      const answer = answers.get(draft.key);
      if (!answer) continue;
      if (answer.hits.length) {
        if (draft.unknown) {
          draft.hits = answer.hits;
          draft.unknown = false;
        } else reorderCandidates(lang, draft, answer.hits); // the dictionary's order of the readings
      }
      if (answer.rom && (!draft.rom || approximate(draft))) {
        draft.rom = answer.rom;
        draft.romSource = 'pack';
      }
    }
    if (lang === 'ar') settleArabic(out);
    return out;
  }

  function toToken(draft: Draft): RawToken {
    const itemIds: string[] = [];
    for (const hit of draft.hits) if (!itemIds.includes(hit.entry.id)) itemIds.push(hit.entry.id);
    const token: RawToken = { surface: draft.surface, isWord: draft.isWord, itemIds };
    if (draft.rom && draft.isWord) token.rom = draft.rom;
    return token;
  }

  async function tokenize(lang: LangCode, text: string): Promise<RawToken[]> {
    const input = typeof text === 'string' ? text : String(text ?? '');
    if (!input) return [];
    try {
      return (await drafts(lang, input, 'tokens')).map(toToken);
    } catch {
      return tokenizeNaively(input).map(toToken);
    }
  }

  /* ───────────── romanising ───────────── */

  async function romanize(lang: LangCode, text: string): Promise<string | undefined> {
    if (LANGUAGES[lang]?.romanization === 'none' || typeof text !== 'string' || !text.trim())
      return undefined;
    let tokens: Draft[];
    try {
      tokens = await drafts(lang, text, 'romanisation');
    } catch {
      return undefined;
    }
    let out = '';
    let glue = true; // nothing emitted yet, or just after an opening bracket: no space before the next word
    let romanised = false;
    const punctuation = (surface: string) =>
      Array.from(asciiDigits(surface), (ch) => PUNCTUATION[ch] ?? ch).join('');
    for (let k = 0; k < tokens.length; k++) {
      const token = tokens[k] as Draft;
      const { surface } = token;
      const spaced = lang !== 'zh';
      if (!surface.trim()) {
        // Written with spaces: keep the writer's own spacing.
        if (spaced && out && !out.endsWith(' ')) out += ' ';
        continue;
      }
      if (token.isWord) {
        let piece = surface;
        if (hasTargetScript(lang, surface)) {
          if (!token.rom) return undefined; // do not hand back a half-romanised sentence
          piece = token.rom;
          romanised = true;
        }
        out += (spaced || glue ? '' : ' ') + piece;
        // A particle written against a cloze gap keeps its hyphen: wa-____.
        if (
          lang === 'ar' &&
          /^_+$/.test(tokens[k + 1]?.surface ?? '') &&
          /^(?:wa|fa|bi|li|ka|sa)$/.test(piece)
        )
          out += '-';
        glue = false;
      } else if (spaced) {
        out += punctuation(surface);
      } else if (OPENERS.has(surface)) {
        out += (glue ? '' : ' ') + (PUNCTUATION[surface] ?? surface);
        glue = true;
      } else if (
        /^[\p{P}\p{S}]+$/u.test(surface) &&
        !/^\p{Extended_Pictographic}/u.test(surface) &&
        !/^_+$/.test(surface)
      ) {
        out += punctuation(surface);
        glue = false;
      } else {
        out += (glue ? '' : ' ') + asciiDigits(surface); // numbers, emoji
        glue = false;
      }
    }
    return romanised ? out.trim() || undefined : undefined;
  }

  /* ───────────── answer checking ───────────── */

  /** Pinyin readings of a short Han answer, from whatever is already in memory. */
  function readings(han: string): string[] {
    const out: string[] = [];
    const loaded = ready.get('zh');
    if (loaded) {
      for (const hit of loaded.index.hits(dictKey('zh', han)))
        if (hit.exact && hit.entry.rom) out.push(hit.entry.rom);
    } else void state('zh').catch(() => undefined);
    const pinyin = pinyinIfLoaded();
    if (pinyin) out.push(...pinyinReadings(pinyin, han));
    else void loadPinyin(); // ready for the next answer
    return out;
  }

  function compare(lang: LangCode, expected: string[], given: string): CompareResult {
    try {
      return compareAnswer(lang, expected, given, lang === 'zh' ? { readings } : undefined);
    } catch {
      return { correct: false, close: false, accentOnly: false };
    }
  }

  return {
    tokenize,
    romanize,
    normalize: (lang, text) => normalizeAnswer(lang, text),
    compare,
    preload,
  };
}
