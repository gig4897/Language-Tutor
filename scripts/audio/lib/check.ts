/**
 * The judgements, kept pure so they can be tested without audio:
 *   - is a clip mechanically sound (length plausible for its text, not silent, no long gap)?
 *   - did a recogniser write down what the clip was meant to say?
 *   - did it tell the two words of a sound pair apart, in the order they were played?
 *   - which pair clips may ship, given that a drill must never mix recorded and device voices
 *     or give one word of a pair more voices than the other?
 */
import { pinyin } from 'pinyin-pro';
import type { LangCode } from '../../../src/contracts/languages';
import { compareAnswer, normalizeAnswer } from '../../../src/lang/normalize';
import type { ClipMeasure } from './media';
import type { PlannedPair } from './plan';

/* ─────────────── mechanical ─────────────── */

export interface MechanicalVerdict {
  ok: boolean;
  problems: string[];
  /** Where to cut, if the clip has more silence around it than a drill wants. */
  trim: { startMs: number; endMs?: number } | null;
}

const LEAD_KEEP_MS = 50;
const LEAD_MAX_MS = 120;
const TRAIL_KEEP_MS = 250;
const TRAIL_MAX_MS = 450;

export function speechBounds(lang: LangCode, characters: number): { minMs: number; maxMs: number } {
  const dense = lang === 'zh';
  return {
    minMs: Math.max(120, characters * (dense ? 90 : 22)),
    maxMs: 1500 + characters * (dense ? 600 : 220),
  };
}

export function judgeMechanics(lang: LangCode, send: string, m: ClipMeasure): MechanicalVerdict {
  const problems: string[] = [];
  const { minMs, maxMs } = speechBounds(lang, send.length);
  if (m.speechMs === 0 || m.peak < 0.02) problems.push('silent');
  else {
    if (m.speechMs < minMs) problems.push(`too short (${m.speechMs} ms for ${send.length} characters)`);
    if (m.speechMs > maxMs) problems.push(`too long (${m.speechMs} ms for ${send.length} characters)`);
    const pauses = /[…,，、;；:：.。!！?？—-]\s*\S/u.test(send);
    if (m.longestGapMs > (pauses ? 2500 : 1500)) problems.push(`a ${m.longestGapMs} ms gap inside the speech`);
  }
  let trim: MechanicalVerdict['trim'] = null;
  if (problems.length === 0 && (m.leadMs > LEAD_MAX_MS || m.trailMs > TRAIL_MAX_MS)) {
    const startMs = m.leadMs > LEAD_MAX_MS ? m.leadMs - LEAD_KEEP_MS : 0;
    trim = m.trailMs > TRAIL_MAX_MS ? { startMs, endMs: m.durationMs - m.trailMs + TRAIL_KEEP_MS } : { startMs };
  }
  return { ok: problems.length === 0, problems, trim };
}

/* ─────────────── what was heard ─────────────── */

/** Mandarin as sound: syllables with tone numbers, so any homophone counts as the same word. */
export function zhSound(text: string): string {
  const han = Array.from(text.normalize('NFKC')).filter((ch) => /\p{Script=Han}/u.test(ch)).join('');
  if (!han) return '';
  return pinyin(han, { type: 'array', toneType: 'num' }).join(' ').replace(/[05]/g, '');
}

export type MatchKind = 'exact' | 'variant' | 'homophone' | 'close' | 'no';

/**
 * Did the recogniser write down the expected text (or one of its accepted alternatives)?
 * `exact` after normalising; `variant` if only an accent/spelling slip separates them;
 * `homophone` for Mandarin written with other characters of the same sound; `close` for a
 * near miss, which only long texts are allowed to pass with.
 */
export function matchHeard(lang: LangCode, expected: readonly string[], heard: string): MatchKind {
  const given = normalizeAnswer(lang, heard);
  if (!given) return 'no';
  const wants = expected.map((item) => normalizeAnswer(lang, item)).filter(Boolean);
  const squash = (s: string) => s.replace(/\s+/g, '');
  if (wants.some((want) => squash(want) === squash(given))) return 'exact';
  if (lang === 'zh') {
    const sound = zhSound(heard);
    return sound && expected.some((item) => zhSound(item) === sound) ? 'homophone' : 'no';
  }
  const verdict = compareAnswer(lang, expected, heard);
  if (verdict.correct) return 'variant';
  return verdict.close ? 'close' : 'no';
}

/** May a clip of this kind pass on this evidence? Single words must be right; sentences may be `close`. */
export function passes(kind: MatchKind, sentence: boolean): boolean {
  return kind === 'exact' || kind === 'variant' || kind === 'homophone' || (sentence && kind === 'close');
}

/** Punctuation and spacing off, everything else (accents, vowel marks) kept. */
function strict(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}']+/gu, '');
}

/**
 * The contrast test for a sound pair. The two clips were played one after the other
 * (`first`, then `second`); the recogniser passes it only by writing those two words in that
 * order. Writing the same word twice, or the two the other way round, is a fail — and since
 * each pair is also played in the opposite order, a recogniser that always prefers one word,
 * or one order, cannot pass both.
 */
