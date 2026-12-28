/**
 * The pipeline for every language whose words inflect (all but Chinese):
 *
 *   Wiktionary lemmas + form-of data ─┐
 *   surface frequencies ──────────────┼─► lemma masses ─► ranked lexicon ─► dictionary shards
 *   Tatoeba sentence pairs ───────────┘
 */
import type { DictEntry, LexEntry, LexExample, Pos } from '../../../src/contracts/content';
import { dictKey } from '../../../src/contracts/dict-key';
import { rankToB } from '../../../src/contracts/difficulty';
import type { LangCode } from '../../../src/contracts/languages';
import { stripAffixes } from './affix';
import { CONTENT_DIR, LANG_CONFIG } from './config';
import { cachePath } from './download';
import { emojiFor, type EmojiTable } from './emoji';
import { collectTranslationEvidence, glossStems, looseStems } from './evidence';
import { loadTatoebaPairs, romanizeByWords, selectExamples, tokenize } from './examples';
import { loadFreqSource, splitCompound, type FreqTable } from './freq';
import { cleanGlossText, isCognate, isExplicitOnly, pickGlosses, senseDemotion, type PickedGlosses } from './gloss';
import { readLines } from './io';
import { allocate, blendMasses, rankLemmas, type Candidate, type LemmaInfo } from './lemmatize';
import { makeRomanizer } from './romanize';
import { isCoreName } from './names';
import { EXAMPLE_BLOCKLIST, GLOSS_OVERRIDES, IGNORED_SURFACES, LEMMA_ALIASES, LEXICON_BLOCKLIST, RARE_LEMMAS, SURFACE_OVERRIDES } from './overrides';
import { buildEnglishIndex, compactDictEntry, DICT_MAX_BYTES, dictEntryBytes, READINGS_MAX_BYTES } from './pack';
import { headPrior, mergeLemma, parseEntry, type KaikkiEntry, type Lemma, type Pointer } from './wiktionary';

/** Hindi spelling without nuqta, and with anusvara for candrabindu. */
export const plainHindi = (key: string): string => key.replace(/\u093c/g, '').replace(/\u0901/g, '\u0902');

export interface BuildOptions {
  emoji: EmojiTable;
  lexiconSize?: number;
  dictHeadwords?: number;
  /** Where the authored content lives (its romanisation is the reference). */
  contentDir?: string;
  log?: (msg: string) => void;
}

export interface BuildResult {
  entries: LexEntry[];
  dict: Map<string, DictEntry[]>;
  /** Ordered readings of ambiguous surface forms (dictKey → lexicon ids, most frequent first). */
  readings?: Record<string, string[]>;
  /** English → target reverse index. */
  english?: Map<string, DictEntry[]>;
  notes: string[];
}

const REGISTER_TAGS = ['colloquial', 'informal', 'formal', 'slang', 'vulgar', 'literary'];
const ABBREV_TAGS = ['abbreviation', 'initialism', 'acronym', 'clipping', 'ellipsis'];
const VULGAR_TAGS = ['vulgar', 'offensive', 'slur'];
/** How many times more frequent the taught variety's spelling must be before a lemma is shown in it. */
const RESPELL_RATIO = 1.5;
const DICT_BUDGET = DICT_MAX_BYTES - 500_000;

