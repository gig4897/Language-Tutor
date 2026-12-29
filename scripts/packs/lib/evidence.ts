/**
 * Translation evidence: which candidate lemma do the English translations support?
 *
 * Unvowelled Arabic أعلم is both "I know" (a form of عَلِمَ) and the headword أَعْلَمَ "to inform".
 * Dictionary data alone cannot tell which one the subtitles mean — but in sentence pairs that
 * contain أعلم the English side says "know" far more often than chance and "inform" never.
 * A candidate whose gloss clearly shows up in the translations gets that share of the form's
 * count; one whose gloss (almost) never does, while another's does, gets nothing.
 *
 * Evidence is only used when it is strong (lift over the word's base rate), and never against a
 * lemma whose main gloss is a function word — those cannot be tested this way.
 */
export const STOP = new Set(
  (
    'a an the of in on at for with by from or and be is are was were been being am it one someone somebody something sb sth that this ' +
    'these those as not no do does did have has had will would shall i you he she we they me him her us ' +
    'them my your his its our their who whom what which when where how why if so very more most up out off down over into about than then ' +
    'there here also too just only all any some etc used use especially usually often e g s t d ll re ve m to oneself'
  ).split(' '),
);

const IRREGULAR: Record<string, string> = {
  went: 'go', gone: 'go', came: 'come', saw: 'see', seen: 'see', knew: 'know', known: 'know', said: 'say', took: 'take', taken: 'take',
  gave: 'give', given: 'give', told: 'tell', found: 'find', thought: 'think', left: 'leave', made: 'make', ate: 'eat', eaten: 'eat',
  drank: 'drink', wrote: 'write', written: 'write', spoke: 'speak', spoken: 'speak', heard: 'hear', felt: 'feel', kept: 'keep',
  brought: 'bring', bought: 'buy', sold: 'sell', met: 'meet', ran: 'run', sat: 'sit', stood: 'stand', understood: 'understand',
  lost: 'lose', paid: 'pay', slept: 'sleep', died: 'die', dying: 'die', men: 'man', women: 'woman', children: 'child', feet: 'foot',
  teeth: 'tooth', wives: 'wife', lives: 'life', got: 'get', gotten: 'get', began: 'begin', begun: 'begin', fell: 'fall', fallen: 'fall',
  held: 'hold', sent: 'send', spent: 'spend', built: 'build', won: 'win', forgot: 'forget', forgotten: 'forget',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad',
};

