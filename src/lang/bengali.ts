/**
 * Fallback romanisation for Bengali, in the pronunciation-based scheme of the authored content
 * (content/bn/README.md): ô / o, ê, sh, chh, ṭ ḍ ṛ, ng, with conjuncts written as they sound.
 *
 * Bengali spelling does not show which inherent vowels are silent, whether one is ô or o, or
 * whether এ is e or ê; a good part of that is lexical, and loanwords keep an s that native words
 * do not have. The rules here are the regular part. The lexicon and the dictionary carry the
 * vetted romanisation of the words they list, and callers should always prefer those: this is
 * an approximation for the forms they do not list, right for roughly four words in five.
 */

const CONSONANTS: Record<string, string> = {
  ক: 'k',
  খ: 'kh',
  গ: 'g',
  ঘ: 'gh',
  ঙ: 'ng',
  চ: 'ch',
  ছ: 'chh',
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
  শ: 'sh',
  ষ: 'sh',
  স: 'sh',
  হ: 'h',
  ৎ: 't',
  '\u09DC': 'ṛ',
  '\u09DD': 'ṛh',
  '\u09DF': 'y',
  ৰ: 'r',
  ৱ: 'w',
};
const SIGNS: Record<string, string> = {
  'া': 'a',
  'ি': 'i',
  'ী': 'i',
  'ু': 'u',
  'ূ': 'u',
  'ৃ': 'ri',
  'ে': 'e',
  'ৈ': 'oi',
  'ো': 'o',
  'ৌ': 'ou',
};
const VOWELS: Record<string, string> = {
  আ: 'a',
  ই: 'i',
  ঈ: 'i',
  উ: 'u',
  ঊ: 'u',
  ঋ: 'ri',
  এ: 'e',
  ঐ: 'oi',
  ও: 'o',
  ঔ: 'ou',
};
const VIRAMA = '\u09CD';
const ANUSVARA = '\u0982';
const VISARGA = '\u0983';
const CHANDRABINDU = '\u0981';
const YA = 'য';
const YYA = '\u09DF';

/** স is s, not sh, before these in a conjunct (স্ত স্থ স্ন স্প স্ক স্ট …). */
const S_BEFORE = new Set(['ক', 'খ', 'ত', 'থ', 'ন', 'প', 'ফ', 'ট', 'ল', 'র']);
/** ma-phala is sounded after these; elsewhere it doubles the consonant before it. */
const M_SOUNDED_AFTER = new Set(['গ', 'ঙ', 'ট', 'ণ', 'ন', 'ম', 'ল', 'র']);
/** Verb endings whose final inherent vowel is pronounced: করল korlo, করত korto, করব korbo, করছ korchho. */
const VERB_FINALS = new Set(['ল', 'ত', 'ব', 'ছ']);
/**
 * Endings before which a noun keeps the silent vowel of its last consonant: নামটা namṭa,
 * মানুষকে manushke, একজন êkjon.
 */
const NOUN_SUFFIXES = new Set(
  [
    'টা',
    'টি',
    'টার',
    'টির',
    'টাকে',
    'টিকে',
    'টাতে',
    'টিতে',
    'টাও',
    'টিও',
    'কে',
    'রা',
    'দের',
    'গুলো',
    'গুলি',
    'জন',
    'খানা',
  ].map((s) => s.normalize('NFC')),
);
const LOAN_FINALS = new Set(
  ['ন্ট', 'ন্ড', 'স্ট', 'র্ট', 'র্ড', 'ল্ড', 'ক্স'].map((s) => s.normalize('NFC').replace(/\u09CD/g, '')),
);
/** এ said ê: the এ- / কে- / যে- / তে- words of manner, time and quantity, and a few common verbs. */
const OPEN_E = /^(?:এখন|এমন|এত|কেন|কেমন|যেন|যেমন|তেমন|(?:দেখ|খেল|ফেল|মেল|বেচ|ঠেল)(?:া|ান|ানো|ার)$)/;

export interface BengaliHint {
  /** The word is an inflected verb form (changes which inherent vowels are heard). */
  verb?: boolean;
}

