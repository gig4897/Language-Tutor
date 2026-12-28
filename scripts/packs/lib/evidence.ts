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
const STOP = new Set(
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
  plan<T extends { lemma: number }>(key: string, cands: readonly T[]): Array<EvidencePart<T>> | undefined;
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
}

const MIN_OCCURRENCES = 5;
const MAX_EVIDENCE_SHARE = 0.95;
const REFUTE_OCCURRENCES = 40;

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
      for (const c of cands) {
        let hit = false;
        for (const stem of stemsOf(c.lemma).all) {
          if (en.has(stem)) {
            hit = true;
            break;
          }
        }
        if (!hit) continue;
        let m = hits.get(key);
        if (!m) hits.set(key, (m = new Map()));
        m.set(c.lemma, (m.get(c.lemma) ?? 0) + 1);
      }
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
      const supported = all.filter((x) => stemsOf(x.c.lemma).all.size > 0 && x.h >= 3 && x.rate >= 0.2 && x.lift >= 2.5);
      if (supported.length === 0) {
        // Nothing is confirmed (the likely lemma has a function-word gloss), but a lemma whose
        // gloss never turns up in forty or more translations is still ruled out: Arabic تفعل
        // "you do" is never translated "activate".
        const refuted = all.filter((x) => x.testable && x.n >= REFUTE_OCCURRENCES && x.rate <= 0.03);
        if (refuted.length === 0 || refuted.length === all.length) return undefined;
        return [{ cands: all.filter((x) => !refuted.includes(x)).map((x) => x.c), share: 1 }];
      }
      const rest = all.filter((x) => !supported.includes(x) && !(x.testable && x.rate <= 0.04));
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
      const confirmed = rest.length === 0 ? 1 : Math.min(MAX_EVIDENCE_SHARE, sum);
      const parts: Array<EvidencePart<(typeof cands)[number]>> = groups.map((g) => ({
        cands: g.members.map((m) => m.c),
        share: (confirmed * g.rate) / sum,
      }));
      if (rest.length) parts.push({ cands: rest.map((x) => x.c), share: 1 - confirmed });
      return parts;
    },
    describe(key, lemma) {
      const s = stats(key, lemma);
      return `${s.h}/${s.n} lift ${s.lift.toFixed(1)}${s.testable ? '' : ' untestable'}`;
    },
  };
}
