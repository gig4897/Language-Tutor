/**
 * Reading kaikki.org (wiktextract) per-language JSONL extracts of the English Wiktionary.
 *
 * Each line is one (word, part of speech, etymology) entry. An entry becomes either
 *   • a LEMMA — it has at least one real definition, or
 *   • a set of POINTERS — every definition is "plural of X" / "alternative spelling of X".
 * Lemma entries also list their inflected forms (declension / conjugation tables), each with
 * grammatical tags; those tags become a rough prior for how common that cell of the paradigm is.
 */
import type { Pos } from '../../../src/contracts/content';
import { dictKey } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';
import { cleanGlossText, contractionGloss, DROP_TAGS, extractTailGloss, isPointerGloss, type RawSense } from './gloss';

export type Gender = 'm' | 'f' | 'n' | 'c' | 'mf';

export interface WikExample {
  text: string;
  en: string;
  rom?: string;
}

export interface SenseRec extends RawSense {
  /** Take the glosses of this other headword (function words defined as "apocopic form of X"). */
  inherit?: string;
}

export interface Lemma {
  /** Wiktionary page title. */
  word: string;
  /** Display lemma: the page title, or for Arabic the fully vowelled headword. */
  lemma: string;
  key: string;
  pos: Pos;
  rawPos: string;
  /** Position in the extract — Wiktionary page order, used as a tie-break for homographs. */
  order: number;
  senses: SenseRec[];
  rom?: string;
  ipa?: string;
  gender?: Gender;
  /** dictKey of an inflected form → prior weight of that paradigm cell (0 … 1). */
  forms: Map<string, number>;
  /** dictKey of a form → its romanisation, where Wiktionary gives one (hi, bn, ar). */
  formRom?: Map<string, string>;
  examples: WikExample[];
  /** Uninflected function-word classes: these keep their own surface form by default. */
  closed: boolean;
  /** A person noun defined as the female equivalent of another (chica, vecina). */
  femaleEquivalent?: boolean;
  multiword: boolean;
  variety?: string;
}

export interface Pointer {
  word: string;
  key: string;
  pos: Pos;
  order: number;
  /** Headwords this form belongs to (as written in the definition, possibly vowelled). */
  targets: string[];
  prior: number;
  /** Alternative spelling rather than an inflected form. */
  alt: boolean;
  /**
   * The standard spelling of the taught variety, filed under another variety's page
   * ("controle: Brazilian Portuguese standard form of controlo"): the lemma is shown as this word.
   */
  standard?: boolean;
  ipa?: string;
  rom?: string;
  variety?: string;
}

export interface ParsedEntry {
  lemma?: Lemma;
  pointer?: Pointer;
}

const POS_MAP: Record<string, Pos> = {
  noun: 'noun', verb: 'verb', adj: 'adj', adv: 'adv', pron: 'pron', det: 'det', article: 'det',
  prep: 'prep', postp: 'prep', circumpos: 'prep', contraction: 'prep', conj: 'conj', num: 'num',
  particle: 'part', intj: 'intj', classifier: 'classifier', counter: 'classifier', phrase: 'phrase',
  prep_phrase: 'phrase', adv_phrase: 'phrase', proverb: 'phrase', name: 'name',
};
export const mapPos = (raw: string): Pos | undefined => POS_MAP[raw];

const CLOSED_POS = new Set<Pos>(['pron', 'det', 'prep', 'conj', 'part', 'num', 'adv']);
const AGREEMENT_TAGS = new Set(['form-of', 'feminine', 'masculine', 'neuter', 'plural', 'singular', 'possessive', 'demonstrative', 'definite', 'indefinite']);

/** Form labels that are not surface forms at all, or forms a learner should not be sent to. */
const SKIP_FORM_TAGS = new Set([
  'romanization', 'table-tags', 'inflection-template', 'class', 'canonical', 'obsolete', 'archaic', 'misspelling',
  'nonstandard', 'dated', 'Internet', 'proscribed', 'dialectal', 'historical', 'hypercorrect', 'pronunciation-spelling',
  'Urdu', 'Second-Round-Simplified-Chinese', 'rare', 'uncommon', 'poetic', 'regional', 'Varendra', 'abbreviation',
  'symbol', 'diminutive', 'augmentative', 'pejorative', 'noun-from-verb',
]);

