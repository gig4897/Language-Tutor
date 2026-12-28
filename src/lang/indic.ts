/**
 * Fallback romanisation for Hindi (Devanagari), used only when the lexicon and the dictionary
 * have no `rom` for a surface form (inflected forms, names, words outside the packs). Bengali
 * has its own module (bengali.ts); `transliterateWord` dispatches to it.
 *
 * It is a small table-driven transliterator, synchronous and a few kB, that applies
 * inherent-vowel deletion on the syllable structure. The scheme is the one the authored content
 * and the packs use (content/hi/README.md): English Wiktionary's — ā ī ū, ṭ ḍ ṇ, ś ṣ, ṛ for ड़,
 * ŕ for ऋ, ḥ for visarga, gy for ज्ञ, nasal vowels with a tilde — with anusvāra and chandrabindu
 * resolved by context and schwa deletion applied: a → ∅ / VC_CV right to left, plus the
 * word-final schwa (kept in satya, mitra, priya). Morpheme boundaries are not known, so a few
 * compounds come out wrong (असफल → asphal for asaphal).
 */
import type { LangCode } from '@/contracts/languages';
import { transliterateBengaliWord, type BengaliHint } from './bengali';

interface Phone {
  text: string;
  vowel: boolean;
  /** An unwritten inherent vowel — the only kind that can be deleted. */
  schwa: boolean;
  nasal?: boolean;
  deleted?: boolean;
}

interface Table {
  consonants: Record<string, string>;
  nuktaForms: Record<string, string>;
  vowels: Record<string, string>;
  signs: Record<string, string>;
  nukta: string;
  virama: string;
  anusvara: string;
  chandrabindu: string;
  visarga: string;
  inherent: string;
  /** Nasal a following stop assimilates the anusvara to. */
  nasalBefore: Record<string, string>;
  /** Anusvara before a non-stop, and at the end of a word (`null` = nasalise the vowel). */
  nasalElsewhere: string;
  nasalFinal: string | null;
  run: RegExp;
}

function vargaNasals(rows: Array<[letters: string, nasal: string]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [letters, nasal] of rows) for (const ch of Array.from(letters)) out[ch] = nasal;
  return out;
}

const HI: Table = {
  consonants: {
    क: 'k',
    ख: 'kh',
    ग: 'g',
    घ: 'gh',
    ङ: 'ṅ',
    च: 'c',
    छ: 'ch',
    ज: 'j',
    झ: 'jh',
    ञ: 'ñ',
    ट: 'ṭ',
    ठ: 'ṭh',
    ड: 'ḍ',
    ढ: 'ḍh',
    ण: 'ṇ',
    त: 't',
    थ: 'th',
    द: 'd',
    ध: 'dh',
    न: 'n',
    प: 'p',
    फ: 'ph',
    ब: 'b',
    भ: 'bh',
    म: 'm',
    य: 'y',
    र: 'r',
    ल: 'l',
    व: 'v',
    श: 'ś',
    ष: 'ṣ',
    स: 's',
    ह: 'h',
    ळ: 'ḷ',
  },
  nuktaForms: { क: 'q', ख: 'x', ग: 'ġ', ज: 'z', फ: 'f', ड: 'ṛ', ढ: 'ṛh' },
  vowels: {
    अ: 'a',
    आ: 'ā',
    इ: 'i',
    ई: 'ī',
    उ: 'u',
    ऊ: 'ū',
    ऋ: 'ŕ',
    ए: 'e',
    ऐ: 'ai',
    ओ: 'o',
    औ: 'au',
    ऑ: 'ŏ',
    ऍ: 'ĕ',
  },
  signs: {
    'ा': 'ā',
    'ि': 'i',
    'ी': 'ī',
    'ु': 'u',
    'ू': 'ū',
    'ृ': 'ŕ',
    'े': 'e',
    'ै': 'ai',
    'ो': 'o',
    'ौ': 'au',
    'ॉ': 'ŏ',
    'ॅ': 'ĕ',
  },
  nukta: '\u093C',
  virama: '\u094D',
  anusvara: '\u0902',
  chandrabindu: '\u0901',
  visarga: '\u0903',
  inherent: 'a',
  nasalBefore: vargaNasals([
    ['कखगघ', 'ṅ'],
    ['चछजझ', 'ñ'],
    ['टठडढ', 'ṇ'],
    ['तथदध', 'n'],
    ['पफबभ', 'm'],
  ]),
  nasalElsewhere: 'n',
  nasalFinal: null,
  run: /[\u0900-\u0963\u0971-\u097F]+/g,
};

