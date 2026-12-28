/**
 * One romanisation scheme per language — the one the authored content uses.
 *
 * Wiktionary's romanisations are the raw material; learners must not see the same word
 * romanised two ways, so the generated `rom` is converted to the scheme documented in
 * content/<lang>/README.md:
 *
 *  - Hindi: the authored content uses Wiktionary's scheme → no conversion.
 *  - Mandarin: pinyin with tone marks everywhere → no conversion.
 *  - Bengali: Wiktionary transliterates letters (ś, c / ch, ẏ, o / ō); the authored scheme is by
 *    sound (sh, ch / chh, y, ô / o, ê). The IPA transcription is the best guide to the sound, so a
 *    lemma is romanised from its IPA when it has one, else from Wiktionary's letters with the
 *    ô / o rule of thumb.
 *  - Arabic: Wiktionary writes ʔ ʕ ṯ ḏ ḵ š ḡ; the authored scheme writes ʾ ʿ th dh kh sh gh, drops
 *    word-initial hamza and reads the nisba ending -iyy as -ī.
 *
 * Where the authored content itself romanises a word, that rendering wins (see authoredRomMap).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dictKey } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';

/* ───────────────────────────── Arabic ───────────────────────────── */

const AR_LETTERS: Array<[RegExp, string]> = [
  [/ṯ/g, 'th'], [/ḏ/g, 'dh'], [/ḵ/g, 'kh'], [/š/g, 'sh'], [/ḡ/g, 'gh'], [/ʕ/g, 'ʿ'],
  [/Ṯ/g, 'Th'], [/Ḏ/g, 'Dh'], [/Ḵ/g, 'Kh'], [/Š/g, 'Sh'], [/Ḡ/g, 'Gh'],
];

/** Wiktionary's Arabic romanisation → the authored scheme (MSA and Egyptian alike). */
export function arabicRom(wiktionary: string): string {
  let s = wiktionary.normalize('NFC');
  // t + h, d + h … are two sounds; keep them apart before th, dh … come to mean one.
  s = s.replace(/([tdksg])h/g, '$1-h');
  for (const [from, to] of AR_LETTERS) s = s.replace(from, to);
  // Hamza is not written at the start of a word or straight after a hyphenated prefix or article.
  s = s.replace(/(^|[\s-])ʔ/g, '$1').replace(/ʔ/g, 'ʾ');
  // The nisba ending is read -ī at a pause (ʿarabiyy → ʿarabī); -iyya stays.
  s = s.replace(/iyy(?=$|[\s,.;!?])/g, 'ī');
  return s;
}

/* ───────────────────────────── Hindi ───────────────────────────── */

/** The authored Hindi content uses Wiktionary's scheme, except ज्ञ as it is said: gy. */
export function hindiRom(wiktionary: string): string {
  return wiktionary.normalize('NFC').replace(/jñ/g, 'gy');
}

/* ───────────────────────────── Bengali ───────────────────────────── */

const BN_IPA: Array<[string, string]> = [
  ['t͡ʃʰ', 'chh'], ['tʃʰ', 'chh'], ['t͡ɕʰ', 'chh'], ['t͡ʃ', 'ch'], ['tʃ', 'ch'], ['t͡ɕ', 'ch'], ['d͡ʒʱ', 'Jh'], ['dʒʱ', 'Jh'], ['d͡ʑʱ', 'Jh'],
  ['d͡ʒ', 'J'], ['dʒ', 'J'], ['d͡ʑ', 'J'], ['kʰ', 'kh'], ['ɡʱ', 'gh'], ['gʱ', 'gh'], ['ɡ', 'g'], ['t̪ʰ', 'th'], ['t̪', 't'], ['d̪ʱ', 'dh'], ['d̪', 'd'],
  ['ʈʰ', 'ṭh'], ['ʈ', 'ṭ'], ['ɖʱ', 'ḍh'], ['ɖ', 'ḍ'], ['ɽʱ', 'ṛh'], ['ɽ', 'ṛ'], ['pʰ', 'ph'], ['f', 'ph'], ['ɸ', 'ph'], ['bʱ', 'bh'], ['ŋ', 'ng'],
  ['ʃ', 'sh'], ['ɕ', 'sh'], ['ɾ', 'r'], ['ɹ', 'r'], ['ɦ', 'h'], ['ɔ', 'ô'], ['æ', 'ê'], ['ɛ', 'ê'], ['ɑ', 'a'], ['ä', 'a'], ['o̯', 'o'], ['e̯', 'Y'],
  ['i̯', 'i'], ['u̯', 'u'], ['j', 'Y'], ['w', 'o'], ['z', 'J'], ['ɪ', 'i'], ['ʊ', 'u'],
  ['k', 'k'], ['g', 'g'], ['p', 'p'], ['b', 'b'], ['m', 'm'], ['n', 'n'], ['l', 'l'], ['r', 'r'], ['s', 's'], ['h', 'h'], ['t', 't'], ['d', 'd'],
].map(([from, to]) => [from!.normalize('NFD'), to!] as [string, string]);
const BN_IPA_KEYS = BN_IPA.map(([from]) => from).sort((x, y) => y.length - x.length);
const BN_IPA_MAP = new Map(BN_IPA);

