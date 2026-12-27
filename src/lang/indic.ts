/**
 * Fallback romanisation for Devanagari (Hindi) and Bengali, used only when the lexicon has no
 * `rom` for a surface form (inflected forms, names, words outside the core lexicon).
 *
 * It is a small table-driven transliterator, written here rather than delegated to a library so
 * that it is synchronous, a few kB, and can apply inherent-vowel deletion on the syllable
 * structure instead of on an already flattened string:
 *
 * Both follow the romanisation English Wiktionary uses, because that is what the packs carry
 * in `rom` — a sentence then reads the same whether a word came from the lexicon or from here.
 *
 *  - Hindi: ā ī ū, ṭ ḍ ṇ, ś ṣ, ṛ for ड़, ŕ for ऋ, nasal vowels with a tilde; anusvara and
 *    chandrabindu resolved by context; and the usual schwa-deletion heuristic — a → ∅ / VC_CV
 *    applied right to left, plus the word-final schwa (kept in satya, mitra, kṣatriya). It
 *    agrees with Wiktionary's own romanisation on about 93 % of 30,000 headwords. Morpheme
 *    boundaries are not known, so compounds like असफल come out as "asphal".
 *  - Bengali: inherent vowel "o", ō for ও, ś for শ/ষ/স, ẏ for য়, with the common
 *    ya-/ba-/ma-phala rules. Bengali spelling is far from phonemic and which inherent vowels
 *    are silent is partly lexical; about 80 % of the pack's headwords come out identically.
 */
import type { LangCode } from '@/contracts/languages';

