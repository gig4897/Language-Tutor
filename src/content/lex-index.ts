/**
 * In-memory index over one language's core lexicon. Built once per language (and shared between
 * the content repo and the language tools, which both key it off the same `entries` array):
 *
 *  - form index: dictKey(lemma | inflected form) → entries, for lemmatising and exact lookup
 *  - loose index: accent-free / nukta-free keys, built lazily on the first exact miss
 *  - search data: folded lemmas, romanisation keys and an English gloss word index, built
 *    lazily on the first dictionary search
 *
 * A 5,000-entry lexicon with ~100k forms indexes in tens of milliseconds; every query after
 * that is a handful of Map lookups or one linear scan over short strings.
 */
import type { DictEntry, LexEntry } from '@/contracts/content';
import { dictKey } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';
import { hasTargetScript, isLatinLang, looseFromKey, looseKey, pinyinKey, romanKey, stripLatinDiacritics } from '@/lang/fold';

/** A lexicon entry reached from a surface form. */
export interface LexHit {
  entry: LexEntry;
  /** True when the form is the lemma itself; false when it is one of its inflected forms. */
  exact: boolean;
}

export interface LexSearchResult {
  entries: LexEntry[];
  /** True if something matched exactly (headword, form, romanisation or a whole gloss). */
  strong: boolean;
}

/**
 * A reference to an entry, packed into one number: the entry's index times 64, plus 0 when the
 * key is the lemma or 1 + the position of the form in `forms` (capped) when it is a form.
 */
type Slot = number | number[];
const SLOTS = 64;
const entryOf = (code: number): number => Math.floor(code / SLOTS);
const formOf = (code: number): number => code % SLOTS;

function addCode(map: Map<string, Slot>, key: string, code: number): void {
  const slot = map.get(key);
  if (slot === undefined) map.set(key, code);
  else if (typeof slot === 'number') {
    if (entryOf(slot) !== entryOf(code)) map.set(key, [slot, code]);
  } else if (!slot.some((have) => entryOf(have) === entryOf(code))) slot.push(code);
}

const codesOf = (slot: Slot | undefined): number[] => (slot === undefined ? [] : typeof slot === 'number' ? [slot] : slot);

/**
 * How much less likely a surface form is to belong to an entry when it is the entry's n-th
 * listed form rather than its headword: rank × (n + 1). Packs list an entry's forms most
 * frequent first, so a verb's commonest forms still beat a rarer noun spelled the same way,
 * while a rare plural does not beat a headword (سوق is a market before it is "legs").
 *
 * This is an estimate: the first candidate is the pack's first for about five ambiguous forms in
 * six. Where the pack ships its own order (`readings` in lexicon.json, see `setPackReadings`),
 * `hits` uses that instead; the rarest forms are not in it, so callers that have the dictionary
 * shard's answer should still reorder with it (the language tools do).
 */
const formPenalty = (position: number): number => position + 1;

const GLOSS_STOPWORDS = new Set(['to', 'a', 'an', 'the', 'of', 'or', 'and', 'in', 'on', 'at', 'for', 'be', 'is', 'it', 'as', 'by']);

function normGloss(gloss: string): string {
  const s = stripLatinDiacritics(gloss)
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.replace(/^(?:to|a|an|the) (?=\S)/, '');
}

interface SearchData {
  lemmaLoose: string[];
  /** Romanisation key per entry ('' when the entry has none): pinyin letters or `romanKey`. */
  rom: string[];
  /** zh only: tone digits of the entry's pinyin. */
  tones: string[];
  /** hi/bn: the key as people type it when ṛ is written d ("ladka" for laṛkā); '' if the same. */
  romTyped: string[];
  gloss: string[][];
  /** For each wording in `gloss`, the index of the sense (gloss string) it came from. */
  glossSense: number[][];
  wholeGloss: Map<string, number[]>;
  glossWords: Map<string, number[]>;
}

const TIER = 10_000_000;

export class LexIndex {
  readonly lang: LangCode;
  readonly entries: readonly LexEntry[];
  readonly byId = new Map<string, LexEntry>();
  /** Longest headword or form, in UTF-16 units (an upper bound for longest-match segmentation). */
  readonly maxKeyLength: number;
  /** True if most multi-syllable romanisations are written with spaces ("píng guǒ"). */
  readonly romSpaced: boolean;