/**
 * A phonemic IPA transcription of a Bengali word → the authored romanisation.
 * Long consonants are written double (the first letter of a digraph is doubled: d̪ʱː → ddh,
 * ʃː → ssh). Following the authored pack, [ɔ] after the first syllable is written o except in
 * final -ôy (সময় shômôy).
 */
export function bengaliRomFromIpa(ipa: string): string | undefined {
  let s = ipa.normalize('NFD').replace(/^[/[]|[/\]]$/g, '');
  if (!s || /[()~, ]/.test(s)) return undefined;
  s = s.replace(/[ˈˌ.‿ˑ]/g, '');
  let out = '';
  for (let i = 0; i < s.length; ) {
    const key = BN_IPA_KEYS.find((k) => s.startsWith(k, i));
    if (key) {
      const rom = BN_IPA_MAP.get(key)!;
      i += key.length;
      if (s[i] === 'ː') {
        out += rom[0] + rom;
        i++;
      } else out += rom;
      continue;
    }
    const ch = s[i]!;
    i++;
    if (ch === 'ː' || /[\u032a\u031a\u032f\u0325\u0361\u02b1\u02b0]/.test(ch)) continue;
    out += ch;
  }
  out = out.normalize('NFC');
  // ô only in the first syllable, and in final -ôy.
  let first = true;
  out = out.replace(/[aeiouôêãĩũẽõ]/g, (v, at: number) => {
    const wasFirst = first;
    first = false;
    if (v !== 'ô' || wasFirst) return v;
    return /^Y$/.test(out.slice(at + 1)) ? 'ô' : 'o';
  });
  out = out.replace(/J/g, 'j').replace(/Y/g, 'y');
  return /^[a-zôêṭḍṛãĩũẽõ]+$/.test(out) ? out : undefined;
}

const VOWELS = 'aeiouôêōāīū';

/**
 * Wiktionary's Bengali transliteration → the authored romanisation. Wiktionary's plain "o" is
 * the inherent vowel, which is said [ɔ] (ô) or [o]: following the pattern the authored pack
 * documents, it is ô in the first syllable unless the next vowel is i or u (করি kori, গরু goru),
 * and o later in the word.
 */
export function bengaliRomFromWiktionary(wiktionary: string): string {
  return wiktionary
    .normalize('NFC')
    .split(/(\s+|-)/)
    .map((word) => (/^\s+$|^-$/.test(word) || !word ? word : bengaliWord(word)))
    .join('');
}

function bengaliWord(input: string): string {
  let s = input;
  // ওয়া: ōẇa / oẇa → oa; the glide ẏ → y
  s = s.replace(/[ōo]ẇ/g, 'O').replace(/ẇ/g, 'o').replace(/ẏ/g, 'y');
  s = s.replace(/[śṣ]/g, 'sh').replace(/Ś/g, 'Sh');
  s = s.replace(/ch/g, 'CHH').replace(/c/g, 'ch').replace(/CHH/g, 'chh');
  s = s.replace(/ţ/g, 'ṭ').replace(/ḑ/g, 'ḍ').replace(/ŗ/g, 'ṛ').replace(/ṅ/g, 'ng').replace(/ñ/g, 'n').replace(/ṇ/g, 'n').replace(/ḥ/g, 'h');
  // ṁ after a vowel is candrabindu: the vowel is nasal (পাঁচ paṁc → pãch)
  s = s.replace(/([aeiou])ṁ/g, (_, v: string) => `${v}\u0303`.normalize('NFC')).replace(/ṁ/g, 'ng').replace(/w/g, 'o');
  s = s.replace(/æ/g, 'ê');
  // Inherent vowel: the first plain o of the word is ô unless i / u follows in the next syllable.
  let seenVowel = false;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === 'o' && !seenVowel) {
      const next = s.slice(i + 1).split('').find((c) => VOWELS.includes(c.toLowerCase()) || c === 'O');
      const final = i === s.length - 1;
      out += !final && next !== 'i' && next !== 'u' && s[i + 1] !== 'i' && s[i + 1] !== 'u' ? 'ô' : 'o';
      seenVowel = true;
      continue;
    }
    if (VOWELS.includes(ch.toLowerCase()) || ch === 'O') seenVowel = true;
    out += ch;
  }
  return out.replace(/O/g, 'o').replace(/ō/g, 'o').replace(/ā/g, 'a').replace(/ī/g, 'i').replace(/ū/g, 'u');
}

