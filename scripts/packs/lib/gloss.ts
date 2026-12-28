/**
 * Turning Wiktionary / CC-CEDICT definitions into short, clean English glosses.
 *
 * A lexicon entry shows at most four glosses, each a few words long, everyday sense first.
 * Wiktionary definitions carry labels, usage notes and grammar descriptions; the functions here
 * strip the clutter, split multi-part definitions and push rare or regional senses to the back.
 */

/** Sense labels that mean "a learner should not meet this first" — such senses are dropped. */
export const DROP_TAGS = new Set([
  'obsolete', 'archaic', 'misspelling', 'no-gloss', 'error-misspelling', 'nonce-word', 'Old-Spanish',
  'Classical', 'Vedic', 'pre-Classical', 'Middle-French', 'Old-French', 'pre-reform', 'superseded',
]);

/** Labels that keep a sense but move it behind unmarked ones (2 = far back). */
const DEMOTE_2 = new Set([
  'rare', 'dated', 'literary', 'poetic', 'historical', 'dialectal', 'regional', 'slang', 'vulgar', 'offensive',
  'derogatory', 'slur', 'uncommon', 'nonstandard', 'proscribed', 'Internet', 'humorous', 'euphemistic',
  'childish', 'neologism', 'jargon', 'technical', 'heraldry', 'in-compounds', 'letter', 'name', 'ethnic',
  'pejorative', 'sarcastic', 'formal-literary', 'Biblical', 'ecclesiastical', 'figuratively-rare',
]);
const DEMOTE_1 = new Set(['colloquial', 'informal', 'figuratively', 'idiomatic', 'broadly', 'specifically', 'formal', 'endearing', 'in-plural']);

/** Region labels seen on senses. A region that is not the taught variety demotes the sense. */
const REGION_TAGS = new Set([
  'Spain', 'Mexico', 'Latin-America', 'Argentina', 'Chile', 'Colombia', 'Peru', 'Venezuela', 'Cuba', 'Rioplatense',
  'El-Salvador', 'Honduras', 'Nicaragua', 'Bolivia', 'Guatemala', 'Ecuador', 'Costa-Rica', 'Puerto-Rico',
  'Paraguay', 'Uruguay', 'Panama', 'Dominican-Republic', 'Central-America', 'South-America', 'Caribbean',
  'Canary-Islands', 'Andalusia', 'Philippines', 'US', 'Americas', 'Andes', 'Louisiana', 'Quebec', 'Canada',
  'Belgium', 'Switzerland', 'France', 'Europe', 'Africa', 'Acadian', 'Cajun', 'North-America', 'Brazil',
  'Portugal', 'Angola', 'Mozambique', 'Northeast-Brazil', 'South-Brazil', 'Rio-de-Janeiro', 'São-Paulo',
  'Egypt', 'Levantine', 'Iraq', 'Yemen', 'Morocco', 'Gulf', 'al-Andalus', 'Maghreb', 'Sudan', 'Hejazi',
  'Bangladesh', 'West-Bengal', 'India', 'Varendra', 'Rarh', 'Vaṅga', 'Dhaka', 'Bombay', 'Delhi', 'Pakistan',
  'Fiji', 'Taiwan', 'Hong-Kong', 'Mainland-China', 'Singapore', 'Malaysia', 'Macau', 'Cantonese', 'Hokkien',
  'Min', 'Hakka', 'Wu', 'Xiang', 'Gan', 'Jin', 'Teochew', 'Sichuanese', 'Dungan', 'Beijing', 'Northern',
  'Southern', 'Eastern',
]);

export interface RawSense {
  /** The definition text (the most specific gloss of the sense). */
  gloss: string;
  tags: string[];
  topics?: string[];
}

/** Regions big enough that their usage is "marked but common" rather than rare. */
const MAJOR_REGIONS = new Set([
  'Spain', 'Latin-America', 'Mexico', 'Americas', 'South-America', 'Brazil', 'Portugal', 'France', 'Europe', 'Quebec',
  'Canada', 'Belgium', 'Switzerland', 'Africa', 'Egypt', 'India', 'Bangladesh', 'West-Bengal', 'Mainland-China', 'Taiwan',
]);

/**
 * 0 = plain everyday sense · 1 = marked but common · 2 = rare, regional or specialist · 9 = drop.
 * `first` marks the entry's first-listed sense, whose subject label ("anatomy" on mano = hand)
 * says what the word is about rather than restricting it.
 */
