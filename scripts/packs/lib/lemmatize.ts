/**
 * Mapping surface-form frequencies onto lemmas, and ranking the lemmas.
 *
 * THE RULE FOR AMBIGUOUS FORMS (documented here because the lexicon's order depends on it):
 *
 *  1. A surface form with one candidate lemma gives that lemma all of its count.
 *  2. A surface form that is itself a headword ("casa", "para", "como"):
 *       – if several headwords share the spelling, the PRIMARY one is decided by Wiktionary's
 *         page order among function-word entries and open-class entries that visibly inflect in
 *         the corpus (que: conjunction before pronoun; French pas: the adverb, because the noun
 *         "step" has no form of its own); with no function word involved it is the entry with
 *         the most evidence from its other forms (comer: verb, not noun); entries whose every
 *         sense is rare, dated or literary never win;
 *       – the primary headword takes the whole count, UNLESS another lemma that merely inflects
 *         to this spelling is strong enough to explain at least 30% of it ("son" → ser, not the
 *         noun son; "una" → un; 10% is enough against an interjection: "rayos" → rayo). Then the strong lemmas share the count in proportion to
 *         (their mass elsewhere × how common that paradigm cell is), and an open-class headword
 *         keeps a small remainder if it has independent evidence (vino keeps some: "vinos").
 *     Where sentence context is available (Spanish, French, Portuguese: Tatoeba), a spelling
 *     shared by a noun and an inflected verb form, an adjective or an interjection is first
 *     split by how often it sits in a noun slot (after a determiner or preposition and not before a
 *     noun), calibrated on unambiguous nouns, verb forms and adjectives ("mi ayuda" vs
 *     "me ayuda"; "el chico" vs "un perro chico"); each part then follows the rules.
 *  3. A surface form that is only an inflected form of several lemmas ("fue" → ser, ir) is split
 *     in proportion to (lemma mass × paradigm-cell prior); a lemma with under 15% of the best
 *     candidate's weight gets nothing.
 *
 * The rules run twice: first from a rough guess of each lemma's size, then again with the sizes
 * the first round produced.
 *
 * Before any of this, translations are consulted where there are enough of them (see
 * evidence.ts): a lemma whose English gloss shows up in the translations of sentences containing
 * the form gets that share of the count, one whose gloss never does gets nothing.
 *
 * Secondary parts of speech of a headword therefore receive mass only through forms that are
 * theirs alone (poder the noun gets "poderes"), which keeps rare homographs out of the top ranks.
 */
import type { Pos } from '../../../src/contracts/content';

export interface Candidate {
  lemma: number;
  /** The surface form is this lemma's own headword. */
  head: boolean;
  /** Paradigm-cell prior (see cellPrior / headPrior). */
  prior: number;
  /**
   * Where a non-head candidate comes from: the form's own Wiktionary page says "inflection of X"
   * ('form') or "alternative spelling of X" ('alt'), it is only listed in X's table ('table'), or
   * it was reached by stripping clitics from the token ('affix').
   */
  src?: 'form' | 'alt' | 'table' | 'affix';
}

export interface LemmaInfo {
  pos: Pos;
  /** Uninflected function-word class. */
  closed: boolean;
  /** Every sense is rare / dated / literary. */
  weak: boolean;
  /** No unmarked sense: the best one is colloquial, figurative or subject-specific. */
  marked?: boolean;
  /** A person noun defined as "female equivalent of X" (chica, vecina): never folded into the adjective. */
  protect?: boolean;
  /** Position in the extract; only comparable between entries of the same page. */
  order: number;
  /** The Wiktionary page (headword as written) the entry comes from. */
  page?: string;
}

export interface Allocation {
  /** Summed count per lemma. */
  mass: Float64Array;
  /** Surface key → the lemmas it was credited to, largest share first. */
  shares: Map<string, Array<{ lemma: number; count: number }>>;
  /** Tokens that mapped to some lemma / all tokens offered. */
  coveredTokens: number;
  totalTokens: number;
}

export interface AllocateOptions {
  /** Surface key → lemma index that takes the whole count (reviewed exceptions). */
  overrides?: ReadonlyMap<string, number>;
  /**
   * Surface key → estimated share of its tokens that are nouns (from sentence context), used to
   * split a spelling shared by a noun and a verb ("ayuda", "vino"). Undefined = no evidence.
   */
  nounShare?: (key: string, against: 'verb' | 'adj') => number | undefined;
  /**
   * The context evidence also holds against adverbs and other function words. True for Hindi
   * (a postposition follows nouns, hardly ever an adverb); false where determiners precede
   * adverbs too ("le plus grand").
   */
  contextBeatsFunctionWords?: boolean;
  /**
   * Evidence from translations (see evidence.ts): split a surface form's candidates into groups
   * with fixed shares before the rules run. Undefined = no evidence for this form.
   */
  plan?: (key: string, cands: readonly Candidate[]) => Array<{ cands: readonly Candidate[]; share: number }> | undefined;
}