/* ───────────────────────────── the authored sample ───────────────────────────── */

const WORD = /[\p{L}\p{M}\u200c\u200d]+(?:[-'’ʼ][\p{L}\p{M}]+)*/gu;

/**
 * Key of a word in the authored sample. Arabic keeps its vowel marks: unvowelled, كَتَبَ "kataba"
 * and كُتُب "kutub" would be one word.
 */
export const authoredKey = (lang: LangCode, word: string): string =>
  lang === 'ar' ? word.normalize('NFC').replace(/[\u0640\u200b-\u200d]/g, '') : dictKey(lang, word);

/**
 * Word → romanisation as the authored content writes it, from every { text, rom } pair in
 * content/<lang>/*.json whose two sides have the same number of words. A word romanised in
 * more than one way keeps its most frequent rendering.
 */
export function authoredRomMap(lang: LangCode, contentDir: string): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  const dir = join(contentDir, lang);
  if (!existsSync(dir)) return new Map();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const text = typeof o.text === 'string' ? o.text : typeof o.term === 'string' ? o.term : undefined;
    if (text && typeof o.rom === 'string' && (lang !== 'ar' || o.variety === undefined || o.variety === 'msa')) {
      const a = text.match(WORD) ?? [];
      const b = o.rom.match(WORD) ?? [];
      if (a.length === b.length) {
        const last = a.length - 1;
        a.forEach((word, i) => {
          // Sentence-internal Arabic words carry case endings; only pausal (final) words are citation forms.
          if (lang === 'ar' && i !== last) return;
          const key = authoredKey(lang, word);
          const cited = b[i]!.normalize('NFC').toLowerCase();
          let m = votes.get(key);
          if (!m) votes.set(key, (m = new Map()));
          m.set(cited, (m.get(cited) ?? 0) + 1);
        });
      }
    }
    Object.values(o).forEach(visit);
  };
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      visit(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    } catch {
      // content teams are still writing: an unparsable file is simply not part of the sample
    }
  }
  const out = new Map<string, string>();
  for (const [key, m] of votes) out.set(key, [...m].sort((x, y) => y[1] - x[1])[0]![0]);
  return out;
}

export interface Romanizer {
  /** Romanise one lemma (uses the authored rendering when the content has the word). */
  lemma(word: string, wiktionaryRom: string | undefined, ipa?: string): string | undefined;
  /** Convert a romanised form or sentence that came from Wiktionary. */
  text(wiktionaryRom: string): string;
  /** The authored rendering of a single word, if the content has it. */
  authored(word: string): string | undefined;
}

export function makeRomanizer(lang: LangCode, contentDir: string): Romanizer {
  const authored = lang === 'bn' || lang === 'ar' || lang === 'hi' ? authoredRomMap(lang, contentDir) : new Map<string, string>();
  const text = (rom: string) =>
    lang === 'ar' ? arabicRom(rom) : lang === 'bn' ? bengaliRomFromWiktionary(rom) : lang === 'hi' ? hindiRom(rom) : rom;
  return {
    text,
    authored: (word) => authored.get(authoredKey(lang, word)),
    lemma(word, rom, ipa) {
      const fromContent = /\s/.test(word) ? undefined : authored.get(authoredKey(lang, word));
      if (fromContent) return fromContent;
      if (lang === 'bn') return (ipa && !/\s/.test(word) && bengaliRomFromIpa(ipa)) || (rom ? text(rom) : undefined);
      return rom ? text(rom) : undefined;
    },
  };
}