  private readonly forms = new Map<string, Slot>();
  private readonly order: LexReadings | undefined;
  private loose: Map<string, Slot> | undefined;
  private searchData: SearchData | undefined;

  constructor(lang: LangCode, entries: readonly LexEntry[]) {
    this.lang = lang;
    this.entries = entries;
    this.order = packReadings.get(entries);
    let longest = 1;
    let spaced = 0;
    let unspaced = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i] as LexEntry;
      if (!entry || typeof entry.lemma !== 'string') continue;
      if (!this.byId.has(entry.id)) this.byId.set(entry.id, entry);
      const lemmaKey = dictKey(lang, entry.lemma);
      if (!lemmaKey) continue;
      addCode(this.forms, lemmaKey, i * SLOTS);
      if (lemmaKey.length > longest) longest = lemmaKey.length;
      if (lang === 'zh' && entry.rom && lemmaKey.length > 1) {
        if (/\s/.test(entry.rom.trim())) spaced++;
        else unspaced++;
      }
      if (!entry.forms) continue;
      let position = 0;
      for (const form of entry.forms) {
        if (typeof form !== 'string') continue;
        const key = dictKey(lang, form);
        if (!key || key === lemmaKey) continue;
        position = Math.min(position + 1, SLOTS - 1);
        addCode(this.forms, key, i * SLOTS + position);
        if (key.length > longest) longest = key.length;
      }
    }
    this.maxKeyLength = longest;
    this.romSpaced = spaced >= unspaced;
  }

  /** Number of distinct surface keys (headwords + forms). */
  get size(): number {
    return this.forms.size;
  }

  /** Is this exact `dictKey` a headword or a known form? */
  has(key: string): boolean {
    return this.forms.has(key);
  }

  /** Frequency rank of the best entry for an exact `dictKey` (forms are penalised), if any. */
  rankOf(key: string): number | undefined {
    const slot = this.forms.get(key);
    if (slot === undefined) return undefined;
    let best = Infinity;
    for (const code of codesOf(slot)) {
      const entry = this.entries[entryOf(code)];
      if (!entry) continue;
      const score = (entry.rank || TIER) * formPenalty(formOf(code));
      if (score < best) best = score;
    }
    return best;
  }

  /** Entries for an exact `dictKey`, best first. */
  hits(key: string): LexHit[] {
    const found = this.decode(codesOf(this.forms.get(key)));
    const ids = found.length > 1 && this.order && Object.hasOwn(this.order, key) ? this.order[key] : undefined;
    if (!ids) return found;
    // The pack's own order (counted, not estimated) first; whatever it leaves out keeps its place after.
    const place = (hit: LexHit) => {
      const at = ids.indexOf(hit.entry.id);
      return at < 0 ? ids.length : at;
    };
    return found.sort((a, b) => place(a) - place(b));
  }

  /**
   * Second-chance matching on the loose key (missing accents, nukta, nasal variants). For
   * es/fr/pt it only restores accents the writer left out: "cancion" finds canción, but a
   * written accent is taken at its word — "là" is never read as "la".
   */
  looseHits(form: string): LexHit[] {
    const key = looseKey(this.lang, form);
    if (!key) return [];
    if (isLatinLang(this.lang) && key !== dictKey(this.lang, form)) return this.hits(dictKey(this.lang, form));
    const codes = codesOf(this.forms.get(key)).slice();
    for (const code of codesOf(this.ensureLoose().get(key))) if (!codes.some((have) => entryOf(have) === entryOf(code))) codes.push(code);
    return this.decode(codes);
  }

  /** Exact hits, or loose ones when there is no exact hit. */
  resolve(form: string): LexHit[] {
    const key = dictKey(this.lang, form);
    if (!key) return [];
    const exact = this.hits(key);
    return exact.length ? exact : this.looseHits(form);
  }

  private decode(codes: number[]): LexHit[] {
    const scored: Array<{ hit: LexHit; score: number }> = [];
    for (const code of codes) {
      const entry = this.entries[entryOf(code)];
      if (entry) scored.push({ hit: { entry, exact: formOf(code) === 0 }, score: (entry.rank || TIER) * formPenalty(formOf(code)) });
    }
    if (scored.length > 1) scored.sort((a, b) => a.score - b.score || Number(b.hit.exact) - Number(a.hit.exact));
    return scored.map((s) => s.hit);
  }

  private ensureLoose(): Map<string, Slot> {
    if (this.loose) return this.loose;
    const loose = new Map<string, Slot>();
    for (const [key, slot] of this.forms) {
      const lk = looseFromKey(this.lang, key);
      if (lk === key) continue;
      for (const code of codesOf(slot)) addCode(loose, lk, code);
    }
    this.loose = loose;
    return loose;
  }

  private ensureSearch(): SearchData {
    if (this.searchData) return this.searchData;
    const { lang, entries } = this;
    const data: SearchData = { lemmaLoose: [], rom: [], tones: [], romTyped: [], gloss: [], glossSense: [], wholeGloss: new Map(), glossWords: new Map() };
    const push = (map: Map<string, number[]>, key: string, i: number) => {
      const list = map.get(key);
      if (!list) map.set(key, [i]);
      else if (list[list.length - 1] !== i) list.push(i);
    };
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i] as LexEntry;
      data.lemmaLoose.push(looseKey(lang, entry.lemma));
      if (entry.rom && lang === 'zh') {
        const pk = pinyinKey(entry.rom);
        data.rom.push(pk.letters);
        data.tones.push(pk.tones);
        data.romTyped.push('');
      } else {
        const rom = entry.rom && !isLatinLang(lang) ? romanKey(entry.rom) : '';
        data.rom.push(rom);
        data.tones.push('');
        data.romTyped.push(rom && /ṛ/.test(entry.rom as string) ? romanKey((entry.rom as string).replace(/ṛ/g, 'd')) : '');
      }
      // "to put in, insert" is one sense worded twice: index each wording on its own, and
      // remember which sense it belongs to (the first listed sense is the main one).
      const glosses: string[] = [];
      const senses: number[] = [];
      (entry.glosses ?? []).forEach((gloss, sense) => {
        for (const part of gloss.split(/[,;]/)) {
          const text = normGloss(part);
          if (!text) continue;
          glosses.push(text);
          senses.push(sense);
          push(data.wholeGloss, text, i);
          for (const word of text.split(' ')) if (word && !GLOSS_STOPWORDS.has(word)) push(data.glossWords, word, i);
        }
      });
      data.gloss.push(glosses);
      data.glossSense.push(senses);
    }
    this.searchData = data;
    return data;
  }

  /**
   * Dictionary-screen search over the core lexicon. Target-script (or, for es/fr/pt, any)
   * queries match headwords and forms by prefix; Latin queries on zh/hi/bn/ar match the
   * romanisation; every Latin query also matches English glosses. Ranked by match quality,
   * then frequency.
   */
  search(query: string, limit: number): LexSearchResult {
    const raw = query.normalize('NFC').trim();
    if (!raw || limit <= 0) return { entries: [], strong: false };
    const { lang, entries } = this;
    const data = this.ensureSearch();
    const best = new Map<number, number>();
    const offer = (i: number, tier: number, weight = 1) => {
      const rank = (entries[i] as LexEntry).rank || TIER;
      const value = tier * TIER + Math.min(rank * weight, TIER - 1);
      const current = best.get(i);
      if (current === undefined || value < current) best.set(i, value);
    };

    const latinLang = isLatinLang(lang);
    const targetQuery = latinLang || hasTargetScript(lang, raw);

    if (targetQuery) {
      const key = dictKey(lang, raw);
      const lk = looseKey(lang, raw);
      for (const code of codesOf(this.forms.get(key))) offer(entryOf(code), formOf(code) ? 2 : 0);
      if (lk !== key) for (const code of codesOf(this.forms.get(lk))) offer(entryOf(code), formOf(code) ? 2 : 1);
      for (const code of codesOf(this.ensureLoose().get(lk))) offer(entryOf(code), formOf(code) ? 2 : 1);
      if (lk) {
        for (let i = 0; i < data.lemmaLoose.length; i++) if ((data.lemmaLoose[i] as string).startsWith(lk)) offer(i, 3);
      }
      // Prefix over inflected forms: only worth a scan when headwords did not fill the page.
      if (best.size < limit && Array.from(key).length >= 2) {
        for (const [formKey, slot] of this.forms) {
          if (!formKey.startsWith(key)) continue;
          for (const code of codesOf(slot)) if (formOf(code)) offer(entryOf(code), 5);
        }
      }
    }

    if (latinLang || !hasTargetScript(lang, raw)) {
      if (lang === 'zh') {
        const pk = pinyinKey(raw);
        if (pk.letters) {
          for (let i = 0; i < data.rom.length; i++) {
            const rom = data.rom[i] as string;
            if (!rom) continue;
            if (rom === pk.letters) offer(i, !pk.toned ? 2 : data.tones[i] === pk.tones ? 1 : 4);
            else if (rom.startsWith(pk.letters)) offer(i, pk.toned && !(data.tones[i] as string).startsWith(pk.tones) ? 5 : 3);
          }
        }
      } else if (!latinLang) {
        const rk = romanKey(raw);
        if (rk) {
          for (let i = 0; i < data.rom.length; i++) {
            const rom = data.rom[i] as string;
            if (!rom) continue;
            const typed = data.romTyped[i] as string;
            if (rom === rk || typed === rk) offer(i, 1);
            else if (rk.length >= 2 && (rom.startsWith(rk) || (typed !== '' && typed.startsWith(rk)))) offer(i, 3);
          }
        }
      }

      const gq = normGloss(raw);
      if (gq) {
        /** The sense (0 = main) of the first wording that passes, or -1. */
        const glossPos = (i: number, test: (gloss: string) => boolean): number => {
          const at = (data.gloss[i] as string[]).findIndex(test);
          return at < 0 ? -1 : ((data.glossSense[i] as number[])[at] as number);
        };
        // The query is the whole meaning: best when it is the word's main sense ("eat" finds
        // manger before prendre, which can also mean to eat).
        for (const i of data.wholeGloss.get(gq) ?? []) {
          const sense = Math.max(0, glossPos(i, (g) => g === gq));
          offer(i, sense === 0 ? 2 : 3, 1 + sense);
        }
        const words = gq.split(' ');
        const anchor = words.find((w) => !GLOSS_STOPWORDS.has(w));
        if (anchor) {
          const phrase = ` ${gq} `;
          for (const i of data.glossWords.get(anchor) ?? []) {
            const pos = glossPos(i, (g) => ` ${g} `.includes(phrase));
            if (pos >= 0) offer(i, 4, 1 + pos);
            else if (words.length > 1) {
              const all = glossPos(i, (g) => words.every((w) => ` ${g} `.includes(` ${w} `)));
              if (all >= 0) offer(i, 5, 1 + all);
            }
          }
          if (words.length === 1 && gq.length >= 3) {
            for (const [word, list] of data.glossWords) {
              if (word === gq || !word.startsWith(gq)) continue;
              for (const i of list) offer(i, 5, 2);
            }
          }
        }
      }
    }

    const ranked = [...best.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    return {
      entries: ranked.slice(0, limit).map(([i]) => entries[i] as LexEntry),
      strong: ranked.length > 0 && (ranked[0] as [number, number])[1] < 3 * TIER,
    };
  }
}