const STRONG = 0.3;
/** Interjection headwords ("rayos", "vamos") give way to a noun or verb more easily. */
const STRONG_INTJ = 0.1;
/** …and so does a headword with no evidence of its own, or a function word that is only colloquial. */
const STRONG_UNSUPPORTED = 0.05;
/** A candidate needs at least this fraction of the best candidate's weight to share a form. */
const MIN_SHARE = 0.15;
/** An open-class headword is "supported" when its other forms carry at least this share of the count. */
const SUPPORT = 0.04;
const SUPPORT_ADJ = 0.05;

const firstByOrder = (list: readonly Candidate[], info: readonly LemmaInfo[]): Candidate =>
  list.reduce((a, b) => (info[b.lemma]!.order < info[a.lemma]!.order ? b : a));

/** First rough guess, used only to estimate how big each lemma is: non-weak function word first, else page order. */
function roughPrimary(heads: readonly Candidate[], info: readonly LemmaInfo[]): Candidate {
  const strong = heads.filter((h) => !info[h.lemma]!.weak);
  const pool = strong.length ? strong : heads;
  const closed = pool.filter((h) => info[h.lemma]!.closed);
  return firstByOrder(closed.length ? closed : pool, info);
}

function pickPrimary(heads: readonly Candidate[], info: readonly LemmaInfo[], other: (c: Candidate) => number, count: number): Candidate {
  const strong = heads.filter((h) => !info[h.lemma]!.weak);
  const pool = strong.length ? strong : heads;
  // Function-word entries, plus open-class entries that visibly inflect in the corpus
  // (কথা the noun has কথার, কথায়…; French "pas" the noun has nothing of its own): page order decides.
  // An adverb that shares its spelling with an adjective is usually that adjective used
  // adverbially (seguro, claro), so an adjective that inflects at all counts as supported; an
  // invariable one (French bien) does not, and the adverb keeps the spelling.
  const hasAdverb = pool.some((h) => info[h.lemma]!.pos === 'adv');
  const contenders = pool.filter((h) => {
    const i = info[h.lemma]!;
    return i.closed || other(h) >= (hasAdverb && i.pos === 'adj' ? SUPPORT_ADJ : SUPPORT) * count;
  });
  const closed = contenders.filter((h) => info[h.lemma]!.closed);
  if (closed.length) {
    const best = firstByOrder(closed, info);
    // Page order only means something within one page: Arabic أن, إن and آن are three pages that
    // unvowelled text writes alike, and the verb آنَ must not outrank the particles by accident.
    const rivals = contenders.filter(
      (h) => !info[h.lemma]!.closed && info[h.lemma]!.page === info[best.lemma]!.page && info[h.lemma]!.order < info[best.lemma]!.order,
    );
    return rivals.length ? firstByOrder(rivals, info) : best;
  }
  return pool.reduce((a, b) => {
    const oa = other(a);
    const ob = other(b);
    if (ob > oa * 1.5 + 1) return b;
    if (oa > ob * 1.5 + 1) return a;
    return info[b.lemma]!.order < info[a.lemma]!.order ? b : a;
  });
}

/**
 * @param counts      surface key → count
 * @param candidates  surface key → candidate lemmas (already de-duplicated per lemma)
 */