const HI_VOICED_STOPS = new Set(Array.from('गघजझडढदधबभ'));
/** Vowels after which anusvāra is a nasal consonant whatever follows (हिंदी hindī, शांत śānt). */
const HI_CONSONANTAL_AFTER = new Set(['a', 'i', 'u', 'ā']);
const BENGALI_RUN = /[\u0980-\u09E3\u09F0-\u09FF]+/g;

function parseWord(word: string): Phone[] {
  const table = HI;
  const chars = Array.from(word.normalize('NFC'));
  const phones: Phone[] = [];
  let i = 0;

  const nasaliseVowel = () => {
    const last = phones[phones.length - 1];
    if (last?.vowel) {
      last.nasal = true;
      last.schwa = false;
    }
  };
  const consonant = (text: string) => phones.push({ text, vowel: false, schwa: false });
  const nasalise = () => {
    for (;;) {
      const ch = chars[i];
      if (ch !== table.chandrabindu && ch !== table.anusvara) return;
      const next = chars[i + 1];
      const last = phones[phones.length - 1];
      // क़ ज़ फ़ ड़ … are not stops: no nasal of their own class goes before them (मंज़ूर manzūr).
      const dotted = chars[i + 2] === table.nukta;
      const stop = next !== undefined && !dotted ? table.nasalBefore[next] : undefined;
      const isFinal =
        next === undefined ||
        (table.consonants[next] === undefined && table.vowels[next] === undefined);
      // A nasal vowel grows a nasal consonant before a voiced stop (चाँदी cāndī, महँगा mahaṅgā).
      // Anusvāra after a short vowel or ā is always a consonant (अंत ant, शांत śānt); after the
      // other long vowels only before a voiced stop (नींद nīnd) — before a voiceless sound it
      // nasalises the vowel (फेंकना phẽknā).
      const voiced = next !== undefined && HI_VOICED_STOPS.has(next);
      const consonantal = !!last?.vowel && HI_CONSONANTAL_AFTER.has(last.text);
      if (ch === table.chandrabindu) {
        if (stop && voiced) consonant(stop);
        else nasaliseVowel();
      } else if (isFinal) {
        if (last?.schwa)
          consonant('m'); // स्वयं svayam
        else nasaliseVowel();
      } else if (stop) {
        if (consonantal || voiced) consonant(stop);
        else nasaliseVowel();
      } else if (next === 'ह') {
        if (last?.schwa)
          nasaliseVowel(); // संहार sãhār
        else consonant('ṅ'); // सिंह siṅh
      } else if (!consonantal && (dotted || next === 'न' || next === 'म'))
        nasaliseVowel(); // मैंने ma͠ine, मेंड़ mẽṛ
      else consonant(next === 'श' || next === 'ष' ? 'ñ' : next === 'व' ? 'm' : 'n');
      i++;
    }
  };

  while (i < chars.length) {
    const ch = chars[i] as string;
    const base = table.consonants[ch];
    if (base !== undefined) {
      let rom = base;
      i++;
      if (chars[i] === table.nukta) {
        rom = table.nuktaForms[ch] ?? rom;
        i++;
      } else if (ch === 'ज' && chars[i] === table.virama && chars[i + 1] === 'ञ') {
        rom = 'gy'; // ज्ञ as it is said in Hindi
        i += 2;
      }
      consonant(rom);
      if (chars[i] === table.virama) {
        i++;
        continue;
      }
      const next = chars[i];
      const sign = next !== undefined ? table.signs[next] : undefined;
      if (sign !== undefined) {
        phones.push({ text: sign, vowel: true, schwa: false });
        i++;
      } else phones.push({ text: table.inherent, vowel: true, schwa: true });
      nasalise();
      continue;
    }
    const vowel = table.vowels[ch];
    if (vowel !== undefined) {
      phones.push({ text: vowel, vowel: true, schwa: false });
      i++;
      nasalise();
    } else if (ch === table.visarga) {
      consonant('ḥ');
      i++;
    } else if (ch === table.anusvara || ch === table.chandrabindu) nasalise();
    else i++; // ZWJ, avagraha, stray signs
  }
  return phones;
}