interface Unit {
  /** The consonants of the onset, in writing order (several = a conjunct). */
  cons: string[];
  /** A written vowel (already romanised), or null for the inherent vowel. */
  vowel: string | null;
  /** Written with a hasanta, or ৎ: there is no vowel at all. */
  bare: boolean;
  nasal: boolean;
  anusvara: boolean;
  visarga: boolean;
  /** The letters this unit was read from. */
  src: string;
  onset: string;
  heavy: boolean;
  yaPhala: boolean;
  raPhala: boolean;
  /** The inherent vowel is written but not said. */
  silent: boolean;
}

function parse(text: string): Unit[] {
  const chars = Array.from(text);
  const units: Unit[] = [];
  const unit = (cons: string[], vowel: string | null, from: number): Unit => {
    const u: Unit = {
      cons,
      vowel,
      bare: false,
      nasal: false,
      anusvara: false,
      visarga: false,
      src: '',
      onset: '',
      heavy: false,
      yaPhala: false,
      raPhala: false,
      silent: false,
    };
    units.push(u);
    starts.push(from);
    return u;
  };
  const starts: number[] = [];
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i] as string;
    const at = i;
    if (CONSONANTS[ch] !== undefined) {
      const cons = [ch];
      i++;
      while (
        chars[i] === VIRAMA &&
        chars[i + 1] !== undefined &&
        CONSONANTS[chars[i + 1] as string] !== undefined
      ) {
        cons.push(chars[i + 1] as string);
        i += 2;
      }
      const u = unit(cons, null, at);
      if (ch === 'ৎ') u.bare = true;
      const sign = chars[i] !== undefined ? SIGNS[chars[i] as string] : undefined;
      if (sign !== undefined) {
        u.vowel = sign;
        i++;
      } else if (chars[i] === VIRAMA) {
        u.bare = true;
        i++;
      }
    } else if (ch === 'অ' || ch === 'এ') {
      i++;
      // অ্যা / এ্যা is one vowel, ê
      if (chars[i] === VIRAMA && chars[i + 1] === YA) {
        i += 2;
        if (chars[i] === 'া') i++;
        unit([], 'ê', at);
      } else unit([], ch === 'অ' ? null : 'e', at);
    } else if (VOWELS[ch] !== undefined) {
      i++;
      unit([], VOWELS[ch] as string, at);
    } else {
      const last = units[units.length - 1];
      if (last) {
        if (ch === CHANDRABINDU) last.nasal = true;
        else if (ch === ANUSVARA) last.anusvara = true;
        else if (ch === VISARGA) last.visarga = true;
      }
      i++; // stray signs, avagraha
    }
  }
  units.forEach((u, k) => {
    u.src = chars.slice(starts[k], starts[k + 1] ?? chars.length).join('');
  });
  return units;
}

/** kh → kkh, sh → ssh, t → tt. */
function double(rom: string): string {
  return rom.length > 1 && rom.endsWith('h') ? rom[0] + rom : rom + rom;
}

/** Read a conjunct as it sounds. `medial` = an open syllable has already been said before it. */
function readOnset(u: Unit, medial: boolean, doubledByVisarga: boolean): void {
  const cons = u.cons;
  const parts: string[] = [];
  let k = 0;
  while (k < cons.length) {
    const c = cons[k] as string;
    const next = cons[k + 1];
    const prev = cons[k - 1];
    if (c === 'ক' && next === 'ষ') {
      parts.push(medial ? 'kkh' : 'kh');
      if (medial) u.heavy = true;
      k += 2;
      continue;
    }
    if (c === 'জ' && next === 'ঞ') {
      parts.push(medial ? 'gg' : 'g');
      if (medial) u.heavy = true;
      k += 2;
      continue;
    }
    if (c === 'হ' && next !== undefined && k === 0) {
      const swapped =
        next === 'ন' || next === 'ণ'
          ? 'nh'
          : next === 'ম'
            ? 'mh'
            : next === 'ল'
              ? 'lh'
              : next === YA && medial
                ? 'jjh'
                : undefined;
      if (swapped) {
        parts.push(swapped);
        u.heavy = true;
        if (next === YA) u.yaPhala = true;
        k += 2;
        continue;
      }
    }
    if (k > 0 && k === cons.length - 1 && (c === YA || c === 'ব' || c === 'ম')) {
      // The phalas: written under the consonant, heard as a doubling of it (or not at all).
      const sounded =
        c === YA
          ? prev === 'র'
          : c === 'ব'
            ? prev === 'ম' || prev === 'র' || prev === 'ল'
            : M_SOUNDED_AFTER.has(prev as string);
      if (!sounded) {
        if (c === YA) u.yaPhala = true;
        if (medial && parts.length === 1 && !u.heavy) {
          parts[0] = double(parts[0] as string);
          u.heavy = true;
        }
        k++;
        continue;
      }
    }
    if (c === 'র' && k > 0) u.raPhala = true;
    if (
      (c === 'স' && next !== undefined && S_BEFORE.has(next)) ||
      (c === 'শ' && (next === 'র' || next === 'ল'))
    )
      parts.push('s');
    else parts.push(CONSONANTS[c] as string);
    k++;
  }
  if (doubledByVisarga && parts.length && !u.heavy) parts[0] = double(parts[0] as string);
  if (parts.length > 1) u.heavy = true;
  u.onset = parts.join('');
}

