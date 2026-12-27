/**
 * `createLanguageTools(content)` — the `LanguageTools` service: tokenise + lemmatise, romanise,
 * and check answers, for zh, hi, es, ar, fr, bn and pt.
 *
 * Everything heavy is loaded once per language and then reused: the lexicon's form index, and
 * for Mandarin the pinyin library. After that first load, tokenising is synchronous work — a
 * 200-token text takes a few milliseconds — except for the optional dictionary fallback, which
 * is bounded in both the number of lookups and the time it may take.
 */
import { getLexIndex, type LexHit, type LexIndex } from '@/content/lex-index';
import type { ContentRepo, DictEntry, LexEntry } from '@/contracts/content';
import { dictKey } from '@/contracts/dict-key';
import { LANGUAGES, type LangCode } from '@/contracts/languages';
import type { LanguageTools, RawToken } from '@/contracts/services';
import { asciiDigits, hasTargetScript } from './fold';
import { compareAnswer, normalizeAnswer, type CompareResult } from './normalize';
import { loadPinyin, pinyinIfLoaded, pinyinReadings } from './pinyin';
import {
  tokenizeNaively,
  tokenizeSync,
  unknownHanSegments,
  type Draft,
  type TokenizeEnv,
} from './tokenize';

export interface LanguageToolsOptions {
  /**
   * Ask the wider dictionary (`content.lookup`) about forms the core lexicon cannot place, to
   * lemmatise them through form-of data and, for Chinese, to keep real words whole. Default: true.
   */
  dictFallback?: boolean;
  /** New dictionary lookups started per `tokenize` call (cached answers are free). Default: 12. */
  maxDictLookups?: number;
  /** How long one `tokenize` call waits for those lookups before answering without them. Default: 1200 ms. */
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

/** What the wider dictionary said about a form the lexicon did not know. */
interface DictAnswer {
  /** Lexicon entries reached through the dictionary's form-of data. */
  hits: LexHit[];
  /** The dictionary lists the form itself (as a headword or an inflected form). */
  listed: boolean;
  rom?: string;
}

const NO_ENTRIES: LexEntry[] = [];
const DICT_CACHE_LIMIT = 4000;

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

  function toAnswer(index: LexIndex, key: string, entries: DictEntry[]): DictAnswer {
    const hits: LexHit[] = [];
    let rom: string | undefined;
    let listed = false;
    for (const entry of entries) {
      if (!entry || typeof entry.headword !== 'string') continue;
      // Only entries under this very headword count (as a word, or as a form pointing at its
      // lemma): a lookup may also answer with lemmas it followed to, or words inside the form.
      if (dictKey(index.lang, entry.headword) !== key) continue;
      listed = true;
      if (!rom && entry.rom) rom = entry.rom;
      const lemmaKey = dictKey(index.lang, entry.formOf ?? entry.headword);
      const lemmas = index.hits(lemmaKey).filter((hit) => hit.exact);
      const samePos = lemmas.filter((hit) => hit.entry.pos === entry.pos);
      for (const hit of samePos.length ? samePos : lemmas) {
        if (!hits.some((h) => h.entry === hit.entry))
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
      pending = content
        .lookup(index.lang, surface)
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
   * Answers for the given forms: cached ones immediately, up to `maxDictLookups` new ones if
   * they arrive within the time budget. Late answers still land in the cache for next time.
   * With `cachedOnly`, nothing new is asked.
   */
  async function consult(
    index: LexIndex,
    forms: Array<{ surface: string; key: string }>,
    cachedOnly = false,
  ): Promise<Map<string, DictAnswer>> {
    const out = new Map<string, DictAnswer>();
    // Without a lexicon there is nothing to map answers onto (and nothing worth caching).
    if (!dictFallback || !index.entries.length) return out;
    const waiting: Array<Promise<void>> = [];
    let started = 0;
    for (const { surface, key } of forms) {
      if (out.has(key)) continue;
      const cached = dictCache.get(`${index.lang}:${key}`);
      if (cached) {
        out.set(key, cached);
        continue;
      }
      if (cachedOnly) continue;
      const inFlight = dictPending.has(`${index.lang}:${key}`);
      if (!inFlight && started >= maxDictLookups) continue;
      if (!inFlight) started++;
      waiting.push(ask(index, surface, key).then((answer) => void out.set(key, answer)));
    }
    if (waiting.length) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const budget = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, dictBudgetMs);
      });
      await Promise.race([Promise.all(waiting), budget]);
      clearTimeout(timer);
    }
    return out;
  }

  /* ───────────── tokenising ───────────── */

  async function drafts(
    lang: LangCode,
    text: string,
    purpose: 'tokens' | 'romanisation',
  ): Promise<Draft[]> {
    // Romanising needs the dictionary only for Arabic (romanisations of inflected forms).
    const useDictionary = purpose === 'tokens' || lang === 'ar';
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
    if (useDictionary && dictFallback) {
      const wantsRom = (draft: Draft) =>
        purpose === 'romanisation' &&
        draft.isWord &&
        !draft.rom &&
        hasTargetScript(lang, draft.surface);
      const unknown = out.filter((draft) => draft.unknown || wantsRom(draft));
      if (unknown.length) {
        const answers = await consult(index, unknown);
        for (const draft of unknown) {
          const answer = answers.get(draft.key);
          if (!answer) continue;
          if (answer.hits.length && !draft.hits.length) {
            draft.hits = answer.hits;
            draft.unknown = false;
          }
          if (!draft.rom && answer.rom) draft.rom = answer.rom;
        }
      }
    }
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
    for (const token of tokens) {
      const { surface } = token;
      if (!surface.trim()) continue;
      if (token.isWord) {
        let piece = surface;
        if (hasTargetScript(lang, surface)) {
          if (!token.rom) return undefined; // do not hand back a half-romanised sentence
          piece = token.rom;
          romanised = true;
        }
        out += (glue ? '' : ' ') + piece;
        glue = false;
      } else if (OPENERS.has(surface)) {
        out += (glue ? '' : ' ') + (PUNCTUATION[surface] ?? surface);
        glue = true;
      } else if (/^[\p{P}\p{S}]+$/u.test(surface) && !/^\p{Extended_Pictographic}/u.test(surface)) {
        out += Array.from(surface, (ch) => PUNCTUATION[ch] ?? ch).join('');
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