/** `readings` of a lexicon pack: ambiguous form (`dictKey`) → lexicon ids, most frequent first. */
export type LexReadings = Readonly<Record<string, readonly string[]>>;

const packReadings = new WeakMap<readonly LexEntry[], LexReadings>();

/** Record a pack's reading order for its entries array. Call before the array is first indexed. */
export function setPackReadings(entries: readonly LexEntry[], readings: unknown): void {
  if (!readings || typeof readings !== 'object' || Array.isArray(readings)) return;
  if (Object.values(readings).every((ids) => Array.isArray(ids))) packReadings.set(entries, readings as LexReadings);
}

const indexes = new WeakMap<readonly LexEntry[], LexIndex>();

/** The (cached) index for a lexicon array. The same array always yields the same index. */
export function getLexIndex(lang: LangCode, entries: readonly LexEntry[]): LexIndex {
  let index = indexes.get(entries);
  if (!index || index.lang !== lang) {
    index = new LexIndex(lang, entries);
    indexes.set(entries, index);
  }
  return index;
}

/** A core-lexicon entry in the shape the dictionary screen consumes. */
export function lexToDict(entry: LexEntry): DictEntry {
  const out: DictEntry = { headword: entry.lemma, pos: entry.pos, glosses: entry.glosses.slice(), rank: entry.rank };
  if (entry.rom) out.rom = entry.rom;
  if (entry.ipa) out.ipa = entry.ipa;
  if (entry.gender) out.gender = entry.gender;
  if (entry.tags?.length) out.tags = entry.tags.slice();
  return out;
}