export function allocate(
  counts: ReadonlyMap<string, number>,
  candidates: (key: string) => readonly Candidate[] | undefined,
  info: readonly LemmaInfo[],
  opts: AllocateOptions = {},
): Allocation {
  const n = info.length;
  let totalTokens = 0;
  let coveredTokens = 0;
  interface Item {
    key: string;
    count: number;
    cands: readonly Candidate[];
    /** What each lemma was credited from this item in the previous round. */
    got?: Map<number, number>;
  }
  const work: Item[] = [];
  for (const [key, count] of counts) {
    totalTokens += count;
    const forced = opts.overrides?.get(key);
    const cands = forced !== undefined ? [{ lemma: forced, head: true, prior: 1 }] : candidates(key);
    if (!cands || cands.length === 0) continue;
    coveredTokens += count;
    const parts = (forced === undefined && cands.length > 1 && opts.plan?.(key, cands)) || [{ cands, share: 1 }];
    for (const part of parts) {
      if (part.share > 0 && part.cands.length > 0) work.push({ key, count: count * part.share, cands: part.cands });
    }
  }

  /**
   * One round of steps 1–3. `size` is the current estimate of every lemma's mass and
   * `share(item, c)` what that estimate credited to `c` from `item`, so that
   * size − share = the lemma's evidence from all its OTHER forms.
   */
  const round = (size: Float64Array, share: (item: Item, c: Candidate) => number) => {
    const mass = new Float64Array(n);
    const acc = new Map<string, Map<number, number>>();
    const perItem = new Map<Item, Map<number, number>>();
    const give = (item: Item, lemma: number, count: number) => {
      if (count <= 0) return;
      mass[lemma]! += count;
      let m = acc.get(item.key);
      if (!m) acc.set(item.key, (m = new Map()));
      m.set(lemma, (m.get(lemma) ?? 0) + count);
      let g = perItem.get(item);
      if (!g) perItem.set(item, (g = new Map()));
      g.set(lemma, (g.get(lemma) ?? 0) + count);
    };

    const later: Array<{ item: Item; count: number; cands: readonly Candidate[] }> = [];
    /** Steps 1–2 for one surface (or for the noun / non-noun part of one). */
    const decide = (item: Item, count: number, cands: readonly Candidate[]) => {
      if (count <= 0) return;
      if (cands.length === 1) return give(item, cands[0]!.lemma, count);
      const heads = cands.filter((c) => c.head);
      if (heads.length === 0) {
        later.push({ item, count, cands });
        return;
      }
      const other = (c: Candidate) => Math.max(0, size[c.lemma]! - share(item, c));
      const primary = pickPrimary(heads, info, other, item.count);
      const forms = cands.filter((c) => !c.head);
      if (forms.length === 0) return give(item, primary.lemma, count);
      const pInfo = info[primary.lemma]!;
      if (pInfo.weak) {
        later.push({ item, count, cands: forms });
        return;
      }
      const explain = (c: Candidate) => other(c) * c.prior;
      // How much of the spelling another lemma must be able to explain before the headword yields:
      // 30% normally; 10% against an interjection; 5% when the headword has nothing else going for
      // it — an invariable open-class word with no other form in the corpus (French est "east"
      // against être), or a function word that is only colloquial (French a "she" against avoir).
      const unsupported = pInfo.closed ? !!pInfo.marked : other(primary) < 0.01 * item.count;
      const threshold = (unsupported ? STRONG_UNSUPPORTED : pInfo.pos === 'intj' ? STRONG_INTJ : STRONG) * item.count;
      // An unsupported headword also yields to any lemma that is simply big: Portuguese é ("yes!")
      // against ser, whose other forms outnumber it — a copula's "is" dwarfs every cell prior.
      // …or to a verb whose other forms outnumber it, when the headword is not a verb itself:
      // Arabic أعلم is the elative "more knowing" on paper and "I know" in every film
      // (only through a main finite form — not an imperative such as Bengali পা "get!" against পা "foot").
      const big = (c: Candidate) =>
        other(c) >= STRONG * item.count &&
        (unsupported || (!pInfo.closed && pInfo.pos !== 'verb' && info[c.lemma]!.pos === 'verb' && c.prior >= 0.1));
      // A function word only yields to a lemma that its own page names as its base form
      // ("una: feminine of un", Bengali হয় "either" to হওয়া "to be"), never to a table listing.
      let strong = forms.filter(
        (c) =>
          (explain(c) >= threshold || big(c)) &&
          other(c) > other(primary) &&
          (!pInfo.closed || c.src === 'form') &&
          !(pInfo.protect && info[c.lemma]!.pos === 'adj'),
      );
      if (strong.length === 0) return give(item, primary.lemma, count);
      const best = Math.max(...strong.map(explain));
      strong = strong.filter((c) => explain(c) >= MIN_SHARE * best);
      const keep = pInfo.closed ? 0 : Math.min(0.1 * count, (3 * other(primary) * count) / item.count);
      const total = strong.reduce((sum, c) => sum + explain(c), 0);
      give(item, primary.lemma, keep);
      for (const c of strong) give(item, c.lemma, ((count - keep) * explain(c)) / total);
    };

    for (const item of work) {
      const { cands, count } = item;
      if (cands.length > 1 && opts.nounShare) {
        const nouns = cands.filter((c) => info[c.lemma]!.pos === 'noun');
        const rest = cands.filter((c) => info[c.lemma]!.pos !== 'noun');
        // Context separates a noun from an inflected verb form ("la ayuda" / "me ayuda"), an
        // adjective ("el chico" / "un perro chico") or an interjection ("merci"). It says nothing
        // against infinitives and pronouns (they follow prepositions too) or against adverbs and
        // other function words ("le plus grand", "un peu"): those are left to the rules.
        const untestable = rest.some(
          (c) => c.head && (info[c.lemma]!.pos === 'verb' || (info[c.lemma]!.closed && !(opts.contextBeatsFunctionWords && info[c.lemma]!.pos !== 'pron'))),
        );
        if (nouns.length && rest.length && !untestable) {
          const nounPart = opts.nounShare(item.key, rest.every((c) => info[c.lemma]!.pos === 'adj') ? 'adj' : 'verb');
          if (nounPart !== undefined) {
            // The non-noun side cannot take more than its lemmas can plausibly explain: 10% of
            // Portuguese "coisa" must not create a frequent verb "coisar".
            const other = (c: Candidate) => Math.max(0, size[c.lemma]! - share(item, c));
            const cap = rest.some((c) => c.head) ? Infinity : 3 * rest.reduce((sum, c) => sum + other(c) * c.prior, 0);
            const restCount = Math.min(count * (1 - nounPart), cap);
            decide(item, count - restCount, nouns);
            decide(item, restCount, rest);
            continue;
          }
        }
      }
      decide(item, count, cands);
    }

    // Step 3: forms shared by several lemmas, split by the mass each lemma has earned so far.
    const t1 = Float64Array.from(mass);
    for (const { item, count, cands } of later) {
      if (cands.length === 1) {
        give(item, cands[0]!.lemma, count);
        continue;
      }
      // In the second round the estimate is the first round's result, which is better informed
      // than what steps 1–2 alone have credited so far.
      const basis = (c: Candidate) => Math.max(t1[c.lemma]!, size[c.lemma]! - share(item, c));
      const weights = cands.map((c) => (basis(c) + 1) * c.prior * (info[c.lemma]!.weak ? 0.1 : 1));
      const top = Math.max(...weights);
      const kept = weights.map((w) => w >= MIN_SHARE * top);
      const total = weights.reduce((sum, w, i) => sum + (kept[i] ? w : 0), 0);
      for (const [i, c] of cands.entries()) if (kept[i]) give(item, c.lemma, (count * weights[i]!) / total);
    }
    return { mass, acc, perItem };
  };

  // Round 1 starts from a rough guess (a headword keeps its spelling; shared forms are split
  // equally). Round 2 repeats the rules with round 1's lemma sizes, so twin lemmas that share
  // nearly every form (Arabic فَعَلَ "to do" and the rare فَعَّلَ "to activate") no longer look equal.
  const rough = new Float64Array(n);
  const roughShare = (item: Item, c: Candidate): number => {
    const heads = item.cands.filter((x) => x.head);
    if (heads.length) return roughPrimary(heads, info).lemma === c.lemma ? item.count : 0;
    return item.count / item.cands.length;
  };
  for (const item of work) for (const c of item.cands) rough[c.lemma]! += roughShare(item, c);
  const first = round(rough, roughShare);
  const second = round(first.mass, (item, c) => first.perItem.get(item)?.get(c.lemma) ?? 0);

  const shares: Allocation['shares'] = new Map();
  for (const [key, m] of second.acc) {
    shares.set(
      key,
      [...m].map(([lemma, count]) => ({ lemma, count })).sort((x, y) => y.count - x.count),
    );
  }
  return { mass: second.mass, shares, coveredTokens, totalTokens };
}