export function senseDemotion(sense: RawSense, preferRegions: readonly string[] = [], first = false): number {
  let score = 0;
  let regionScore = 0;
  let preferred = false;
  for (const tag of sense.tags) {
    if (DROP_TAGS.has(tag)) return 9;
    if (DEMOTE_2.has(tag)) score = Math.max(score, 2);
    else if (DEMOTE_1.has(tag)) score = Math.max(score, 1);
    else if (preferRegions.includes(tag)) preferred = true;
    else if (REGION_TAGS.has(tag)) regionScore = Math.max(regionScore, MAJOR_REGIONS.has(tag) ? 1 : 2);
  }
  // A sense used in the taught variety is not regional, whatever other regions share it.
  if (!preferred) score = Math.max(score, regionScore);
  if (!first && sense.topics && sense.topics.length > 0) score = Math.max(score, 1);
  return score;
}

/** Remove every balanced (...) and [...] group, including nested ones. */
export function stripBrackets(text: string): string {
  let out = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(' || ch === '[' || ch === '（') depth++;
    else if (ch === ')' || ch === ']' || ch === '）') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return out;
}

/** Strip wiki leftovers, labels in brackets, quotes and trailing punctuation. */
export function cleanGlossText(raw: string): string {
  let s = raw.normalize('NFC');
  // "The most common adverb of negation in French, typically translating into English as not, don't…"
  const translated = /translat\w+ (?:in|into|to) English (?:as|by) ([^.;()]+)/i.exec(s);
  if (translated?.[1]) s = translated[1].replace(/,?\s*(?:etc|and so on)\.?$/i, '');
  s = s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1'); // [[link|text]]
  s = s.replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').replace(/\{\{[^}]*\}\}/g, '');
  s = stripBrackets(s);
  s = s.replace(/[“”„‟"«»]/g, '').replace(/[‘’]/g, "'");
  s = s.replace(/\u200e|\u200f|\u00ad/g, '');
  s = s.replace(/\s+([,;:.!?])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  s = s.replace(/^[,;:.\s]+/, '').replace(/[,;:.\s]+$/, '');
  return s;
}

/** "(question particle)" → "question particle": some definitions are nothing but a bracketed description. */
export function unwrapParenthetical(raw: string): string {
  const m = /^\s*[(（]([^()（）]+)[)）]\s*$/.exec(raw);
  return m ? m[1]! : raw;
}

const DESCRIPTIVE = new RegExp(
  '\\b(pronoun|article|particle|marker|nominative|accusative|dative|genitive|(?:first|second|third)[- ]person|' +
    'singular|plural|masculine|feminine|neuter|form of|used (?:to|as|in|with|for|before|after|when|only)|indicates|expresses|' +
    'denotes|introduces|prefix|suffix|conjunction|preposition|postposition|auxiliary|tense|determiner|interjection|' +
    'emphasi[sz]es|term of address|expression of|placed|precedes|follows|equivalent to|classifier for|literally)\\b' +
    '|^(?:forms (?:the|a|an|ad hoc|adverbs|nouns|verbs|adjectives)|marks (?:the|a)|points out|refers to|shows that|signals|serves (?:as|to)|functions as|a (?:particle|term|word|title) |an? (?:expression|exclamation) ' +
    '|creates |rephrasing |prepositional form|the so-called|the most common|in \\w+ clauses|see |variously|substitutes |links |followed by|with verbs|used \\w+ly|impersonal |said (?:of|to|when)|added to|attached to|appended to|corresponds to|translates )',
  'i',
);

/** "A spice made from the Sobralia orchid": a definition, not a translation. */
const DEFINITION = /^(?:a|an|the|any|one|someone|something|that which)\s.+\s(?:of|from|that|which|who|whose|used|made|for|in|with)\s/i;

/** Glosses a learner's word list should not lead with; the dictionary view still shows them. */
export const NSFW = /\b(?:sexual intercourse|have sex|penis|vagina|vulva|testicles?|fuck\w*|shit\w*|cunt|whore|semen|ejaculat\w*|masturbat\w*|anus|arse|asshole|cock|dick|pussy|tits|boobs|buttocks)\b/i;

/** "Makes any phrase into a noun": a sentence about the word (capitalised verb), not a translation. */
const SENTENCE = /^[A-Z][a-z]+(?:s|ed)\s+\S+\s+\S+/;

/** "a female given name", "a French surname": never a learner's gloss. */
const NAME_GLOSS = /\b(?:given name|surname|transliteration of|patronymic)\b/i;

/**
 * Meta-descriptions that tell a learner nothing: "any of several objects", "a kind of" (with the
 * thing cut off), "used in certain expressions", "various plants". Never shown as a gloss.
 */
const META = new RegExp(
  '^(?:(?:any|one|each|some) of (?:several|various|many|numerous|a number of|the (?:various|several|many))\\b' +
    '|(?:various|several|certain|numerous|different|other) (?:\\S+ )?(?:kinds?|types?|sorts?|species|plants?|objects?|things?|tools?|devices?|animals?|birds?|fish|trees?|games?|expressions?|phrases?|senses?|genera|members?)\\b' +
    '|(?:a|an|the)?\\s*(?:kind|type|sort|variety|form|species|genus|class|part|piece|member|name) of(?: (?:a|an|the))?$' +
    '|used (?:in|only in|chiefly in|mainly in|especially in)\\b' +
    '|(?:something|anything|someone|anyone|things?|objects?|persons?|people) (?:that|which|who|of|in|with|for)\\b' +
    '|(?:figurative|literal|other|various) senses?\\b|(?:audio|idiom)$' +
    '|(?:for non-idiomatic|used other than|only rarely|referring to|found in|designating)\\b' +
    '|etc\\b|and so on\\b)',
  'i',
);
/** "In reduplication", "In compounds": a note on usage (capitalised), not a meaning. */
const USAGE_NOTE = /^In [a-z]+$/;
export const isMetaGloss = (piece: string): boolean => META.test(piece.trim()) || USAGE_NOTE.test(piece.trim());

/** An entry whose every gloss is explicit or abusive is left out of the learner's lexicon. */
export const isExplicitOnly = (glosses: readonly string[]): boolean => glosses.length > 0 && glosses.every((g) => NSFW.test(g));

/** True for text that describes grammar or defines a thing rather than giving a translation. */
export function isDescriptive(piece: string): boolean {
  return DESCRIPTIVE.test(piece) || DEFINITION.test(piece) || SENTENCE.test(piece) || NAME_GLOSS.test(piece) || piece.split(/\s+/).length > 7;
}

const MAX_PIECE = 34;
/** How many senses after the first plain one may still contribute a gloss to the lexicon. */
const SENSE_WINDOW = 3;
const MAX_ALTERNATIVES = 2;

/**
 * Keep a gloss short: at most two comma-separated alternatives ("labor, effort, work" →
 * "labor, effort") and about 34 characters, cut at a comma or word boundary.
 */
export function shorten(piece: string, max = MAX_PIECE): string {
  // "favor/favour" → "favor": one spelling is enough.
  const single = piece
    .replace(/\b([A-Za-z]{3,})\/[A-Za-z]{3,}\b/g, '$1')
    // "girl, female equivalent of niño" → "girl"; "bird, especially a perching bird" → "bird"
    .replace(/,\s*(?:(?:fe)?male equivalent of|especially|particularly|typically|such as|for example)\b.*$/i, '');
  const all = single.split(/,\s*/).filter(Boolean);
  // "to mark on a surface, to write, to inscribe" → "to write, to inscribe": when a definition
  // mixes a long paraphrase with one-word equivalents, the equivalents are the gloss.
  const brief = all.filter((a) => a.replace(/^to\s+/, '').split(/\s+/).length <= 2);
  const alternatives = all.length > 2 && brief.length >= 1 ? brief : all;
  let out = alternatives.slice(0, MAX_ALTERNATIVES).join(', ');
  if (out.length > max && alternatives.length > 1 && alternatives[0]!.length <= max) out = alternatives[0]!;
  if (out.length <= max) return out;
  const space = out.lastIndexOf(' ', max);
  let cut = out.slice(0, space > 10 ? space : max).trim();
  // Do not end on a dangling function word ("used after an attribute when it").
  for (let prev = ''; prev !== cut; ) {
    prev = cut;
    cut = cut.replace(TRAILING_STOPWORD, '').replace(/[,;:.\s]+$/, '');
  }
  return cut;
}

const TRAILING_STOPWORD =
  /\s+(?:of|without|within|whom|the|a|an|to|in|on|or|and|for|with|as|by|at|from|that|which|is|be|not|when|it|if|its|their|his|her|this|these|those|such|being|have|has|been|are|was|were|will|can|may|more|most|than|then|so|but|into|onto|about|between|through|during|before|after|sb|sth|one's|who|whose|where|while|e\.g|i\.e|etc)$/i;

/**
 * Split one cleaned definition into candidate glosses. "who; that" → ["who", "that"];
 * "first-person singular pronoun in the nominative case; I" → ["I", "first-person … case"].
 * Plain translations come before grammar descriptions.
 */
export function splitPieces(clean: string): string[] {
  const parts = clean
    .split(/\s*;\s*|\s*:\s+/)
    .map((p) => p.replace(/^[,;:.\s]+|[,;:.\s]+$/g, '').trim())
    .filter((p) => p.length > 0 && /[A-Za-z]/.test(p))
    // Shorten first: "to give, to transfer the possession of something to someone" is just "to give".
    .map((p) => shorten(p))
    .filter(Boolean);
  const plain = parts.filter((p) => !isDescriptive(p));
  const descriptive = parts.filter((p) => isDescriptive(p));
  return [...plain, ...descriptive];
}

/** Definitions that only point at another entry and carry no meaning of their own. */
const POINTER = new RegExp(
  '^(?:(?:alternative|obsolete|archaic|dated|nonstandard|informal|rare|uncommon|standard|superseded|apocopic|nuqtaless|syncopic|elided|aphetic|variant|short|clipped|combining|emphatic|contracted|reduced|unstressed|stressed)' +
    '(?: (?:letter-case|typography))? (?:form|spelling|variant) of' +
    '|(?:misspelling|pronunciation spelling|eye dialect spelling|synonym|clipping|abbreviation|initialism|acronym|ellipsis|contraction|romanization|diminutive|augmentative|female equivalent|male equivalent|feminine equivalent|feminine|masculine|plural|singular|inflection|former name|alternative term|alternative name) of' +
    '|(?:(?:brazilian|european) portuguese )?standard (?:form|spelling) of|(?:pre|post)-(?:reform|\\d{4}) spelling\\b|(?:accented|umlauted) form of|(?:dialectal|colloquial) equivalent of|\\w+ variant of|alternative of|anglicization of' +
    '|short for|only used in|used only in|alternative term for)\\b',
  'i',
);

export function isPointerGloss(text: string): boolean {
  return POINTER.test(text.trim());
}

export interface PickOptions {
  max?: number;
  preferRegions?: readonly string[];
  /** Keep pointer definitions ("synonym of X") — the wider dictionary wants them, the lexicon does not. */
  keepPointers?: boolean;
  /** Also list regional, slang and specialist senses (dictionary view). */
  wide?: boolean;
}

export interface PickedGlosses {
  glosses: string[];
  /** Demotion score of the best sense that produced a gloss (2 = only rare/regional senses). */
  bestScore: number;
  /** Tags of the first (primary) kept sense. */
  primaryTags: string[];
}

/**
 * Choose up to `max` short glosses from a lemma's senses: plain senses first (in Wiktionary's
 * order), then marked ones; rare, regional and specialist senses only fill in when there is
 * otherwise fewer than two glosses.
 */
export function pickGlosses(senses: RawSense[], opts: PickOptions = {}): PickedGlosses {
  const max = opts.max ?? 4;
  const scored = senses
    .map((s, i) => {
      const clean = cleanGlossText(s.gloss) || cleanGlossText(unwrapParenthetical(s.gloss));
      const pieces = clean && (opts.keepPointers || !isPointerGloss(clean)) ? splitPieces(clean).filter((p) => !isMetaGloss(p) && (opts.keepPointers || !isPointerGloss(p))) : [];
      let score = senseDemotion(s, opts.preferRegions, i === 0);
      // A sense that only describes ("a term of affection for a woman") goes behind real translations.
      if (score < 2 && pieces.length > 0 && pieces.every(isDescriptive)) score += 1;
      if (!opts.wide && pieces.some((p) => NSFW.test(p))) score = Math.max(score, 2);
      return { s, i, score, pieces };
    })
    .filter((x) => x.score < 9 && x.pieces.length > 0)
    .sort((a, b) => a.score - b.score || a.i - b.i);

  const out: string[] = [];
  const seen = new Set<string>();
  const said = new Set<string>();
  let bestScore = 9;
  let primaryTags: string[] = [];
  let sensesUsed = 0;
  let marked = 0;
  const hasPlain = scored.some((x) => x.score === 0);
  // Everyday senses sit at the top of an entry: a learner's gloss list stops three senses after
  // the first plain one (pomme: "apple", not also the head, a ninny and a potato further down).
  const firstPlain = scored.find((x) => x.score === 0)?.i;
  for (const { s, i, score, pieces } of scored) {
    if (out.length >= max) break;
    if (!opts.wide) {
      if (firstPlain !== undefined && out.length >= 1 && i > firstPlain + SENSE_WINDOW) continue;
      // Rare, regional or slang senses: only when there is nothing else.
      if (score >= 2 && out.length >= 1) break;
      // Marked senses (colloquial, figurative, subject-specific): at most two beside a plain one.
      if (score === 1 && hasPlain && marked >= 2) continue;
    }
    const allow = sensesUsed === 0 ? 3 : 2;
    let took = 0;
    for (const piece of pieces) {
      if (out.length >= max || took >= allow) break;
      // Grammar descriptions are only worth showing when there is nothing better.
      if (isDescriptive(piece) && (out.length > 0 || pieces.some((p) => !isDescriptive(p)))) continue;
      const short = shorten(piece);
      const key = short.toLowerCase();
      if (!short || seen.has(key)) continue;
      // "to marry" adds nothing after "to marry, to wed".
      const wordings = key.split(/,\s*/).map((w) => w.replace(/^(?:to|a|an|the)\s+/, ''));
      if (wordings.every((w) => said.has(w))) continue;
      for (const w of wordings) said.add(w);
      seen.add(key);
      out.push(short);
      took++;
    }
    if (took > 0) {
      if (sensesUsed === 0) primaryTags = s.tags;
      bestScore = Math.min(bestScore, score);
      sensesUsed++;
      if (score === 1) marked++;
    }
  }
  return { glosses: out, bestScore, primaryTags };
}

/**
 * For function words whose definition is "accusative of yo: me" or "apocopic form of mío, my",
 * recover the translation that follows the pointer. Returns undefined when there is none.
 */
export function extractTailGloss(raw: string, targets: readonly string[]): string | undefined {
  const quoted = /literally\s+[“"]([^”"]+)[”"]/.exec(raw);
  if (quoted?.[1]) return cleanGlossText(quoted[1]);
  const clean = cleanGlossText(raw);
  let tail: string | undefined;
  const semi = clean.lastIndexOf(';');
  const colon = clean.lastIndexOf(': ');
  if (semi >= 0) tail = clean.slice(semi + 1);
  else if (colon >= 0) tail = clean.slice(colon + 1);
  else {
    const comma = clean.indexOf(', ');
    if (comma >= 0 && isPointerGloss(clean.slice(0, comma)) && / of /.test(clean.slice(0, comma))) tail = clean.slice(comma + 1);
  }
  if (!tail) return undefined;
  tail = tail.replace(/^[,;:.\s]+|[,;:.\s]+$/g, '').trim();
  if (!tail || !/^[\x20-\x7e]+$/.test(tail)) return undefined; // must be plain English
  const words = new Set(tail.toLowerCase().split(/[^a-z']+/));
  if (targets.some((t) => words.has(t.toLowerCase()))) return undefined;
  if (isPointerGloss(tail) || isDescriptive(tail)) return undefined;
  return shorten(tail);
}

/** "contraction of de + le (“of the”)" → "of the"; without a translation → "de + le". */
export function contractionGloss(raw: string): string | undefined {
  const quoted = /[“"]([^”"]+)[”"]/.exec(raw);
  if (quoted?.[1] && /^[\x20-\x7e]+$/.test(quoted[1])) return shorten(cleanGlossText(quoted[1]));
  const m = /contraction of\s+(.+)$/i.exec(cleanGlossText(raw));
  if (m?.[1]) return shorten(m[1].replace(/[,;].*$/, '').trim());
  return undefined;
}

const levenshtein = (a: string, b: string): number => {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
};

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * A Latin-script lemma that looks like its own English gloss ("hospital" → hospital,
 * "importante" → important) is tagged as a cognate: same meaning by construction, similar form.
 */
export function isCognate(lemma: string, glosses: readonly string[]): boolean {
  const l = fold(lemma);
  if (l.length < 4 || !/^[a-z]+$/.test(l)) return false;
  for (const g of glosses.slice(0, 2)) {
    for (const part of g.split(/,\s*/)) {
      const e = fold(part.replace(/^to\s+/, '').trim());
      if (!/^[a-z]+$/.test(e) || e.length < 4) continue;
      if (e === l) return true;
      if (e[0] !== l[0] || e[1] !== l[1]) continue;
      const sim = 1 - levenshtein(l, e) / Math.max(l.length, e.length);
      if (sim >= 0.7) return true;
    }
  }
  return false;
}