const HI_LEFT_OK = new Set(['r', 'l', 'n', 'ṇ', 'm', 'ṅ', 'ñ']);
const HI_SONORANTS = new Set(['r', 'l', 'v', 'n', 'ṇ', 'm']);
const HI_NOT_OBSTRUENT = new Set(['r', 'l', 'v', 'n', 'ṇ', 'm', 'ṅ', 'ñ', 'y', 'h']);

/**
 * The word-final schwa survives where dropping it would leave a cluster Hindi does not end
 * words with: any consonant + y (satya), an obstruent + r/l/v/n/m (mitra, lagna, bhasma — but
 * dharm, garv), and in the learned ending ‑iya / ‑īya (priya, rāṣṭrīya).
 */
function keepsFinalSchwa(phones: Phone[], cluster: number): boolean {
  const last = phones[phones.length - 2];
  const previous = phones[phones.length - 3];
  if (!last || !previous) return false;
  if (cluster < 2) return last.text === 'y' && (previous.text === 'i' || previous.text === 'ī');
  if (last.text === 'y') return true;
  return HI_SONORANTS.has(last.text) && !HI_NOT_OBSTRUENT.has(previous.text);
}

/** Delete the inherent vowels that are written but not pronounced. */
function deleteSchwas(phones: Phone[]): void {
  const live = (p: Phone | undefined): p is Phone => !!p && !p.deleted;
  const last = phones[phones.length - 1];
  if (last?.schwa && phones.some((p) => p.vowel && p !== last)) {
    let cluster = 0;
    for (let j = phones.length - 2; j >= 0 && !(phones[j] as Phone).vowel; j--) cluster++;
    if (!keepsFinalSchwa(phones, cluster)) last.deleted = true;
  }
  // a → ∅ / V C _ C V, right to left; the vowel to the right must itself survive.
  for (let j = phones.length - 2; j >= 2; j--) {
    const p = phones[j] as Phone;
    if (!p.schwa || p.deleted) continue;
    const c1 = phones[j - 1];
    const v1 = phones[j - 2];
    const c2 = phones[j + 1];
    const v2 = phones[j + 2];
    const single = (c: Phone | undefined): c is Phone => !!c && !c.vowel;
    const strict = single(c1) && !!v1?.vowel && live(v1);
    // Also after a nasal or liquid + consonant: जंगली jaṅglī, कर्मचारी karmcārī.
    const v0 = phones[j - 3];
    const afterSonorant =
      single(c1) &&
      !!v1 &&
      !v1.vowel &&
      HI_LEFT_OK.has(v1.text) &&
      v1.text !== c1.text &&
      !!v0?.vowel &&
      live(v0);
    if ((strict || afterSonorant) && single(c2) && v2?.vowel && live(v2)) p.deleted = true;
  }
}

function render(phones: Phone[]): string {
  let out = '';
  for (const p of phones) {
    if (p.deleted) continue;
    if (!p.nasal) out += p.text;
    else if (p.text.length === 2)
      out += `${p.text[0]}\u0360${p.text[1]}`; // a͠i, a͠u
    else out += `${p.text}\u0303`;
  }
  return out.normalize('NFC');
}

export type TransliterationHint = BengaliHint;

/**
 * Romanise one word written in the language's script. For Bengali the result is an
 * approximation (see bengali.ts), and `hint.verb` says the word is an inflected verb form.
 */
export function transliterateWord(
  lang: 'hi' | 'bn',
  word: string,
  hint?: TransliterationHint,
): string {
  if (lang === 'bn') return transliterateBengaliWord(word, hint);
  const phones = parseWord(word);
  deleteSchwas(phones);
  return render(phones);
}

/** Romanise every Devanagari / Bengali run in `text`, leaving everything else as it is. */
export function transliterateIndic(lang: LangCode, text: string): string {
  if (lang !== 'hi' && lang !== 'bn') return text;
  const run = lang === 'hi' ? HI.run : BENGALI_RUN;
  return text.normalize('NFC').replace(run, (word) => transliterateWord(lang, word));
}