/**
 * Blend several per-source lemma masses (each already per million tokens) log-linearly, so a
 * lemma must be reasonably frequent in every source to rank high. `floor` (per million) keeps a
 * lemma that one small source happens to miss from collapsing to zero.
 */
export function blendMasses(perSource: readonly Float64Array[], weights: readonly number[], floor = 0.3): Float64Array {
  const first = perSource[0]!;
  if (perSource.length === 1) return Float64Array.from(first);
  const wSum = weights.reduce((a, b) => a + b, 0);
  const out = new Float64Array(first.length);
  for (let i = 0; i < out.length; i++) {
    let log = 0;
    for (let s = 0; s < perSource.length; s++) log += (weights[s]! / wSum) * Math.log(perSource[s]![i]! + floor);
    out[i] = Math.max(0, Math.exp(log) - floor);
  }
  return out;
}

/** Indices of lemmas ordered by mass (ties: Wiktionary order), keeping only those that pass `keep`. */
export function rankLemmas(mass: Float64Array, info: readonly LemmaInfo[], keep: (i: number) => boolean): number[] {
  const idx: number[] = [];
  for (let i = 0; i < mass.length; i++) if (mass[i]! > 0 && keep(i)) idx.push(i);
  idx.sort((a, b) => mass[b]! - mass[a]! || info[a]!.order - info[b]!.order);
  return idx;
}