export function heardInOrder(lang: LangCode, first: string, second: string, heard: string): boolean {
  const a = normalizeAnswer(lang, first);
  const b = normalizeAnswer(lang, second);
  if (a === b) {
    // The answer checker cannot tell these two apart (Arabic shadda, for one): compare as written.
    return strict(heard) === strict(first) + strict(second);
  }
  const squash = (s: string) => s.replace(/\s+/g, '');
  const given = squash(normalizeAnswer(lang, heard));
  if (given === squash(a) + squash(b)) return true;
  if (lang === 'zh') {
    const [sa, sb] = [zhSound(first), zhSound(second)];
    return sa !== sb && zhSound(heard) === `${sa} ${sb}`;
  }
  // A spelling slip is forgiven only if it could not turn one word of the pair into the other.
  const is = (x: string, y: string) => compareAnswer(lang, [`${x} ${y}`], heard).correct;
  return is(first, second) && !is(second, first) && !is(first, first) && !is(second, second);
}

/* ─────────────── which pair clips ship ─────────────── */

export interface PairEvidence {
  a: string;
  b: string;
  /** Voices in which the contrast test passed in both orders. */
  passed: number[];
}

export interface SettledPairs {
  /** Clip key → voices that may ship. A key that is absent, or has none, ships nothing. */
  voices: Map<string, number[]>;
  kept: PlannedPair[];
  dropped: PlannedPair[];
}

/**
 * Decide which voices of each pair word ship.
 *
 * A pair is kept only if both words pass in at least `minVoices` voices. Two further rules
 * protect the drill from giving its answer away by the voice alone: both words of a kept pair
 * ship in exactly the same voices, and (`cascade`, the default) a word that belongs to a
 * dropped pair ships nothing — otherwise that drill would play one word recorded and the other
 * in the device's voice. A word shared by several pairs ties them together, so the rules are
 * applied until nothing changes.
 *
 * With `cascade` off, a dropped pair no longer takes its neighbours with it: more pairs ship,
 * but a dropped pair that shares a word with a kept one will play that word from the recording.
 * That is only safe once the drill itself checks that BOTH words of a pair are recorded.
 */
export function settlePairs(
  pairs: readonly PlannedPair[],
  evidence: readonly PairEvidence[],
  usable: (key: string, voice: number) => boolean,
  minVoices = 2,
  cascade = true,
): SettledPairs {
  const passedOf = new Map<string, number[]>();
  for (const item of evidence) passedOf.set(`${item.a}|${item.b}`, item.passed);
  const voices = new Map<string, Set<number>>();
  for (const pair of pairs)
    for (const key of [pair.a, pair.b])
      if (!voices.has(key)) voices.set(key, new Set(pair.voices.filter((voice) => usable(key, voice))));
  const dropped = new Set<PlannedPair>();
  if (!cascade) {
    // Each word ships in the voices of the kept pairs it belongs to; kept pairs that share a
    // word still have to agree on the voices, dropped pairs are simply left out.
    const live = new Set(pairs);
    for (let changed = true; changed; ) {
      changed = false;
      for (const pair of [...live]) {
        const passed = passedOf.get(`${pair.a}|${pair.b}`) ?? [];
        const a = voices.get(pair.a) as Set<number>;
        const b = voices.get(pair.b) as Set<number>;
        const both = passed.filter((voice) => a.has(voice) && b.has(voice));
        if (both.length < minVoices) {
          live.delete(pair);
          dropped.add(pair);
          changed = true;
          continue;
        }
        for (const set of [a, b])
          if (set.size !== both.length) {
            set.clear();
            for (const voice of both) set.add(voice);
            changed = true;
          }
      }
    }
    for (const [key, set] of voices) if (![...live].some((pair) => pair.a === key || pair.b === key)) set.clear();
    return {
      voices: new Map([...voices].map(([key, set]) => [key, [...set].sort((x, y) => x - y)])),
      kept: pairs.filter((pair) => live.has(pair)),
      dropped: pairs.filter((pair) => dropped.has(pair)),
    };
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const pair of pairs) {
      const a = voices.get(pair.a) as Set<number>;
      const b = voices.get(pair.b) as Set<number>;
      const passed = passedOf.get(`${pair.a}|${pair.b}`) ?? [];
      const both = dropped.has(pair) ? [] : passed.filter((voice) => a.has(voice) && b.has(voice));
      const keep = both.length >= minVoices ? both : [];
      if (keep.length === 0 && !dropped.has(pair)) {
        dropped.add(pair);
        changed = true;
      }
      for (const set of [a, b]) {
        if (set.size !== keep.length || keep.some((voice) => !set.has(voice))) {
          set.clear();
          for (const voice of keep) set.add(voice);
          changed = true;
        }
      }
    }
  }
  return {
    voices: new Map([...voices].map(([key, set]) => [key, [...set].sort((x, y) => x - y)])),
    kept: pairs.filter((pair) => !dropped.has(pair)),
    dropped: pairs.filter((pair) => dropped.has(pair)),
  };
}