const isHigh = (vowel: string | null | undefined): boolean =>
  vowel === 'i' || vowel === 'u' || vowel === 'ri';

/** Romanise one Bengali word. An approximation: see the note at the top of this file. */
export function transliterateBengaliWord(word: string, hint: BengaliHint = {}): string {
  const text = word
    .normalize('NFC')
    .replace(/\u09A1\u09BC/g, '\u09DC')
    .replace(/\u09A2\u09BC/g, '\u09DD')
    .replace(/\u09AF\u09BC/g, YYA)
    .replace(/[\u200C\u200D]/g, '');
  const units = parse(text);
  if (!units.length) return '';
  const n = units.length;
  const verb = hint.verb === true;

  units.forEach((u, at) => {
    const prev = units[at - 1];
    // A consonant doubles only after an open syllable: not at the start, not after ং or a hasanta.
    const medial = !!prev && !prev.bare && !prev.anusvara;
    readOnset(u, medial, !!prev && prev.visarga);
  });

  const inherent = (u: Unit | undefined): boolean => !!u && u.vowel === null && !u.bare;
  const voiced = (u: Unit | undefined): boolean => !!u && !u.bare && !u.silent;
  const single = (u: Unit | undefined): boolean => !!u && u.cons.length === 1 && !u.heavy;
  const glide = (u: Unit | undefined): boolean => !!u && u.cons.length === 1 && u.cons[0] === YYA;

  // 1. The last inherent vowel: silent after a single consonant, with the regular exceptions.
  const last = units[n - 1] as Unit;
  const before = units[n - 2];
  if (inherent(last) && n > 1 && last.cons.length > 0) {
    const c = last.cons[0] as string;
    const keep =
      !single(last) || // গল্প gôlpo, অন্য onno
      last.anusvara ||
      last.nasal ||
      before?.visarga === true || // দুঃখ dukkho
      (before?.anusvara === true && (c === 'স' || c === 'শ')) || // মাংস mangsho, অংশ ôngsho
      c === 'হ' || // দেহ deho
      (c === 'ত' && before?.vowel === 'i' && n >= 3 && text !== 'উচিত') || // আনন্দিত anondito
      (c === YYA && before?.vowel === 'i') || // প্রিয় priyo
      (verb && VERB_FINALS.has(c)); // করল korlo
    // Borrowed words end in clusters native words do not: রেস্টুরেন্ট resṭurenṭ, কার্ড karḍ.
    const borrowed = last.cons.length === 2 && LOAN_FINALS.has(last.cons.join(''));
    if (!keep || borrowed) last.silent = true;
  }
  // 2. Inside the word. Verb endings close the syllable before them (করতে korte); in other
  //    words only a glide (জায়গা jayga) and the consonant before a noun ending (নামটা namṭa)
  //    or after এক lose their vowel.
  for (let j = n - 2; j >= 1; j--) {
    const u = units[j] as Unit;
    if (!inherent(u) || !single(u) || u.anusvara || u.visarga || u.nasal) continue;
    const left = units[j - 1] as Unit;
    const right = units[j + 1] as Unit;
    if (!voiced(left) || left.visarga) continue;
    const tail = units
      .slice(j + 1)
      .map((x) => x.src)
      .join('');
    if (!verb && NOUN_SUFFIXES.has(tail)) {
      u.silent = true;
      continue;
    }
    if (left.anusvara) continue;
    // VC_CV: the syllable to the right must start with one consonant and have a vowel of its own.
    const open = single(right) && voiced(right) && !glide(right);
    const strong = right.vowel !== null && right.vowel !== 'e' && right.vowel !== 'o'; // দরকার dôrkar, but ভিতরে bhitore
    const emphatic =
      j + 1 === n - 1 && right.cons.length === 0 && (right.vowel === 'i' || right.vowel === 'o'); // আজই aji, আজও ajo
    const afterEk = j === 1 && left.src === 'এ' && u.src === 'ক' && right.cons.length > 0;
    if (verb ? open : (open && (strong || glide(u))) || emphatic || afterEk) u.silent = true;
  }

  // 3. Low or high first vowel? (ô / ê against o / e.)
  const second = units[1];
  const lowVerb =
    verb &&
    !!second &&
    ((voiced(second) && (second.vowel === 'a' || second.vowel === 'o')) || // করা kôra, করো kôro
      (n === 2 && second.silent) || // কর kôr
      (n === 3 && second.vowel === 'e' && (units[2] as Unit).src === 'ন') || // করেন kôren
      /^হব/.test(text)); // হবে hôbe
  // এক is êk, alone and in compounds (একজন êkjon, একটা êkṭa), unless i or u follows (একটু ekṭu).
  const afterEk = units.slice(2).find(voiced);
  const ek =
    (units[0] as Unit).src === 'এ' &&
    !!second &&
    single(second) &&
    second.cons[0] === 'ক' &&
    (second.vowel === 'a' || (second.vowel === null && !isHigh(afterEk?.vowel)));
  const openE = verb
    ? /^গে[লছ]/.test(text) || (lowVerb && /^(?:দেখ|খেল|ফেল|মেল|বেচ|ঠেল)/.test(text))
    : ek || OPEN_E.test(text);

  // 4. Spell it out.
  let out = '';
  let syllable = 0;
  let saidOpenO = false;
  for (let j = 0; j < n; j++) {
    const u = units[j] as Unit;
    const next = units[j + 1];
    const prev = units[j - 1];
    let onset = u.onset;
    let vowel = u.vowel;

    if (glide(u)) {
      // The glide য়: ওয়া is oa (wa at the start of a word), য়ি is plain i; otherwise y.
      const after = prev && voiced(prev) ? prev.vowel : undefined;
      if (vowel === 'i') onset = '';
      else if (vowel === 'a' && after === 'o' && prev)
        onset = j === 1 && prev.cons.length === 0 ? 'w' : '';
    }
    if (onset === 'w' && j === 1) out = ''; // ওয়াইফাই waiphai: the ও is the w

    if (u.bare || u.silent) {
      out += onset;
    } else {
      if (vowel === null) {
        // The inherent vowel: ô in a first syllable, o later, before i / u, and before ক্ষ, জ্ঞ, ya-phala.
        const nextVoiced = units.slice(j + 1).find(voiced);
        const finalOy = j === n - 2 && j > 0 && glide(next) && !!next && next.silent;
        const raising =
          !!next &&
          (next.yaPhala ||
            (next.cons[0] === 'ক' && next.cons[1] === 'ষ') ||
            (next.cons[0] === 'জ' && next.cons[1] === 'ঞ'));
        if (u.yaPhala) vowel = syllable === 0 && !u.heavy ? 'ê' : 'o';
        else if (finalOy)
          vowel = saidOpenO ? 'o' : 'ô'; // বিষয় bishôy, but সময় shômoy
        else if (syllable > 0) vowel = 'o';
        else if (verb) vowel = lowVerb ? 'ô' : 'o';
        else if (u.raPhala || raising || (nextVoiced && isHigh(nextVoiced.vowel))) vowel = 'o';
        else vowel = 'ô';
      } else if (
        vowel === 'a' &&
        syllable === 0 &&
        (u.yaPhala || (u.cons[0] === 'জ' && u.cons[1] === 'ঞ'))
      ) {
        vowel = 'ê'; // ব্যাগ bêg, জ্ঞান gên
      } else if (vowel === 'e' && syllable === 0 && openE) vowel = 'ê';
      if (u.nasal)
        vowel = vowel.length === 2 && vowel[0] === 'o' ? `o\u0303${vowel[1]}` : `${vowel}\u0303`;
      if (vowel === 'ô') saidOpenO = true;
      out += onset + vowel;
      syllable++;
    }
    if (u.anusvara) out += 'ng';
    if (u.visarga && !next) out += 'h';
  }
  return out.normalize('NFC');
}