/** "Alternative spelling of X" pages that should not feed counts to X (netspeak, misspellings…). */
const SKIP_POINTER_TAGS = new Set([
  'Internet', 'obsolete', 'archaic', 'misspelling', 'nonstandard', 'dated', 'proscribed', 'pronunciation-spelling',
  'eye-dialect', 'text-messaging', 'rare', 'uncommon', 'dialectal', 'humorous', 'error-misspelling', 'Leet', 'historical',
  'superseded', 'pre-reform', 'poetic',
]);

const NOT_A_FORM = /^(?:no|not|none|comparable|uncomparable|not comparable|more|most|usually|rarely)$/i;

/**
 * A definition that only names an inflection but was not tagged as one — Bengali গিয়েছিল is
 * "চলিত past perfect second/third-person polite of যাওয়া". Captures the base word (non-Latin
 * scripts only: in Latin-script languages such definitions are tagged reliably).
 */
const UNTAGGED_INFLECTION =
  /\b(?:person|tense|participle|plural|singular|imperative|infinitive|perfect|past|present|future|conditional|habitual|continuous|progressive|genitive|objective|locative|oblique|vocative|feminine|masculine)\b[^;:.]*\bof\s+([^\s\p{Script=Latin}()]+)/iu;

/**
 * Spelling variants whose definition was not tagged as one: "Brazilian Portuguese standard spelling
 * of demónio", "pre-reform spelling (…) of ideia", "Rarh form of হিসাব". Captures the base word.
 */
