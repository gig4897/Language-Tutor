/**
 * CC-CEDICT (CC BY-SA 4.0): Mandarin headwords with pinyin, English glosses and measure words.
 *
 * Line format:  Traditional Simplified [pin1 yin1] /gloss 1/gloss 2/
 * Pinyin is numbered ("u:" for ü, tone 5 = neutral); we convert it to tone marks with
 * pinyin-pro and join the syllables of a word ("píngguǒ", "xī'ān", "yīdiǎnr").
 */
import { convert } from 'pinyin-pro';
import { cleanGlossText, shorten, splitPieces, unwrapParenthetical } from './gloss';

export interface CedictEntry {
  trad: string;
  simp: string;
  /** Numbered pinyin exactly as in the file. */
  numbered: string;
  /** Tone-marked, syllables joined. */
  pinyin: string;
  glosses: string[];
  /** Measure words (simplified), most usual first. */
  classifiers: string[];
  /** Proper noun or surname (capitalised pinyin). */
  isName: boolean;
  /** Only "variant of …" / "see …" definitions. */
  isPointer: boolean;
  /** Every definition is marked (vulgar). */
  vulgar: boolean;
}

/** 'hao3' → 'hǎo' · 'lu:4' → 'lǜ' · 'ma5' → 'ma' · 'r5' → 'r'. Non-syllables come back unchanged. */
export function syllableToMarks(syllable: string): string {
  const m = /^([A-Za-zü:]+?)([1-5])?$/.exec(syllable);
  if (!m) return syllable;
  const base = m[1]!.replace(/u:/g, 'ü').replace(/U:/g, 'Ü').replace(/v/g, 'ü');
  const tone = m[2];
  if (!tone || tone === '5') return base;
  if (!/[aeiouüAEIOUÜ]/.test(base)) return base; // "m2", "ng4": leave the letters, drop the digit
  const marked = convert(`${base.replace(/ü/g, 'v').replace(/Ü/g, 'V')}${tone}`).replace(/V/g, 'Ü');
  // The converter leaves a bare capital vowel alone ("O2").
  return /\d$/.test(marked) ? convert(`${base.toLowerCase()}${tone}`).toUpperCase() : marked;
}

/** Join numbered syllables into one tone-marked word. */
export function pinyinWord(numbered: string): string {
  let out = '';
  for (const raw of numbered.trim().split(/\s+/)) {
    if (!raw) continue;
    if (/^r5?$/.test(raw) && out) {
      out += 'r'; // erhua attaches to the previous syllable
      continue;
    }
    const syl = syllableToMarks(raw);
    if (/^[,·]$/.test(raw)) {
      out += raw === ',' ? ', ' : ' ';
      continue;
    }
    // An apostrophe separates a syllable that starts with a, o or e from the one before it.
    const needsApostrophe = out && /[a-zü\u0300-\u036fāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]$/i.test(out) && /^[aeoāáǎàēéěèōóǒò]/i.test(syl);
    out += (needsApostrophe ? "'" : '') + syl;
  }
  return out.normalize('NFC');
}

const POINTER_GLOSS =
  /^(?:(?:old |archaic |Japanese |erhua |ancient |popular |obscure |unofficial )?variant of|see |see also |also written|also pr\.|abbr\. (?:for|of)|used in |same as |equivalent to|Taiwan pr\.|also called|Kangxi radical)/i;

/** Clean the definitions of one CEDICT line into short glosses plus its measure words. */
export function cleanCedictGlosses(raw: readonly string[]): { glosses: string[]; classifiers: string[]; pointerOnly: boolean; surname: boolean; vulgar: boolean } {
  const glosses: string[] = [];
  const classifiers: string[] = [];
  let pointers = 0;
  let surname = false;
  let defs = 0;
  let vulgarDefs = 0;
  for (const g of raw) {
    const cl = /^CL:(.+)$/.exec(g);
    if (cl) {
      for (const item of cl[1]!.split(',')) {
        const hanzi = item.replace(/\[[^\]]*\]/g, '').trim();
        const simp = hanzi.includes('|') ? hanzi.split('|')[1]! : hanzi;
        if (simp && !classifiers.includes(simp)) classifiers.push(simp);
      }
      continue;
    }
    if (/^surname\s/.test(g)) {
      surname = true;
      continue;
    }
    if (POINTER_GLOSS.test(g)) {
      pointers++;
      continue;
    }
    // Drop embedded Chinese cross-references such as 蘋果|苹果[ping2 guo3].
    defs++;
    if (/\((?:vulgar|taboo|offensive)[),]/i.test(g)) vulgarDefs++;
    const bare = unwrapParenthetical(g).replace(/[\u3400-\u9fff|]+\[[^\]]*\]/g, '').replace(/[\u3400-\u9fff|]+/g, '');
    const text = cleanGlossText(bare);
    if (!text) continue;
    for (const piece of splitPieces(text)) {
      const short = shorten(piece.replace(/^(?:lit|fig)\.\s*/i, ''));
      if (short && /[A-Za-z]/.test(short) && !glosses.some((x) => x.toLowerCase() === short.toLowerCase())) glosses.push(short);
    }
  }
  return { glosses, classifiers, pointerOnly: glosses.length === 0 && pointers > 0, surname, vulgar: defs > 0 && vulgarDefs === defs };
}

const LINE = /^(\S+)\s+(\S+)\s+\[([^\]]*)\]\s+\/(.*)\/\s*$/;

export function parseCedictLine(line: string): CedictEntry | undefined {
  if (!line || line.startsWith('#')) return undefined;
  const m = LINE.exec(line);
  if (!m) return undefined;
  const [, trad, simp, numbered, defs] = m;
  const cleaned = cleanCedictGlosses(defs!.split('/').filter(Boolean));
  return {
    trad: trad!,
    simp: simp!,
    numbered: numbered!,
    pinyin: pinyinWord(numbered!),
    glosses: cleaned.glosses,
    classifiers: cleaned.classifiers,
    isName: /^[A-Z]/.test(numbered!) || (cleaned.surname && cleaned.glosses.length === 0),
    isPointer: cleaned.pointerOnly,
    vulgar: cleaned.vulgar,
  };
}

/**
 * Convert Tatoeba's numbered, word-grouped transcription ("ta1men5 hen3 kuai4 .") to tone marks
 * with normal sentence punctuation.
 */
export function transcriptionToPinyin(numbered: string): string {
  const words = numbered
    .trim()
    .split(/\s+/)
    .map((w) => {
      if (!/[A-Za-zü:][1-5]/.test(w)) return w; // "1500": a number, not tones
      const syllables = w.match(/[A-Za-zü:]+?[1-5]|[^A-Za-zü:]+|[A-Za-zü:]+/g) ?? [w];
      return pinyinWord(syllables.join(' '));
    });
  let s = words.join(' ');
  s = s.replace(/\s+([,.!?;:…])/g, '$1').replace(/，/g, ',').replace(/。/g, '.').replace(/！/g, '!').replace(/？/g, '?');
  s = s.replace(/\s+([,.!?;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}