export async function buildLanguage(lang: Exclude<LangCode, 'zh'>, opts: BuildOptions): Promise<BuildResult> {
  const cfg = LANG_CONFIG[lang];
  const log = opts.log ?? (() => {});
  const lexiconSize = opts.lexiconSize ?? 5000;
  const dictHeadwords = opts.dictHeadwords ?? 40000;
  const notes: string[] = [];
  const isToken = (k: string) => cfg.token.test(k);
  const latin = lang === 'es' || lang === 'fr' || lang === 'pt';

  /* 1 ─ surface frequencies */
  const tables: FreqTable[] = [];
  for (const source of cfg.freq) {
    const t = await loadFreqSource(source, cfg);
    tables.push(t);
    log(`  ${source.label}: ${t.counts.size} types, ${t.total} tokens`);
  }
  const inFreq = (k: string) => tables.some((t) => t.counts.has(k));

  /* 2 ─ Wiktionary */
  const lemmas: Lemma[] = [];
  const byId = new Map<string, number>();
  const pointers: Pointer[] = [];
  const extraLemmas: Lemma[] = [];
  const aliases = new Map(Object.entries(LEMMA_ALIASES[lang] ?? {}));
  const aliasKeys: Array<[string, string]> = [];
  let order = 0;
  for (const [vi, source] of cfg.kaikki.entries()) {
    for await (const line of readLines(cachePath(source.download))) {
      if (!line) continue;
      const parsed = parseEntry(JSON.parse(line) as KaikkiEntry, order++, {
        lang, isToken, preferRegions: cfg.preferRegions, variety: source.variety,
      });
      if (parsed.lemma) {
        if (vi > 0) {
          extraLemmas.push(parsed.lemma);
          continue;
        }
        // (a Map, not an object: Spanish has the headword "constructor")
        const alias = aliases.get(parsed.lemma.word);
        if (alias) {
          aliasKeys.push([parsed.lemma.key, `${alias}|${parsed.lemma.pos}`]);
          parsed.lemma.word = alias;
          parsed.lemma.lemma = alias;
          parsed.lemma.key = dictKey(lang, alias);
          parsed.lemma.forms.delete(parsed.lemma.key);
        }
        const id = `${parsed.lemma.lemma}|${parsed.lemma.pos}`;
        const at = byId.get(id);
        if (at === undefined) {
          byId.set(id, lemmas.length);
          lemmas.push(parsed.lemma);
        } else mergeLemma(lemmas[at]!, parsed.lemma);
      }
      if (parsed.pointer && vi === 0) pointers.push(parsed.pointer);
    }
  }
  log(`  Wiktionary: ${lemmas.length} lemma entries, ${pointers.length} form-of entries`);

  /* 2a ─ show a lemma in the taught variety's standard spelling (Brazilian controle, fato — not controlo, facto) */
  for (const p of pointers) {
    if (!p.standard) continue;
    const oldId = `${p.targets[0]}|${p.pos}`;
    const at = byId.get(oldId);
    if (at === undefined || p.targets[0] === p.word) continue;
    const l = lemmas[at]!;
    // Only a spelling the corpus clearly prefers: metro (also "metre") is not renamed to metrô.
    if (!tables.some((t) => (t.counts.get(p.key) ?? 0) >= RESPELL_RATIO * Math.max(1, t.counts.get(l.key) ?? 0))) continue;
    const newId = `${p.word}|${p.pos}`;
    const oldKey = l.key;
    const homograph = byId.get(newId);
    if (homograph !== undefined) {
      // fato "fact" and fato "suit" become one entry, the respelled word's senses first.
      const other = lemmas[homograph]!;
      mergeLemma(l, other);
      other.senses = [];
      other.forms.clear();
    }
    l.word = p.word;
    l.lemma = p.word;
    l.key = p.key;
    l.ipa = p.ipa ?? l.ipa;
    l.forms.delete(p.key);
    if (isToken(oldKey)) l.forms.set(oldKey, headPrior(l.pos) * 0.5);
    byId.set(newId, at);
    aliasKeys.push([oldKey, newId]);
  }

  /* 2b ─ one romanisation scheme per language: the authored content's (see romanize.ts) */
  if (lang === 'ar' || lang === 'bn' || lang === 'hi') {
    const romanizer = makeRomanizer(lang, opts.contentDir ?? CONTENT_DIR);
    const convertLemma = (l: Lemma) => {
      l.rom = romanizer.lemma(l.lemma, l.rom, l.ipa);
      if (l.formRom) for (const [k, r] of l.formRom) l.formRom.set(k, romanizer.authored(k) ?? romanizer.text(r));
      for (const ex of l.examples) if (ex.rom) ex.rom = romanizer.text(ex.rom);
    };
    lemmas.forEach(convertLemma);
    extraLemmas.forEach(convertLemma);
    for (const p of pointers) if (p.rom) p.rom = romanizer.authored(p.word) ?? romanizer.text(p.rom);
  }

  const byKey = new Map<string, number[]>();
  for (const [i, l] of lemmas.entries()) {
    const list = byKey.get(l.key);
    if (list) list.push(i);
    else byKey.set(l.key, [i]);
  }
  // "third-person of আছ-" must still find the lemma now shown as আছে.
  for (const [oldKey, id] of aliasKeys) {
    const at = byId.get(id);
    if (at !== undefined) byKey.set(oldKey, [...(byKey.get(oldKey) ?? []), at]);
  }

  /* 3 ─ glosses (function words defined as "apocopic form of X" borrow X's glosses) */
  const pick = (l: Lemma, max = 4, wide = false) =>
    pickGlosses(l.senses.filter((s) => !s.inherit), { max, preferRegions: cfg.preferRegions, keepPointers: wide, wide });
  for (const l of lemmas) {
    for (const s of l.senses) {
      if (!s.inherit) continue;
      const targets = byKey.get(dictKey(lang, s.inherit)) ?? [];
      const target = targets.find((t) => lemmas[t]!.pos === l.pos) ?? targets[0];
      const borrowed = target === undefined ? [] : pick(lemmas[target]!, 3).glosses;
      s.gloss = borrowed.join('; ');
      s.inherit = undefined;
    }
    l.senses = l.senses.filter((s) => s.gloss.length > 0);
  }
  const glossOverrides = new Map(Object.entries(GLOSS_OVERRIDES[lang] ?? {}));
  const picked: PickedGlosses[] = lemmas.map((l) => {
    const p = pick(l);
    const reviewed = glossOverrides.get(`${l.lemma}|${l.pos}`);
    return reviewed ? { ...p, glosses: reviewed, bestScore: Math.min(p.bestScore, 1) } : p;
  });
  const hasGloss = (i: number) => picked[i]!.glosses.length > 0;

  const sharesKeyWithCommonWord = (l: Lemma, test: (other: Lemma) => boolean) =>
    (byKey.get(l.key) ?? []).some((j) => lemmas[j] !== l && hasGloss(j) && test(lemmas[j]!));
  const rare = new Set(RARE_LEMMAS[lang] ?? []);
  const info: LemmaInfo[] = lemmas.map((l, i) => ({
    pos: l.pos,
    closed: l.closed,
    weak:
      rare.has(`${l.lemma}|${l.pos}`) ||
      picked[i]!.bestScore >= 2 ||
      // "Padre" (God the Father), "Estado": a capitalised variant never outranks the common word.
      (latin && l.word !== l.word.toLowerCase() && sharesKeyWithCommonWord(l, (o) => o.word === o.word.toLowerCase())) ||
      // সন্ধ্যা the given name never outranks সন্ধ্যা "evening" (countries and languages are another matter).
      (l.pos === 'name' && !isCoreName(picked[i]!.glosses[0]) && sharesKeyWithCommonWord(l, (o) => o.pos !== 'name')),
    marked: picked[i]!.bestScore >= 1,
    protect: l.pos === 'noun' && !!l.femaleEquivalent,
    order: l.order,
    page: l.word,
  }));

  /* 4 ─ form index: surface key → candidate lemmas */
  const index = new Map<string, Candidate[]>();
  const add = (key: string, lemma: number, head: boolean, prior: number, src?: Candidate['src']) => {
    let list = index.get(key);
    if (!list) index.set(key, (list = []));
    const existing = list.find((c) => c.lemma === lemma);
    if (!existing) list.push({ lemma, head, prior, src });
    else if (head && !existing.head) {
      existing.head = true;
      existing.prior = prior;
    } else if (!existing.head) {
      // A page that names the lemma outranks a table listing; its tags are also the better prior.
      if (existing.src === 'table' && src !== 'table') {
        existing.src = src;
        existing.prior = prior;
      } else existing.prior = Math.min(0.6, existing.prior + (src === 'table' ? 0 : prior));
    }
  };
  for (const [i, l] of lemmas.entries()) {
    if (!hasGloss(i) || l.multiword) continue;
    add(l.key, i, true, headPrior(l.pos));
    for (const [fk, prior] of l.forms) if (inFreq(fk)) add(fk, i, false, prior, 'table');
  }
  // Hindi is often written without the nuqta dot and with anusvara for candrabindu (काफी for
  // काफ़ी, यहां for यहाँ): every known form is also reachable under its plain spelling.
  if (lang === 'hi') {
    for (const [key, list] of [...index]) {
      const plain = plainHindi(key);
      if (plain === key || !inFreq(plain)) continue;
      for (const c of list) add(plain, c.lemma, false, c.head ? headPrior(lemmas[c.lemma]!.pos) * 0.5 : c.prior * 0.5, 'alt');
    }
  }
  const pointerByKey = new Map<string, Pointer[]>();
  for (const p of pointers) {
    const list = pointerByKey.get(p.key);
    if (list) list.push(p);
    else pointerByKey.set(p.key, [p]);
  }
  const resolveTargets = (p: Pointer, depth: number): number[] => {
    const out: number[] = [];
    for (const t of p.targets) {
      const tk = dictKey(lang, t);
      const cands = (byKey.get(tk) ?? []).filter(hasGloss);
      const same = cands.filter((c) => lemmas[c]!.pos === p.pos);
      // "des: plural of de (the letter)" must not land on the preposition de: where Wiktionary has
      // a page per form, an inflected form only ever points at a lemma of its own part of speech.
      const use = same.length || (cfg.formPages && !p.alt) ? same : cands;
      if (use.length) out.push(...use);
      else if (depth < 2) for (const next of pointerByKey.get(tk) ?? []) if (next !== p && next.pos === p.pos) out.push(...resolveTargets(next, depth + 1));
    }
    return [...new Set(out)];
  };
  const formRom = new Map<string, string>();
  for (const p of pointers) {
    if (p.rom && !formRom.has(p.key)) formRom.set(p.key, p.rom);
    if (!inFreq(p.key) || !isToken(p.key)) continue;
    for (const target of resolveTargets(p, 0)) add(p.key, target, false, p.prior, p.alt ? 'alt' : 'form');
  }
  if (cfg.formPages) {
    for (const [key, list] of index) {
      if (!list.some((c) => !c.head && c.src === 'form')) continue;
      const kept = list.filter((c) => c.head || c.src !== 'table');
      if (kept.length !== list.length) index.set(key, kept);
    }
  }
  for (const l of lemmas) {
    // An aliased lemma (আছ- shown as আছে) takes the romanisation of the form it is shown as.
    if (aliases.size && [...aliases.values()].includes(l.word)) l.rom = formRom.get(l.key) ?? l.rom?.replace(/[-‑]$/, '');
    if (l.rom && !formRom.has(l.key)) formRom.set(l.key, l.rom);
    if (l.formRom) for (const [k, r] of l.formRom) if (!formRom.has(k)) formRom.set(k, r);
  }

  /* 5 ─ candidates, with affix stripping (ar, bn) for tokens the tables do not list */
  const surfaceFrequency = (k: string) => tables.reduce((sum, t) => sum + ((t.counts.get(k) ?? 0) * 1e6) / t.total, 0);
  const viaAffix = new Map<string, readonly Candidate[] | null>();
  const candidatesOf = (key: string): readonly Candidate[] | undefined => {
    const direct = index.get(key);
    if (lang !== 'ar' && lang !== 'bn') return direct;
    let cached = viaAffix.get(key);
    if (cached === undefined) {
      cached = direct ?? null;
      const stems = stripAffixes(lang, key, (k) => index.has(k), surfaceFrequency);
      // A known form is only re-analysed in Arabic, and only when the stem is a common word in its
      // own right: أمي is أم + ي "my mother", although a rare verb أَمِيَ has the same letters.
      const usable = stems?.filter((stem) => !direct || (lang === 'ar' && surfaceFrequency(stem) >= 0.2 * surfaceFrequency(key)));
      if (usable?.length) {
        const merged = new Map<number, Candidate>();
        for (const c of direct ?? []) merged.set(c.lemma, c);
        for (const stem of usable) {
          for (const c of index.get(stem)!) {
            const prior = (c.head ? headPrior(lemmas[c.lemma]!.pos) : c.prior) * 0.5;
            const prev = merged.get(c.lemma);
            if (!prev) merged.set(c.lemma, { lemma: c.lemma, head: false, prior, src: 'affix' });
            else if (!prev.head && prev.src === 'affix' && prev.prior < prior) prev.prior = prior;
          }
        }
        cached = [...merged.values()];
      }
      viaAffix.set(key, cached);
    }
    return cached ?? undefined;
  };

  /* 6 ─ sentence context: how often does a spelling follow a determiner? (es, fr, pt) */
  const pairs = await loadTatoebaPairs(cfg.tatoeba);
  log(`  Tatoeba: ${pairs.length} sentence pairs`);
  const known = (k: string) => !!candidatesOf(k);
  let nounShare: ((key: string, against: 'verb' | 'adj') => number | undefined) | undefined;
  let inNounSlot: ((tokens: readonly string[], i: number) => boolean) | undefined;
  if (cfg.nounContext) {
    // A "noun context" is a preceding determiner, preposition or preposition+article contraction
    // (el, la, mi, este, de, en, del…). Articles double as object pronouns ("la ayuda" can be
    // "helps her"); the calibration below absorbs that on average.
    const contextCache = new Map<string, boolean>();
    const isDet = (key: string): boolean => {
      let v = contextCache.get(key);
      if (v === undefined) {
        const cands = index.get(key) ?? [];
        const isDetLemma = (c: Candidate) => lemmas[c.lemma]!.pos === 'det' || lemmas[c.lemma]!.rawPos === 'contraction';
        const heads = cands.filter((c) => c.head);
        const firstHead = heads.length ? heads.reduce((a, b) => (lemmas[b.lemma]!.order < lemmas[a.lemma]!.order ? b : a)) : undefined;
        // "lo", "le", "me": object pronouns first and foremost — what follows them is a verb.
        const pronounFirst = !!firstHead && lemmas[firstHead.lemma]!.pos === 'pron' && !cands.some((c) => !c.head && c.src === 'form' && isDetLemma(c));
        v = !pronounFirst && cands.some((c) => isDetLemma(c) || (c.head && lemmas[c.lemma]!.rawPos === 'prep'));
        contextCache.set(key, v);
      }
      return v;
    };
    const mayBeNoun = (key: string) => (index.get(key) ?? []).some((c) => lemmas[c.lemma]!.pos === 'noun');
    // Hindi marks nouns from behind: a noun is followed by a postposition (का, को, में, से…).
    const postpCache = new Map<string, boolean>();
    const isPostposition = (key: string): boolean => {
      let v = postpCache.get(key);
      if (v === undefined) {
        v = (index.get(key) ?? []).some((c) => lemmas[c.lemma]!.rawPos === 'postp');
        postpCache.set(key, v);
      }
      return v;
    };
    // "un pequeño problema": a word between a determiner and a noun is an adjective, not a noun.
    const slotAt = (tokens: readonly string[], i: number): boolean =>
      cfg.nounContext === 'after'
        ? i + 1 < tokens.length && isPostposition(tokens[i + 1]!)
        : i > 0 && isDet(tokens[i - 1]!) && !(i + 1 < tokens.length && mayBeNoun(tokens[i + 1]!));
    inNounSlot = slotAt;
    const occ = new Map<string, number>();
    const afterDet = new Map<string, number>();
    for (const pair of pairs) {
      const tokens = tokenize(lang, pair.text, known);
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i]!;
        occ.set(t, (occ.get(t) ?? 0) + 1);
        const nounSlot = slotAt(tokens, i);
        if (nounSlot) afterDet.set(t, (afterDet.get(t) ?? 0) + 1);
      }
    }
    // Calibrate on spellings that can only be a noun / an inflected verb form / an adjective.
    const sums = { noun: [0, 0], verb: [0, 0], adj: [0, 0] };
    for (const [key, n] of occ) {
      if (n < 20) continue;
      const cands = index.get(key) ?? [];
      if (cands.length === 0) continue;
      const all = (pos: Pos, formOnly = false) => cands.every((c) => lemmas[c.lemma]!.pos === pos && !(formOnly && c.head));
      const bucket = all('noun') ? sums.noun : all('verb', true) ? sums.verb : all('adj') ? sums.adj : undefined;
      if (!bucket) continue;
      bucket[0]! += afterDet.get(key) ?? 0;
      bucket[1]! += n;
    }
    const rate = (b: number[]) => b[0]! / Math.max(1, b[1]!);
    const pNoun = rate(sums.noun);
    const base = { verb: rate(sums.verb), adj: rate(sums.adj) };
    if (pNoun - Math.max(base.verb, base.adj) > 0.2) {
      notes.push(
        `Noun/verb and noun/adjective homographs are split by context: ${(100 * pNoun).toFixed(0)}% of unambiguous noun tokens sit in a noun slot (${cfg.nounContext === 'after' ? 'before a postposition' : 'after a determiner or preposition, not before a noun'}), against ${(100 * base.verb).toFixed(1)}% of inflected verb tokens and ${(100 * base.adj).toFixed(1)}% of adjective tokens.`,
      );
      nounShare = (key, against) => {
        const n = occ.get(key) ?? 0;
        if (n < 8) return undefined;
        const raw = ((afterDet.get(key) ?? 0) / n - base[against]) / (pNoun - base[against]);
        // Under 10% is within the noise of the estimate — and 3% of a word as frequent as French
        // "pas" would still put the noun "step" in the top hundred. Likewise above 90%.
        return raw < 0.1 ? 0 : raw > 0.9 ? 1 : raw;
      };
    }
  }

  /* 6b ─ what do the English translations say? */
  const evidence = collectTranslationEvidence({
    pairs: (function* () {
      for (const pair of pairs) yield { tokens: tokenize(lang, pair.text, known), en: pair.en };
    })(),
    candidates: candidatesOf,
    glosses: (i) => picked[i]!.glosses,
    contentWord: (i) => ['noun', 'verb', 'adj', 'name'].includes(lemmas[i]!.pos),
    functionHeadword: (i) => info[i]!.closed && !info[i]!.weak && !info[i]!.marked,
  });

  /* 7 ─ allocate each source, then blend the per-million lemma masses */
  const overrides = new Map<string, number>();
  for (const [surface, id] of Object.entries(SURFACE_OVERRIDES[lang] ?? {})) {
    const at = byId.get(id);
    if (at === undefined) notes.push(`override ${surface} → ${id}: no such lemma`);
    else overrides.set(dictKey(lang, surface), at);
  }
  // PACKS_DEBUG=casa,vino prints how those surface forms are resolved.
  const debug = (process.env.PACKS_DEBUG ?? '').split(',').map((w) => dictKey(lang, w)).filter(Boolean);
  const name = (i: number) => `${lemmas[i]!.lemma}|${lemmas[i]!.pos}`;
  const ignored = new Set((IGNORED_SURFACES[lang] ?? []).map((w) => dictKey(lang, w)));
  const perSource: Float64Array[] = [];
  const sharePm = new Map<string, Map<number, number>>();
  let coverage = '';
  for (const t of tables) {
    const counts = new Map<string, number>();
    for (const [key, count] of t.counts) {
      if (ignored.has(key)) continue;
      const parts = candidatesOf(key) || overrides.has(key) ? undefined : splitCompound(key, (k) => !!candidatesOf(k));
      if (parts) for (const part of parts) counts.set(part, (counts.get(part) ?? 0) + count);
      else counts.set(key, (counts.get(key) ?? 0) + count);
    }
    const a = allocate(counts, candidatesOf, info, {
      overrides,
      nounShare,
      contextBeatsFunctionWords: cfg.nounContext === 'after',
      plan: (key, cands) => evidence.plan(key, cands),
    });
    const scale = 1e6 / t.total;
    perSource.push(a.mass.map((m) => m * scale));
    for (const [key, parts] of a.shares) {
      let m = sharePm.get(key);
      if (!m) sharePm.set(key, (m = new Map()));
      for (const part of parts) m.set(part.lemma, (m.get(part.lemma) ?? 0) + (part.count * scale) / tables.length);
    }
    coverage += `${t.label}: ${((100 * a.coveredTokens) / t.total).toFixed(1)}% of tokens mapped to a lemma. `;
    for (const key of debug) {
      const all = candidatesOf(key) ?? [];
      const plan = evidence.plan(key, all);
      const cands = all.map(
        (c) => `${name(c.lemma)}${c.head ? ' HEAD' : ` ${c.src ?? '?'}`} p=${c.prior.toFixed(3)}${info[c.lemma]!.weak ? ' weak' : ''} [en ${evidence.describe(key, c.lemma)}]`,
      );
      if (plan) cands.push(`PLAN ${plan.map((part) => `${(100 * part.share).toFixed(0)}% → ${part.cands.map((c) => name(c.lemma)).join('+')}`).join(' ; ')}`);
      const got = (a.shares.get(key) ?? []).map((x) => `${name(x.lemma)} ${Math.round(x.count)}`);
      log(`  [debug ${t.label}] ${key} count=${counts.get(key) ?? 0} nounShare(vs verb)=${nounShare?.(key, 'verb')?.toFixed(2) ?? '-'} (vs adj)=${nounShare?.(key, 'adj')?.toFixed(2) ?? '-'}\n      candidates: ${cands.join(' · ') || '(none)'}\n      credited:   ${got.join(' · ') || '(nothing)'}`);
    }
  }
  notes.push(coverage.trim());
  const mass = blendMasses(perSource, cfg.freq.map((f) => f.weight));
  // PACKS_DEBUG=lemma:este|noun lists the surface forms that feed one lemma.
  for (const want of (process.env.PACKS_DEBUG ?? '').split(',').filter((w) => w.startsWith('lemma:'))) {
    const at = byId.get(want.slice(6));
    if (at === undefined) continue;
    const feeders = [...sharePm].filter(([, m]) => m.has(at)).map(([k, m]) => [k, m.get(at)!] as const).sort((a, b) => b[1] - a[1]);
    log(`  [debug ${want}] mass=${mass[at]!.toFixed(1)}/M from ${feeders.slice(0, 12).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' · ')}`);
  }

  /* 8 ─ rank */
  const blocked = new Set(LEXICON_BLOCKLIST[lang] ?? []);
  const liveSenses = (l: Lemma) => l.senses.filter((s) => senseDemotion(s, cfg.preferRegions) < 9);
  const isAbbreviation = (l: Lemma) =>
    /[.\d]/.test(l.word) || (l.word.length > 1 && l.word === l.word.toUpperCase() && l.word !== l.word.toLowerCase()) ||
    liveSenses(l).every((s) => s.tags.some((t) => ABBREV_TAGS.includes(t)));
  const isVulgarOnly = (l: Lemma) => liveSenses(l).every((s) => s.tags.some((t) => VULGAR_TAGS.includes(t)));
  const eligible = (i: number) => {
    const l = lemmas[i]!;
    return (
      hasGloss(i) && (l.pos !== 'name' || isCoreName(picked[i]!.glosses[0])) && l.pos !== 'phrase' && !l.multiword && isToken(l.key) &&
      (glossOverrides.has(`${l.lemma}|${l.pos}`) || (!isAbbreviation(l) && !isVulgarOnly(l))) && !isExplicitOnly(pick(l, 6, true).glosses) &&
      !(latin && l.pos === 'verb' && l.key.includes('-')) && // "a-t-il": an inverted verb form, not a verb
      !blocked.has(`${l.lemma}|${l.pos}`)
    );
  };
  const rankedAll = rankLemmas(mass, info, hasGloss);
  const overallRank = new Map<number, number>();
  for (const [r, i] of rankedAll.entries()) overallRank.set(i, r + 1);
  const lexIdx = rankLemmas(mass, info, (i) => eligible(i) && mass[i]! >= cfg.minPerMillion).slice(0, lexiconSize);
  const lexRank = new Map<number, number>();
  for (const [r, i] of lexIdx.entries()) lexRank.set(i, r + 1);
  if (lexIdx.length < lexiconSize) {
    notes.push(`Only ${lexIdx.length} lemmas reach ${cfg.minPerMillion} per million in the blended counts; the lexicon stops there rather than pad with noise.`);
  }

  /* 9 ─ forms and the main lemma of every surface */
  const primaryLemma = new Map<string, number>();
  for (const [key, m] of sharePm) {
    let best = -1;
    let bestPm = 0;
    for (const [lemma, pm] of m) {
      if (pm > bestPm) {
        bestPm = pm;
        best = lemma;
      }
    }
    if (best >= 0) primaryLemma.set(key, best);
  }
  // Every lexicon lemma lists EVERY attested surface form that occurs in the corpus — also the
  // ones another lemma took most of (sé under both saber and ser) — so the app can reach every
  // reading of a form. Order: by the count credited to this lemma, then by raw frequency.
  const formsOf = new Map<number, Array<[string, number, number]>>();
  for (const [key, cands] of index) {
    const freq = surfaceFrequency(key);
    if (freq <= 0) continue;
    for (const c of cands) {
      if (c.head || !lexRank.has(c.lemma)) continue;
      let list = formsOf.get(c.lemma);
      if (!list) formsOf.set(c.lemma, (list = []));
      list.push([key, sharePm.get(key)?.get(c.lemma) ?? 0, freq * c.prior]);
    }
  }
  const lemmaOfSurface = (key: string): number | undefined => primaryLemma.get(key) ?? candidatesOf(key)?.[0]?.lemma;

  /* 10 ─ example sentences: only through a form with one reading, or a reading the translation confirms */
  const incompleteTables = lang === 'hi' || lang === 'bn' || lang === 'ar';
  const looseGloss = new Map<number, Set<string>>();
  const glossStemsOf = (i: number) => {
    let g = looseGloss.get(i);
    if (!g) looseGloss.set(i, (g = glossStems(picked[i]!.glosses.slice(0, 3))));
    return g;
  };
  let lastEn = '';
  let lastStems = new Set<string>();
  const chosen = selectExamples(pairs, {
    lang,
    known,
    lemmaOf: lemmaOfSurface,
    rankOf: (l) => lexRank.get(l),
    reject: (text) => !!EXAMPLE_BLOCKLIST[lang]?.includes(text),
    attach: (key, en, tokens, at) => {
      const cands = candidatesOf(key) ?? [];
      if (en !== lastEn) {
        lastEn = en;
        lastStems = looseStems(en);
      }
      const supports = (i: number) => [...glossStemsOf(i)].some((stem) => lastStems.has(stem));
      if (cands.length === 1) {
        const i = cands[0]!.lemma;
        if (supports(i)) return [{ lemma: i, via: 'unambiguous' }];
        // Wiktionary's Hindi, Bengali and Arabic tables are incomplete, so "one reading" is weaker
        // evidence there: দিন is "day" but also "please give". A content word must be confirmed.
        return incompleteTables && !lemmas[i]!.closed ? [] : [{ lemma: i, via: 'unsupported' }];
      }
      // An ambiguous form illustrates a reading only if (1) the translation fits its gloss,
      // (2) the corpus credits that reading with a real share of the form, and (3) where the
      // language has a noun slot, the word stands in one exactly when the reading is a noun.
      const shares = sharePm.get(key);
      let total = 0;
      for (const v of shares?.values() ?? []) total += v;
      const mixed = inNounSlot && cands.some((c) => lemmas[c.lemma]!.pos === 'noun') && cands.some((c) => lemmas[c.lemma]!.pos !== 'noun');
      const slot = mixed ? inNounSlot!(tokens, at) : undefined;
      const out: Array<{ lemma: number; via: 'translation' }> = [];
      for (const c of cands) {
        if (!lexRank.has(c.lemma) || (shares?.get(c.lemma) ?? 0) < 0.2 * total) continue;
        if (slot !== undefined && (lemmas[c.lemma]!.pos === 'noun') !== slot) continue;
        if (supports(c.lemma)) out.push({ lemma: c.lemma, via: 'translation' });
      }
      return out;
    },
  });
  const wantsRom = lang === 'hi' || lang === 'bn';
  const wikFirst = lang === 'hi' || lang === 'bn' || lang === 'ar';

  /* 11 ─ lexicon entries */
  const entries: LexEntry[] = lexIdx.map((i, r) => {
    const l = lemmas[i]!;
    const p = picked[i]!;
    const rank = r + 1;
    const tags: string[] = [];
    if (cfg.varietyTag) tags.push(cfg.varietyTag);
    const register = REGISTER_TAGS.filter((t) => p.primaryTags.includes(t));
    // "formal, or informal in Latin America" is not a register a learner can use.
    if (!(register.includes('formal') && register.includes('informal'))) tags.push(...register);
    if (l.rawPos === 'contraction') tags.push('contraction');
    if (l.rawPos === 'postp') tags.push('postposition');
    if (latin && isCognate(l.lemma, p.glosses)) tags.push('cognate');

    const wik: LexExample[] = l.examples.map((e) => ({ text: e.text, ...(e.rom ? { rom: e.rom } : {}), en: e.en, source: 'wiktionary' as const }));
    const tat: LexExample[] = (chosen.get(i) ?? []).map((c) => {
      const rom = wantsRom ? romanizeByWords(lang, c.text, (k) => formRom.get(k)) : undefined;
      return { text: c.text, ...(rom ? { rom } : {}), en: c.en, source: 'tatoeba' as const };
    });
    const examples: LexExample[] = [];
    for (const ex of wikFirst ? [...wik, ...tat] : [...tat, ...wik]) {
      if (examples.length >= 2) break;
      if (!examples.some((e) => e.text === ex.text)) examples.push(ex);
    }

    // Credited count first, but a very frequent form that another lemma took (suis under suivre)
    // still ranks ahead of this lemma's rare forms, so it survives the size cap.
    const score = (f: [string, number, number]) => f[1] + 0.05 * f[2];
    const forms = (formsOf.get(i) ?? []).sort((a, b) => score(b) - score(a)).map(([k]) => k);
    const rawPrimary = l.senses.find((s) => cleanGlossText(s.gloss).toLowerCase().startsWith(p.glosses[0]!.toLowerCase()))?.gloss;
    const entry: LexEntry = {
      id: `lex:${lang}:${l.lemma}|${l.pos}`,
      lemma: l.lemma,
      pos: l.pos,
      rank,
      b: rankToB(rank),
      glosses: p.glosses,
      rom: l.rom,
      ipa: l.ipa,
      gender: l.gender,
      forms: forms.length ? forms : undefined,
      examples: examples.length ? examples : undefined,
      emoji: emojiFor(opts.emoji, l.pos, p.glosses[0], rawPrimary),
      tags: tags.length ? tags : undefined,
    };
    return entry;
  });

  /* 12 ─ dictionary */
  const dict = new Map<string, DictEntry[]>();
  let dictBytes = 0;
  const lemmaEntry = (i: number): DictEntry => {
    const l = lemmas[i]!;
    const wide = pick(l, 6, true);
    const tags: string[] = [];
    if (l.variety) tags.push(l.variety);
    for (const t of REGISTER_TAGS) if (wide.primaryTags.includes(t)) tags.push(t);
    return compactDictEntry({
      headword: l.lemma,
      pos: l.pos,
      glosses: wide.glosses.length ? wide.glosses : picked[i]!.glosses,
      rom: l.rom,
      ipa: l.ipa,
      gender: l.gender,
      rank: lexRank.get(i) ?? overallRank.get(i),
      tags,
    });
  };
  const formEntry = (key: string, i: number): DictEntry => {
    const l = lemmas[i]!;
    return compactDictEntry({
      headword: key,
      pos: l.pos,
      glosses: picked[i]!.glosses.slice(0, 2),
      // The lemma's own reading of the form first: unvowelled Arabic كتب is kutub under كِتَاب, katabat… elsewhere.
      rom: l.formRom?.get(key) ?? (lang === 'ar' ? undefined : formRom.get(key)),
      formOf: l.lemma,
      tags: l.variety ? [l.variety] : undefined,
    });
  };
  const put = (key: string, list: DictEntry[]): boolean => {
    if (dict.has(key) || list.length === 0) return false;
    const size = dictEntryBytes(key, list);
    if (dictBytes + size > DICT_BUDGET) return false;
    dict.set(key, list);
    dictBytes += size;
    return true;
  };
  // Every reading of a surface form, the one the corpus favours first.
  const entriesForSurface = (key: string): DictEntry[] => {
    const shares = sharePm.get(key);
    // (an aliased or respelled lemma is also filed under its old key, where it is a form)
    const heads = (byKey.get(key) ?? []).filter((i) => hasGloss(i) && lemmas[i]!.key === key);
    const all = new Map<number, { head: boolean; score: number }>();
    for (const i of heads) all.set(i, { head: true, score: shares?.get(i) ?? 0 });
    for (const c of candidatesOf(key) ?? []) if (!all.has(c.lemma)) all.set(c.lemma, { head: false, score: shares?.get(c.lemma) ?? 0 });
    return [...all]
      .sort((a, b) => b[1].score - a[1].score || Number(b[1].head) - Number(a[1].head) || mass[b[0]]! - mass[a[0]]!)
      .slice(0, 6)
      .map(([i, v]) => (v.head ? lemmaEntry(i) : formEntry(key, i)));
  };

  // (a) every lexicon headword, (b) other varieties, (c) surfaces by frequency, (d) phrases, (e) the rest
  for (const i of lexIdx) put(lemmas[i]!.key, entriesForSurface(lemmas[i]!.key));
  let extraAdded = 0;
  const extraByKey = new Map<string, DictEntry[]>();
  for (const l of extraLemmas) {
    const g = pickGlosses(l.senses.filter((s) => !s.inherit), { max: 5, preferRegions: ['Egypt'], keepPointers: true });
    if (!g.glosses.length) continue;
    const e = compactDictEntry({ headword: l.lemma, pos: l.pos, glosses: g.glosses, rom: l.rom, ipa: l.ipa, gender: l.gender, tags: l.variety ? [l.variety] : undefined });
    const list = extraByKey.get(l.key) ?? [];
    list.push(e);
    extraByKey.set(l.key, list);
  }
  for (const [key, list] of extraByKey) {
    const existing = dict.get(key);
    if (existing) {
      const size = dictEntryBytes(key, [...existing, ...list]) - dictEntryBytes(key, existing);
      if (dictBytes + size <= DICT_BUDGET) {
        existing.push(...list);
        dictBytes += size;
        extraAdded += list.length;
      }
    } else if (put(key, list)) extraAdded += list.length;
  }
  if (extraLemmas.length) notes.push(`${extraAdded} ${cfg.kaikki[1]?.variety ?? 'extra'} entries added to the dictionary.`);
  const surfaces = [...sharePm.entries()]
    .map(([key, m]) => [key, [...m.values()].reduce((a, b) => a + b, 0)] as const)
    .sort((a, b) => b[1] - a[1]);
  for (const [key] of surfaces) {
    if (dict.size >= dictHeadwords) break;
    put(key, entriesForSurface(key));
  }

  const pmOf = (key: string) => {
    let s = 0;
    for (const v of sharePm.get(key)?.values() ?? []) s += v;
    return s;
  };
  const phrases = lemmas
    .map((l, i) => ({ l, i }))
    .filter(({ l, i }) => l.multiword && hasGloss(i) && l.pos !== 'name' && l.word.split(/\s+/).length <= 4)
    .map(({ l, i }) => ({ i, score: Math.min(...l.word.split(/\s+/).map((w) => pmOf(dictKey(lang, w)))) }))
    .filter((x) => x.score > 5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2500);
  for (const { i } of phrases) put(lemmas[i]!.key, (byKey.get(lemmas[i]!.key) ?? []).filter(hasGloss).slice(0, 3).map(lemmaEntry));
  for (const i of rankedAll) {
    if (dict.size >= dictHeadwords) break;
    put(lemmas[i]!.key, entriesForSurface(lemmas[i]!.key));
  }
  for (const [i, l] of lemmas.entries()) {
    if (dict.size >= dictHeadwords) break;
    if (!hasGloss(i) || l.multiword || l.pos === 'name') continue;
    put(l.key, entriesForSurface(l.key));
  }

  /* 13 ─ ordered readings of ambiguous forms (so the app needs no dictionary read for them) */
  const idOf = (i: number) => `lex:${lang}:${lemmas[i]!.lemma}|${lemmas[i]!.pos}`;
  const ambiguous: Array<[string, number, string[]]> = [];
  for (const [key, cands] of index) {
    const inLexicon = cands.filter((c) => lexRank.has(c.lemma));
    if (inLexicon.length < 2) continue;
    const freq = surfaceFrequency(key);
    if (freq <= 0) continue;
    const shares = sharePm.get(key);
    const ordered = [...inLexicon].sort(
      (a, b) => (shares?.get(b.lemma) ?? 0) - (shares?.get(a.lemma) ?? 0) || Number(b.head) - Number(a.head) || mass[b.lemma]! - mass[a.lemma]!,
    );
    ambiguous.push([key, freq, ordered.map((c) => idOf(c.lemma))]);
  }
  ambiguous.sort((a, b) => b[1] - a[1]);
  const readings: Record<string, string[]> = {};
  let readingBytes = 2;
  let readingsLeftOut = 0;
  for (const [key, , ids] of ambiguous) {
    const size = Buffer.byteLength(JSON.stringify(key)) + Buffer.byteLength(JSON.stringify(ids)) + 2;
    if (readingBytes + size > READINGS_MAX_BYTES) {
      readingsLeftOut++;
      continue;
    }
    readingBytes += size;
    readings[key] = ids;
  }
  if (readingsLeftOut) notes.push(`readings: ${readingsLeftOut} of ${ambiguous.length} ambiguous forms (the rarest) left out to keep the lexicon within its size budget.`);

  /* 14 ─ English → target reverse index over every lemma, most frequent first */
  const english = buildEnglishIndex(
    (function* () {
      const seen = new Set<number>();
      const entry = (i: number) =>
        compactDictEntry({ headword: lemmas[i]!.lemma, pos: lemmas[i]!.pos, glosses: picked[i]!.glosses, rom: lemmas[i]!.rom, rank: lexRank.get(i) ?? overallRank.get(i) });
      for (const i of rankedAll) {
        seen.add(i);
        if (!isAbbreviation(lemmas[i]!)) yield entry(i);
      }
      for (let i = 0; i < lemmas.length; i++) if (!seen.has(i) && hasGloss(i) && !isAbbreviation(lemmas[i]!)) yield entry(i);
    })(),
  );

  /* audits reported with the build */
  const top = lexIdx.slice(0, 300);
  const audit = { unambiguous: 0, unsupported: 0, translation: 0, wiktionary: 0, none: 0 };
  for (const [r, i] of top.entries()) {
    const shown = entries[r]!.examples ?? [];
    if (shown.length === 0) audit.none++;
    for (const ex of shown) {
      if (ex.source === 'wiktionary') audit.wiktionary++;
      else audit[(chosen.get(i) ?? []).find((c) => c.text === ex.text)?.via ?? 'unambiguous']++;
    }
  }
  notes.push(
    `examples, top 300: ${audit.unambiguous} through a form with one reading (${audit.unsupported} more where the translation does not show the gloss), ${audit.translation} confirmed by the translation, ${audit.wiktionary} from the Wiktionary entry itself; ${audit.none} entries have none.`,
  );
  for (const id of glossOverrides.keys()) if (!byId.has(id)) notes.push(`gloss override ${id}: no such lemma`);
  for (const id of glossOverrides.keys()) if (byId.has(id) && !lexRank.has(byId.get(id)!)) notes.push(`gloss override ${id}: lemma is not in the lexicon`);

  return { entries, dict, readings, english, notes };
}

/** Which contract part of speech a lemma has, for tests. */
export type { Pos };