const UNTAGGED_SPELLING =
  /^(?:(?<standard>Brazilian Portuguese standard)|European Portuguese standard|(?:pre|post)-(?:reform|\d{4})|[Aa]ccented|[Uu]mlauted|[A-Z]\w+) (?:form|spelling)(?: \([^)]*\))? of ([^\s;,.()]+)(?=$|[;,.]| \()/u;

const MARKED_POINTER = /^(?:obsolete|archaic|dated|nonstandard|rare|uncommon|pronunciation|eye dialect|misspelling|internet|text messaging|superseded|former|deliberate)\b/i;

const has = (tags: readonly string[], t: string) => tags.includes(t);

/**
 * Rough share of a lemma's tokens that fall in one paradigm cell, from the cell's tags.
 * Design values (not measured): they only need to rank "third-person singular present" far
 * above "imperfect subjunctive" when an ambiguous surface form is split between lemmas.
 */
export function cellPrior(pos: Pos, tags: readonly string[]): number {
  if (tags.some((t) => t.startsWith('object-'))) return 0.004; // verb + clitic pronoun
  if (pos === 'verb') {
    // Non-finite forms: their "past" / "present" labels are part of the name, not a tense.
    if (has(tags, 'infinitive')) return 0.12;
    if (has(tags, 'gerund')) return 0.04;
    if (has(tags, 'habitual') || has(tags, 'perfective')) {
      // Hindi: the agreeing participles ARE the everyday finite forms (करता है, किया).
      return 0.15 * (has(tags, 'feminine') ? 0.5 : 1) * (has(tags, 'plural') ? 0.5 : 1);
    }
    if (has(tags, 'participle')) {
      // Romance: agreeing participles (salida, hechos) only occur in passive and adjectival use.
      if (has(tags, 'feminine') || has(tags, 'plural')) return 0.01;
      return has(tags, 'present') || has(tags, 'active') ? 0.03 : 0.08;
    }
    let p = 0.15;
    if (has(tags, 'imperative')) p *= 0.3;
    if (has(tags, 'subjunctive') || has(tags, 'jussive')) p *= 0.15;
    if (has(tags, 'conditional') || has(tags, 'counterfactual') || has(tags, 'presumptive')) p *= 0.1;
    if (has(tags, 'future')) p *= 0.2;
    if (has(tags, 'imperfect')) p *= 0.3;
    if (has(tags, 'preterite') || has(tags, 'past') || has(tags, 'past-historic') || has(tags, 'perfective')) p *= 0.5;
    if (has(tags, 'pluperfect') || has(tags, 'anterior')) p *= 0.1;
    // "first/third-person singular" is one syncretic form: only a form that is never third person is rarer.
    if ((has(tags, 'first-person') || has(tags, 'second-person')) && !has(tags, 'third-person')) p *= 0.6;
    if (has(tags, 'plural')) p *= 0.4;
    if (has(tags, 'dual')) p *= 0.05;
    if (has(tags, 'feminine')) p *= 0.5;
    if (has(tags, 'passive')) p *= 0.1;
    if (has(tags, 'with-voseo') || has(tags, 'vos-form') || has(tags, 'intimate')) p *= 0.2;
    return p;
  }
  if (pos === 'noun' || pos === 'name') {
    if (has(tags, 'dual')) return 0.02;
    let p = has(tags, 'plural') || has(tags, 'paucal') ? 0.25 : 0.75;
    if (has(tags, 'vocative')) p *= 0.2;
    return p;
  }
  if (pos === 'adj') {
    if (has(tags, 'comparative') || has(tags, 'superlative') || has(tags, 'elative')) return 0.03;
    let p = has(tags, 'feminine') ? 0.3 : 0.45;
    if (has(tags, 'plural')) p *= 0.4;
    if (has(tags, 'dual')) p *= 0.05;
    return p;
  }
  let p = 0.5;
  if (has(tags, 'feminine')) p *= 0.7;
  if (has(tags, 'plural')) p *= 0.5;
  if (has(tags, 'neuter')) p *= 0.3;
  return p;
}

/** Prior for the citation form itself. */
export function headPrior(pos: Pos): number {
  if (pos === 'noun' || pos === 'name') return 0.75;
  if (pos === 'adj') return 0.45;
  if (pos === 'verb') return 0.12;
  return 1;
}

const LETTER_GLOSS = /\b(?:letter of the|letter in the|[- ]script letter|the name of the (?:Latin|Greek|Hebrew|Arabic|Cyrillic)|the (?:Greek|Hebrew|Latin|Arabic) letter)\b/i;

const ROMAN_OK = /^[\p{Script=Latin}\p{M}\s'’ʔʕʾʿʼ.\-–]+$/u;

interface KaikkiSense {
  glosses?: string[];
  tags?: string[];
  topics?: string[];
  form_of?: Array<{ word: string }>;
  alt_of?: Array<{ word: string }>;
  examples?: Array<{ text?: string; english?: string; translation?: string; roman?: string; type?: string }>;
}
interface KaikkiForm {
  form?: string;
  tags?: string[];
  roman?: string;
}
export interface KaikkiEntry {
  word?: string;
  pos?: string;
  senses?: KaikkiSense[];
  forms?: KaikkiForm[];
  sounds?: Array<{ ipa?: string; tags?: string[]; note?: string }>;
  head_templates?: Array<{ expansion?: string }>;
}

export interface ParseOptions {
  lang: LangCode;
  /** Whether a normalised surface form is a single valid token of the language. */
  isToken: (key: string) => boolean;
  preferRegions?: readonly string[];
  variety?: string;
}

function splitTargets(list: Array<{ word: string }> | undefined): string[] {
  const out: string[] = [];
  for (const item of list ?? []) {
    for (const part of item.word.split(/\s+(?:and|or)\s+|,\s*/)) {
      const t = part.trim();
      if (t && !out.includes(t)) out.push(t);
    }
  }
  return out;
}

function pickIpa(entry: KaikkiEntry, prefer: readonly string[]): string | undefined {
  const all = (entry.sounds ?? []).filter((s) => typeof s.ipa === 'string' && s.ipa.startsWith('/'));
  if (all.length === 0) return undefined;
  const preferred = all.find((s) => (s.tags ?? []).some((t) => prefer.includes(t)));
  const plain = all.find((s) => !s.tags || s.tags.length === 0 || s.tags.includes('Standard'));
  return (preferred ?? plain ?? all[0])!.ipa;
}

function pickGender(pos: Pos, senses: SenseRec[], entry: KaikkiEntry): Gender | undefined {
  if (pos !== 'noun' && pos !== 'name') return undefined;
  const first = senses[0]?.tags ?? [];
  const m = first.includes('masculine');
  const f = first.includes('feminine');
  if (first.includes('by-personal-gender') || (m && f)) return 'mf';
  if (m) return 'm';
  if (f) return 'f';
  if (first.includes('neuter')) return 'n';
  if (first.includes('common-gender')) return 'c';
  const exp = entry.head_templates?.[0]?.expansion ?? '';
  const g = /\s(m or f|mf|m|f|n)(?:\s|$)/.exec(exp.replace(/\([^)]*\)/g, ' '));
  if (!g) return undefined;
  return g[1] === 'm or f' || g[1] === 'mf' ? 'mf' : (g[1] as Gender);
}

/** Turn one kaikki JSON object into a lemma or a pointer (or nothing, for affixes, symbols…). */
export function parseEntry(entry: KaikkiEntry, order: number, opts: ParseOptions): ParsedEntry {
  const word = entry.word?.normalize('NFC').trim();
  const rawPos = entry.pos ?? '';
  const pos = mapPos(rawPos);
  if (!word || !pos) return {};
  // Affixes filed under another part of speech are skipped — but Bengali cites its defective
  // verb "to be, to have" as the stem আছ-, and আছে / ছিল / নেই must reach it.
  const verbStem = entry.pos === 'verb' && /^[^-‑]+[-‑]$/.test(word) && opts.lang === 'bn';
  if (/^[-‑]|[-‑]$/.test(word) && !verbStem) return {};
  const { lang } = opts;
  const key = dictKey(lang, word);
  const multiword = /\s/.test(word);
  const functionWord = CLOSED_POS.has(pos);
  let femaleEquivalent = false;

  // French elided clitics (l', j', qu', n') are spellings of le, je, que, ne — never words of their own.
  if (lang === 'fr' && /^[a-zç]+'$/.test(key)) {
    return { pointer: { word, key, pos, order, targets: [`${key.slice(0, -1)}e`], prior: 0.5, alt: true } };
  }

  const senses: SenseRec[] = [];
  const pointerTargets: string[] = [];
  let pointerPrior = 0;
  let pointerAlt = true;
  let pointerStandard = false;

  for (const s of entry.senses ?? []) {
    const tags = s.tags ?? [];
    let raw = s.glosses?.[s.glosses.length - 1]?.trim();
    if (!raw || tags.includes('no-gloss')) continue;
    // Sub-senses come as [parent, child]: ["day", "period between sunrise and sunset"], or
    // ["to mark on a surface, to write, to inscribe", "to draw"]. The parent is the meaning and
    // the child only narrows it — unless the parent is a heading ("inflection of ser:") or a
    // cross-reference ("female equivalent of X").
    const parent = s.glosses!.length > 1 ? s.glosses![0]!.trim() : undefined;
    if (parent && !parent.endsWith(':') && !isPointerGloss(cleanGlossText(parent))) raw = parent;
    const isForm = tags.includes('form-of') && !!s.form_of?.length;
    const isAlt = !isForm && tags.includes('alt-of') && !!s.alt_of?.length;
    if (isForm || isAlt) {
      const targets = splitTargets(isForm ? s.form_of : s.alt_of);
      // "feminine plural of el", "plural of su": plain agreement forms of a determiner stay forms.
      const agreementOnly = isForm && (pos === 'det' || pos === 'num') && tags.every((t) => AGREEMENT_TAGS.has(t));
      if (functionWord && !agreementOnly) {
        if (rawPos === 'contraction' || tags.includes('contraction')) {
          const g = contractionGloss(raw);
          if (g) {
            senses.push({ gloss: g, tags: tags.filter((t) => t !== 'abbreviation' && t !== 'alt-of') });
            continue;
          }
        }
        const tail = extractTailGloss(raw, targets);
        if (tail) {
          senses.push({ gloss: tail, tags: tags.filter((t) => t !== 'abbreviation' && t !== 'alt-of' && t !== 'form-of') });
          continue;
        }
        if (isAlt && tags.includes('apocopic') && targets[0]) {
          senses.push({ gloss: '', tags: [], inherit: targets[0] });
          continue;
        }
        // "plural of él (“they, them”)": a pronoun form is a word of its own; use the gloss in quotes.
        const quoted = pos === 'pron' ? /[(（]\s*[“"]([^”"]+)[”"]\s*[)）]/.exec(raw)?.[1] : undefined;
        if (quoted && /^[\x20-\x7e]+$/.test(quoted)) {
          senses.push({ gloss: quoted, tags: tags.filter((t) => t !== 'form-of' && t !== 'alt-of') });
          continue;
        }
      } else if (!functionWord && /^(?:female|male|feminine|masculine) equivalent of\b/i.test(raw)) {
        // "female equivalent of chico: girl" — a word in its own right when it carries a translation.
        const tail = extractTailGloss(raw, targets);
        if (tail) {
          senses.push({ gloss: tail, tags: tags.filter((t) => t !== 'form-of') });
          femaleEquivalent = true;
          continue;
        }
      }
      if (tags.some((t) => DROP_TAGS.has(t) || SKIP_POINTER_TAGS.has(t)) || MARKED_POINTER.test(raw)) continue;
      // "E: abbreviation of este" — an abbreviation's count says nothing about the word.
      if (isAlt && !tags.includes('apocopic') && tags.some((t) => t === 'abbreviation' || t === 'initialism' || t === 'acronym')) continue;
      for (const t of targets) if (!pointerTargets.includes(t)) pointerTargets.push(t);
      pointerPrior += isForm ? cellPrior(pos, tags) : headPrior(pos) * 0.5;
      if (isForm) pointerAlt = false;
      if (isAlt && tags.includes('standard') && tags.some((t) => opts.preferRegions?.includes(t))) pointerStandard = true;
      continue;
    }
    if (tags.includes('letter') || (pos === 'noun' && LETTER_GLOSS.test(raw))) continue;
    const untagged = lang === 'es' || lang === 'fr' || lang === 'pt' ? null : UNTAGGED_INFLECTION.exec(raw);
    if (untagged?.[1]) {
      if (!pointerTargets.includes(untagged[1])) pointerTargets.push(untagged[1]);
      pointerPrior += 0.05;
      pointerAlt = false;
      continue;
    }
    const variant = UNTAGGED_SPELLING.exec(raw);
    if (variant?.[2]) {
      if (!pointerTargets.includes(variant[2])) pointerTargets.push(variant[2]);
      pointerPrior += headPrior(pos) * 0.5;
      if (variant.groups?.standard && opts.preferRegions?.includes('Brazil')) pointerStandard = true;
      continue;
    }
    if (/\bfemale equivalent of\b/i.test(raw)) femaleEquivalent = true;
    senses.push({ gloss: raw, tags, topics: s.topics });
  }

  const pointer: Pointer | undefined =
    pointerTargets.length === 0
      ? undefined
      : {
          word, key, pos, order, targets: pointerTargets, prior: Math.min(0.6, pointerPrior), alt: pointerAlt,
          rom: lang === 'hi' || lang === 'bn' || lang === 'ar' ? romanOf(entry) : undefined,
          variety: opts.variety,
          ...(pointerStandard && pointerTargets.length === 1 ? { standard: true, ipa: pickIpa(entry, opts.preferRegions ?? []) } : {}),
        };
  if (senses.length === 0) return pointer ? { pointer } : {};

  /* ── a lemma ── */
  let display = word;
  if (lang === 'ar') {
    const canonical = entry.forms?.find((f) => f.tags?.includes('canonical') && f.form && !/[#/:]/.test(f.form))?.form;
    if (canonical && dictKey('ar', canonical) === key) display = canonical.normalize('NFC');
  }

  const forms = new Map<string, number>();
  const formRom = new Map<string, string>();
  for (const f of entry.forms ?? []) {
    const tags = f.tags ?? [];
    if (!f.form || f.form === '-' || tags.some((t) => SKIP_FORM_TAGS.has(t))) continue;
    // "(no comparative)", "not comparable": notes from the headword line, not forms.
    if (NOT_A_FORM.test(f.form.trim()) && tags.some((t) => t === 'comparative' || t === 'superlative' || t === 'sometimes' || t === 'usually')) continue;
    // Feminine / masculine counterparts of nouns are separate words (niña, hermana), not forms.
    if (pos === 'noun' && (tags.includes('feminine') || tags.includes('masculine')) && !tags.includes('plural') && tags.length <= 2) continue;
    // Bengali tables carry notes inside the cell ("বইকে / boike (semantically definite)").
    let text = f.form.normalize('NFC');
    const cut = text.search(/[(/,]/);
    if (cut >= 0) text = text.slice(0, cut);
    text = text.trim();
    if (!text || /\s/.test(text)) continue; // periphrastic (multi-word) forms are not single tokens
    if ([...text].length === 1 && /^\p{Script=Latin}$/u.test(text)) continue; // "d", "k": letters, not forms
    const fk = dictKey(lang, text);
    if (!fk || fk === key || !opts.isToken(fk)) continue;
    const prior = tags.includes('alternative') ? headPrior(pos) * 0.5 : cellPrior(pos, tags);
    forms.set(fk, Math.min(0.6, (forms.get(fk) ?? 0) + prior));
    if (f.roman && ROMAN_OK.test(f.roman) && !formRom.has(fk)) formRom.set(fk, f.roman.trim());
  }

  const examples: WikExample[] = [];
  if (lang !== 'zh') {
    for (const s of entry.senses ?? []) {
      for (const ex of s.examples ?? []) {
        const en = (ex.english ?? ex.translation)?.trim();
        const text = ex.text?.trim();
        if (ex.type !== 'example' || !text || !en || text.length > 90 || en.length > 110 || /\n/.test(text)) continue;
        if (text.split(/\s+/).length > 12) continue;
        examples.push({ text: text.normalize('NFC'), en, rom: ex.roman && ROMAN_OK.test(ex.roman.replace(/[,!?¿¡;:"“”]/g, '')) ? ex.roman.trim() : undefined });
        if (examples.length >= 3) break;
      }
      if (examples.length >= 3) break;
    }
  }

  const lemma: Lemma = {
    word, lemma: display, key, pos, rawPos, order, senses,
    rom: lang === 'hi' || lang === 'bn' || lang === 'ar' ? romanOf(entry) : undefined,
    ipa: lang === 'zh' ? undefined : pickIpa(entry, opts.preferRegions ?? []),
    gender: pickGender(pos, senses, entry),
    forms,
    formRom: formRom.size ? formRom : undefined,
    examples,
    closed: CLOSED_POS.has(pos),
    femaleEquivalent: femaleEquivalent || undefined,
    multiword,
    variety: opts.variety,
  };
  // An entry with real senses AND "plural of X" senses is both: the allocation rule decides.
  return { lemma, pointer };
}

/**
 * Words wiktextract sometimes files as a "romanization" although they are labels from the
 * headword line ("دَجَاج or (basilectal) دِجَاج"): never a transliteration.
 */
const LABEL_WORDS = new Set(
  (
    'basilectal acrolectal mesolectal colloquial informal formal dialectal vernacular standard nonstandard classical modern literary poetic ' +
    'archaic obsolete dated rare uncommon common vulgar slang humorous derogatory offensive plural singular dual feminine masculine neuter ' +
    'collective singulative construct definite indefinite also or and usually often sometimes chiefly especially rarely written spoken ' +
    'egyptian levantine gulf hijazi najdi maghrebi moroccan iraqi sudanese yemeni tunisian algerian libyan lebanese syrian palestinian ' +
    'jordanian urdu hindi bengali regional proscribed alternative'
  ).split(' '),
);

/** The entry's transliteration: the first form tagged as one that is not a stray label. */
export function romanOf(entry: KaikkiEntry): string | undefined {
  for (const f of entry.forms ?? []) {
    if (!f.tags?.includes('romanization') || !f.form) continue;
    const r = f.form.trim();
    if (!ROMAN_OK.test(r) || LABEL_WORDS.has(r.toLowerCase())) continue;
    return r.normalize('NFC');
  }
  return undefined;
}

/** Merge a second etymology of the same (lemma, part of speech) into the first. */
export function mergeLemma(into: Lemma, more: Lemma): void {
  into.senses.push(...more.senses);
  for (const [k, p] of more.forms) into.forms.set(k, Math.min(0.6, (into.forms.get(k) ?? 0) + p));
  if (more.formRom) {
    into.formRom ??= new Map();
    for (const [k, r] of more.formRom) if (!into.formRom.has(k)) into.formRom.set(k, r);
  }
  into.rom ??= more.rom;
  into.ipa ??= more.ipa;
  into.gender ??= more.gender;
  into.femaleEquivalent ||= more.femaleEquivalent;
  for (const ex of more.examples) if (into.examples.length < 3) into.examples.push(ex);
}