/** A deliberately crude English stemmer: enough to match "knows" / "knew" to the gloss "to know". */
export function stemEnglish(word: string): string {
  let w = word.toLowerCase().replace(/'s$/, '');
  const irregular = IRREGULAR[w];
  if (irregular) w = irregular;
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ied')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(?:[sxz]|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  // "stopped" → "stopp" → "stop"; "loved" → "lov" and "love" → "lov": compare without a final e.
  if (w.length > 4 && /([b-df-hj-np-tv-z])\1$/.test(w)) w = w.slice(0, -1);
  return w.length > 3 ? w.replace(/e$/, '') : w;
}

/** Content-word stems of an English text (stop words removed). */
export function englishStems(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.toLowerCase().replace(/’/g, "'").matchAll(/[a-z]+(?:'[a-z]+)?/g)) {
    if (m[0].endsWith("n't")) continue; // don't, isn't, can't: function words
    const raw = m[0].replace(/'.*$/, '');
    if (raw.length < 2 || STOP.has(raw)) continue;
    const stem = stemEnglish(raw);
    if (stem.length >= 2 && !STOP.has(stem)) out.add(stem);
  }
  return out;
}

const AUXILIARY: Record<string, string> = {
  am: 'be', is: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be', has: 'have', had: 'have', having: 'have',
  does: 'do', did: 'do', done: 'do', doing: 'do',
};
const LOOSE_SKIP = new Set('to a an the of or and sb sth someone something somebody one oneself etc e g'.split(' '));

/**
 * Stems of an English text INCLUDING function words ("be", "have", "that", "him"), with the
 * forms of be / have / do folded together and contractions opened ("I'm" → I, be). Used to
 * decide whether a translation supports one reading of an ambiguous form ("Suis-le !" =
 * "Follow him." supports suivre, not être).
 */
export function looseStems(text: string): Set<string> {
  const out = new Set<string>();
  const add = (w: string) => {
    if (!w || LOOSE_SKIP.has(w)) return;
    out.add(AUXILIARY[w] ?? stemEnglish(w));
  };
  for (const m of text.toLowerCase().replace(/’/g, "'").matchAll(/[a-z]+(?:'[a-z]+)?/g)) {
    const [head, tail] = m[0].split("'");
    if (m[0].endsWith("n't")) {
      add(head!.slice(0, -1) === 'ca' ? 'can' : head!.slice(0, -1) === 'wo' ? 'will' : head!.slice(0, -1));
      out.add('not');
      continue;
    }
    add(head!);
    if (tail === 'm' || tail === 're') out.add('be');
    else if (tail === 've') out.add('have');
    else if (tail === 'll') out.add('will');
    else if (tail === 's' && /^(?:it|he|she|that|there|here|what|who|where|how|let)$/.test(head!)) out.add('be');
  }
  return out;
}

/**
 * The words by which a gloss can be recognised in a translation. "be", "have" and "do" only
 * count when they ARE the gloss ("to be"): in "to be dying" or "to have lunch" they would match
 * every sentence with an auxiliary.
 */
export function glossStems(glosses: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const gloss of glosses) {
    for (const piece of gloss.split(/\s*[,;]\s*/)) {
      const stems = looseStems(piece);
      if (stems.size > 1) for (const aux of ['be', 'have', 'do']) stems.delete(aux);
      for (const stem of stems) out.add(stem);
    }
  }
  return out;
}

export interface EvidencePart<T> {
  cands: readonly T[];
  /** Fraction of the surface form's count this group of candidates receives. */
  share: number;
}

export interface TranslationEvidence {
  /**
   * Split a surface form's candidates by what the translations say, or undefined when there is
   * no clear evidence. Candidates the translations support get a share equal to how often they
   * are confirmed (Spanish sé: "know" in nine sentences out of ten → saber gets 90%, ser the
   * rest); candidates the translations contradict are left out; candidates whose glosses are
   * function words cannot be tested and share the remainder.
   */
  plan<T extends { lemma: number; head?: boolean }>(key: string, cands: readonly T[]): Array<EvidencePart<T>> | undefined;
  /** For the debug trace: "hits/occurrences lift". */
  describe(key: string, lemma: number): string;
}

export interface EvidenceInput {
  /** Tokenised sentence pairs: surface keys of the sentence and the English translation. */
  pairs: Iterable<{ tokens: readonly string[]; en: string }>;
  candidates: (key: string) => readonly { lemma: number }[] | undefined;
  /** The lemma's English glosses, most common first. */
  glosses: (lemma: number) => readonly string[];
  /**
   * Whether the lemma is a content word (noun, verb, adjective). Function words are never ruled
   * out: translators do not render "indeed" or "towards" word for word.
   */
  contentWord: (lemma: number) => boolean;
  /**
   * Whether the lemma is a function word that keeps its own spelling (not a rare one). When a
   * form is such a headword, support for its OTHER readings only counts if the function word is
   * confirmed too (Spanish tarde is "late" and "afternoon" in the translations, so both get their
   * share) or if most translations show it (French or: "gold"). Otherwise the rules decide: "bad"
   * in some translations cannot tell Spanish mal the adverb from mal the noun.
   */
  functionHeadword?: (lemma: number) => boolean;
}

const MIN_OCCURRENCES = 5;
const MAX_EVIDENCE_SHARE = 0.95;
const REFUTE_OCCURRENCES = 40;
/** Above this confirmation rate, a translation WITHOUT the gloss counts as evidence for another reading. */
const RELIABLE_RATE = 0.5;

export function collectTranslationEvidence(input: EvidenceInput): TranslationEvidence {
  const glossStems = new Map<number, { all: Set<string>; testable: boolean }>();
  const stemsOf = (lemma: number) => {
    let s = glossStems.get(lemma);
    if (!s) {
      const glosses = input.glosses(lemma);
      // A lemma whose main gloss is a function word ("to be", "that") cannot be tested: its minor
      // glosses failing to show up says nothing.
      s = { all: englishStems(glosses.slice(0, 3).join('; ')), testable: input.contentWord(lemma) && englishStems(glosses[0] ?? '').size > 0 };
      glossStems.set(lemma, s);
    }
    return s;
  };

  const occ = new Map<string, number>();
  const hits = new Map<string, Map<number, number>>();
  const df = new Map<string, number>();
  let total = 0;
  for (const pair of input.pairs) {
    const en = englishStems(pair.en);
    total++;
    for (const stem of en) df.set(stem, (df.get(stem) ?? 0) + 1);
    const seen = new Set<string>();
    for (const key of pair.tokens) {
      if (seen.has(key)) continue;
      seen.add(key);
      const cands = input.candidates(key);
      if (!cands || cands.length < 2) continue;
      occ.set(key, (occ.get(key) ?? 0) + 1);
      // Which candidates does this translation fit, and through which word?
      const matched: Array<{ lemma: number; stems: string[] }> = [];
      for (const c of cands) {
        const stems = [...stemsOf(c.lemma).all].filter((stem) => en.has(stem));
        if (stems.length) matched.push({ lemma: c.lemma, stems });
      }
      if (matched.length === 0) continue;
      // "Go away!" fits aller through "go" and a rare verb glossed "to get away" through "away":
      // a sentence that fits two candidates through DIFFERENT words confirms neither. Candidates
      // that fit through the same word ("help" the noun and "to help") are confirmed together.
      const common = matched[0]!.stems.filter((stem) => matched.every((x) => x.stems.includes(stem)));
      if (matched.length > 1 && common.length === 0) continue;
      let m = hits.get(key);
      if (!m) hits.set(key, (m = new Map()));
      for (const x of matched) m.set(x.lemma, (m.get(x.lemma) ?? 0) + 1);
    }
  }

  /** Chance that a random translation contains one of the lemma's gloss words. */
  const baseRate = (lemma: number): number => {
    let sum = 0;
    for (const stem of stemsOf(lemma).all) sum += df.get(stem) ?? 0;
    return Math.min(1, sum / Math.max(1, total));
  };
  const stats = (key: string, lemma: number) => {
    const n = occ.get(key) ?? 0;
    const h = hits.get(key)?.get(lemma) ?? 0;
    const rate = n ? h / n : 0;
    return { n, h, rate, lift: rate / Math.max(baseRate(lemma), 0.002), testable: stemsOf(lemma).testable };
  };

  return {
    plan(key, cands) {
      if (cands.length < 2 || (occ.get(key) ?? 0) < MIN_OCCURRENCES) return undefined;
      const all = cands.map((c) => ({ c, ...stats(key, c.lemma) }));
      let supported = all.filter((x) => stemsOf(x.c.lemma).all.size > 0 && x.h >= 3 && x.rate >= 0.2 && x.lift >= 2.5);
      const functionWords = all.filter((x) => x.c.head && input.functionHeadword?.(x.c.lemma));
      if (functionWords.length > 0 && !functionWords.some((x) => supported.includes(x))) supported = supported.filter((x) => x.rate >= RELIABLE_RATE);
      if (supported.length === 0) {
        // Nothing is confirmed (the likely lemma has a function-word gloss), but a lemma whose
        // gloss never turns up in forty or more translations is still ruled out: Arabic تفعل
        // "you do" is never translated "activate".
        const refuted = all.filter((x) => x.testable && x.n >= REFUTE_OCCURRENCES && x.rate <= 0.03);
        if (refuted.length === 0 || refuted.length === all.length) return undefined;
        return [{ cands: all.filter((x) => !refuted.includes(x)).map((x) => x.c), share: 1 }];
      }
      const open = all.filter((x) => supported.includes(x) || !(x.testable && x.rate <= 0.04));
      // Candidates that share a gloss word ("help" the noun, "to help" the verb) are confirmed by
      // the same sentences: they form one group, which the ordinary rules then divide.
      const groups: Array<{ members: typeof supported; rate: number }> = [];
      for (const x of supported) {
        const stems = stemsOf(x.c.lemma).all;
        const home = groups.find((g) => g.members.some((m) => [...stemsOf(m.c.lemma).all].some((st) => stems.has(st))));
        if (home) {
          home.members.push(x);
          home.rate = Math.max(home.rate, x.rate);
        } else groups.push({ members: [x], rate: x.rate });
      }
      const sum = groups.reduce((a, g) => a + g.rate, 0);
      const confirmed = open.length === supported.length ? 1 : Math.min(MAX_EVIDENCE_SHARE, sum);
      const parts: Array<EvidencePart<(typeof cands)[number]>> = groups.map((g) => ({
        cands: g.members.map((m) => m.c),
        share: (confirmed * g.rate) / sum,
      }));
      // What the translations do not account for is left to the rules. When the confirmed gloss
      // turns up in most translations, a sentence without it shows another reading, so the rest
      // goes to the others (sé: 90% "know", the rest is ser). When it turns up in only some, the
      // rest is mostly free translation of the same word, which therefore competes for it too.
      if (confirmed < 1) {
        const others = open.filter((x) => !supported.includes(x));
        // (A function word is translated freely however often it is confirmed: French mais is not an
        // interjection whenever "but" is missing.)
        const reliable = confirmed >= RELIABLE_RATE && !functionWords.some((x) => supported.includes(x));
        parts.push({ cands: (reliable ? others : open).map((x) => x.c), share: 1 - confirmed });
      }
      return parts;
    },
    describe(key, lemma) {
      const s = stats(key, lemma);
      return `${s.h}/${s.n} lift ${s.lift.toFixed(1)}${s.testable ? '' : ' untestable'}`;
    },
  };
}