interface Phone {
  text: string;
  vowel: boolean;
  /** An unwritten inherent vowel — the only kind that can be deleted. */
  schwa: boolean;
  nasal?: boolean;
  /** A doubled consonant or fused conjunct: counts as a cluster. */
  heavy?: boolean;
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

const BN: Table = {
  consonants: {
    ক: 'k',
    খ: 'kh',
    গ: 'g',
    ঘ: 'gh',
    ঙ: 'ṅ',
    চ: 'c',
    ছ: 'ch',
    জ: 'j',
    ঝ: 'jh',
    ঞ: 'n',
    ট: 'ṭ',
    ঠ: 'ṭh',
    ড: 'ḍ',
    ঢ: 'ḍh',
    ণ: 'n',
    ত: 't',
    থ: 'th',
    দ: 'd',
    ধ: 'dh',
    ন: 'n',
    প: 'p',
    ফ: 'ph',
    ব: 'b',
    ভ: 'bh',
    ম: 'm',
    য: 'j',
    র: 'r',
    ল: 'l',
    শ: 'ś',
    ষ: 'ś',
    স: 'ś',
    হ: 'h',
    ৎ: 't',
    ৰ: 'r',
    ৱ: 'w',
  },
  nuktaForms: { ড: 'ṛ', ঢ: 'ṛh', য: 'ẏ' },
  vowels: {
    অ: 'o',
    আ: 'a',
    ই: 'i',
    ঈ: 'i',
    উ: 'u',
    ঊ: 'u',
    ঋ: 'ri',
    এ: 'e',
    ঐ: 'ōi',
    ও: 'ō',
    ঔ: 'ōu',
  },
  signs: {
    'া': 'a',
    'ি': 'i',
    'ী': 'i',
    'ু': 'u',
    'ূ': 'u',
    'ৃ': 'ri',
    'ে': 'e',
    'ৈ': 'ōi',
    'ো': 'ō',
    'ৌ': 'ōu',
  },
  nukta: '\u09BC',
  virama: '\u09CD',
  anusvara: '\u0982',
  chandrabindu: '\u0981',
  visarga: '\u0983',
  inherent: 'o',
  nasalBefore: {},
  nasalElsewhere: 'ṅ',
  nasalFinal: 'ṅ',
  run: /[\u0980-\u09E3\u09F0-\u09FF]+/g,
};

/** kh → kkh, ch → cch, t → tt. */
function geminate(rom: string): string {
  return rom.length > 1 && rom.endsWith('h') ? rom[0] + rom : rom + rom;
}

const HI_VOICED_STOPS = new Set(Array.from('गघजझडढदधबभ'));
const HI_SHORT_VOWELS = new Set(['a', 'i', 'u']);
const BN_MA_PHALA_SOUNDED = new Set(['গ', 'ঙ', 'ট', 'ণ', 'ন', 'ম', 'ল']);
const BN_S_CLUSTERS = new Set(['ক', 'খ', 'ত', 'থ', 'ন', 'প', 'ফ', 'র', 'ল', 'ট']);

function parseWord(word: string, table: Table, lang: 'hi' | 'bn'): Phone[] {
  const chars = Array.from(word.normalize('NFC'));
  const phones: Phone[] = [];
  const hasVowel = () => phones.some((p) => p.vowel);
  let i = 0;
  let afterVirama = false;
  let previousConsonant = '';

  const nasaliseVowel = () => {
    const last = phones[phones.length - 1];
    if (last?.vowel) {
      last.nasal = true;
      last.schwa = false;
    }
  };
  const nasalise = () => {
    for (;;) {
      const ch = chars[i];
      if (ch !== table.chandrabindu && ch !== table.anusvara) return;
      const next = chars[i + 1];
      const last = phones[phones.length - 1];
      const stop = next !== undefined ? table.nasalBefore[next] : undefined;
      const isFinal =
        next === undefined ||
        (table.consonants[next] === undefined && table.vowels[next] === undefined);
      if (lang === 'hi') {
        // A nasal vowel grows a nasal consonant before a voiced stop (चाँद cānd, महँगा mahaṅgā);
        // after a short vowel anusvara is always a consonant (अंत ant), after a long one only
        // before a voiced stop (गांधी gāndhī) — before a voiceless one it nasalises (ऊंट ū̃ṭ).
        const voiced = next !== undefined && HI_VOICED_STOPS.has(next);
        const short = !!last?.vowel && HI_SHORT_VOWELS.has(last.text);
        if (ch === table.chandrabindu) {
          if (stop && voiced) phones.push({ text: stop, vowel: false, schwa: false });
          else nasaliseVowel();
        } else if (isFinal) {
          if (last?.schwa)
            phones.push({ text: 'm', vowel: false, schwa: false }); // स्वयं svayam
          else nasaliseVowel();
        } else if (stop) {
          if (short || voiced) phones.push({ text: stop, vowel: false, schwa: false });
          else nasaliseVowel();
        } else if (next === 'ह' || (!short && (next === 'न' || next === 'म')))
          nasaliseVowel(); // मुंह mũh, मैंने ma͠ine
        else
          phones.push({
            text: next === 'श' || next === 'ष' ? 'ñ' : next === 'व' ? 'm' : 'n',
            vowel: false,
            schwa: false,
          });
      } else if (ch === table.chandrabindu) nasaliseVowel();
      else
        phones.push({
          text: isFinal
            ? (table.nasalFinal ?? table.nasalElsewhere)
            : (stop ?? table.nasalElsewhere),
          vowel: false,
          schwa: false,
        });
      i++;
    }
  };

  while (i < chars.length) {
    const ch = chars[i] as string;
    const base = table.consonants[ch];
    if (base !== undefined) {
      let rom: string | null = base;
      i++;
      if (chars[i] === table.nukta) {
        rom = table.nuktaForms[ch] ?? rom;
        i++;
      } else if (chars[i] === table.virama) {
        // Conjuncts that are not read letter by letter.
        const second = chars[i + 1];
        if (lang === 'bn' && ch === 'ক' && second === 'ষ') {
          rom = hasVowel() ? 'kkh' : 'kh';
          i += 2;
        } else if (lang === 'bn' && ch === 'জ' && second === 'ঞ') {
          rom = hasVowel() ? 'gg' : 'g';
          i += 2;
        } else if (
          lang === 'bn' &&
          ch === 'স' &&
          second !== undefined &&
          BN_S_CLUSTERS.has(second)
        ) {
          rom = 's'; // স is ś on its own but s in স্ত, স্থ, স্ন, স্প …
        }
      }
      if (
        lang === 'bn' &&
        rom === 'ẏ' &&
        chars[i] === 'া' &&
        phones[phones.length - 1]?.text === 'ō'
      )
        rom = 'ẇ'; // ‑ওয়া
      if (lang === 'bn' && afterVirama && rom === base && previousConsonant !== 'র') {
        const last = phones[phones.length - 1];
        const medial = hasVowel() && !!last && !last.vowel;
        const double = () => {
          if (medial && last && !last.heavy) {
            last.text = geminate(last.text);
            last.heavy = true;
          }
        };
        if (ch === 'য') {
          // ya-phala: doubles the consonant inside a word, a glide at the start.
          if (medial) {
            double();
            rom = null;
          } else rom = 'y';
        } else if (ch === 'ব' && previousConsonant !== 'ম' && previousConsonant !== 'ব') {
          double();
          rom = null; // ba-phala is silent
        } else if (ch === 'ম' && !BN_MA_PHALA_SOUNDED.has(previousConsonant)) {
          double();
          rom = null;
        }
      }
      if (rom !== null)
        phones.push({
          text: rom,
          vowel: false,
          schwa: false,
          heavy: rom === 'kkh' || rom === 'gg',
        });
      previousConsonant = ch;
      if (chars[i] === table.virama) {
        afterVirama = true;
        i++;
        continue;
      }
      afterVirama = false;
      const next = chars[i];
      const sign = next !== undefined ? table.signs[next] : undefined;
      if (sign !== undefined) {
        phones.push({ text: sign, vowel: true, schwa: false });
        i++;
      } else phones.push({ text: table.inherent, vowel: true, schwa: true });
      nasalise();
      continue;
    }
    afterVirama = false;
    const vowel = table.vowels[ch];
    if (vowel !== undefined) {
      phones.push({ text: vowel, vowel: true, schwa: false });
      i++;
      nasalise();
    } else if (ch === table.visarga) {
      phones.push({ text: 'h', vowel: false, schwa: false });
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
 * dharm, garv), j + ñ (‑jña), and in the learned ending ‑iya / ‑īya (kṣatriya, rāṣṭrīya).
 */
function keepsFinalSchwaHindi(phones: Phone[], cluster: number): boolean {
  const last = phones[phones.length - 2];
  const previous = phones[phones.length - 3];
  if (!last || !previous) return false;
  if (cluster < 2) return last.text === 'y' && (previous.text === 'i' || previous.text === 'ī');
  if (last.text === 'y') return true;
  if (last.text === 'ñ') return previous.text === 'j';
  return HI_SONORANTS.has(last.text) && !HI_NOT_OBSTRUENT.has(previous.text);
}

/** Delete the inherent vowels that are written but not pronounced. */
function deleteSchwas(phones: Phone[], lang: 'hi' | 'bn'): void {
  const live = (p: Phone | undefined): p is Phone => !!p && !p.deleted;
  const last = phones[phones.length - 1];
  if (last?.schwa && phones.some((p) => p.vowel && p !== last)) {
    let cluster = 0;
    for (let j = phones.length - 2; j >= 0 && !(phones[j] as Phone).vowel; j--)
      cluster += (phones[j] as Phone).heavy ? 2 : 1;
    const before = phones[phones.length - 2];
    const vowelBefore = phones[phones.length - 3];
    const keep =
      lang === 'bn'
        ? // গল্প golpo, দেহ deho, and the adjective endings ‑ito / ‑iẏo (আনন্দিত, জনপ্রিয়)
          cluster >= 2 ||
          before?.text === 'h' ||
          ((before?.text === 't' || before?.text === 'ẏ') &&
            vowelBefore?.text === 'i' &&
            phones.length > 4)
        : keepsFinalSchwaHindi(phones, cluster);
    if (!keep) last.deleted = true;
  }
  // a → ∅ / V C _ C V, right to left; the vowel to the right must itself survive.
  for (let j = phones.length - 2; j >= 2; j--) {
    const p = phones[j] as Phone;
    if (!p.schwa || p.deleted) continue;
    const c1 = phones[j - 1];
    const v1 = phones[j - 2];
    const c2 = phones[j + 1];
    const v2 = phones[j + 2];
    const single = (c: Phone | undefined): c is Phone => !!c && !c.vowel && !c.heavy;
    const strict = single(c1) && !!v1?.vowel && live(v1);
    // Hindi also drops it after a nasal or liquid + consonant: जंगली jaṅglī, कर्मचारी karmcārī.
    const v0 = phones[j - 3];
    const afterSonorant =
      lang === 'hi' &&
      single(c1) &&
      !!v1 &&
      !v1.vowel &&
      !v1.heavy &&
      HI_LEFT_OK.has(v1.text) &&
      v1.text !== c1.text &&
      !!v0?.vowel &&
      live(v0);
    const leftOk = strict || afterSonorant;
    if (leftOk && single(c2) && v2?.vowel && live(v2)) p.deleted = true;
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

/** Romanise one word written in the language's script. */
export function transliterateWord(lang: 'hi' | 'bn', word: string): string {
  const phones = parseWord(word, lang === 'hi' ? HI : BN, lang);
  deleteSchwas(phones, lang);
  return render(phones);
}

/** Romanise every Devanagari / Bengali run in `text`, leaving everything else as it is. */
export function transliterateIndic(lang: LangCode, text: string): string {
  if (lang !== 'hi' && lang !== 'bn') return text;
  const table = lang === 'hi' ? HI : BN;
  return text.normalize('NFC').replace(table.run, (word) => transliterateWord(lang, word));
}
