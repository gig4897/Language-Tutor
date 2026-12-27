/**
 * Chinese word segmentation for one run of Han characters.
 *
 * `Intl.Segmenter` (ICU's dictionary segmenter) proposes boundaries; the lexicon decides. The
 * run is segmented by a shortest-path search in which:
 *
 *  - a word in the core lexicon costs 1, so the fewest known words covering the run win —
 *    multi-character lexicon words beat their parts (不好意思, not 不好 + 意思);
 *  - a segment ICU proposed that the lexicon does not know costs more than splitting it into
 *    known words (我的 → 我 + 的), unless the wider dictionary confirms it is a word of its own
 *    (电脑 stays whole and unknown rather than becoming 电 + 脑) — and even then two very
 *    common characters stay two words (我去, 有了), and a longer dictionary word gives way to
 *    a clean split into lexicon words (火车站 → 火车 + 站);
 *  - a segment that cannot be covered stays whole (a name, 澳大利亚);
 *  - ties are broken by agreement with ICU's boundaries, then by word frequency
 *    (研究 + 生命, not 研究生 + 命).
 *
 * The search is linear in the run length times the longest lexicon word.
 */
import type { LexIndex } from '@/content/lex-index';

export interface HanPiece {
  /** Code-point offsets into the run. */
  start: number;
  end: number;
  kind: 'lexicon' | 'dictionary' | 'unknown';
}

const MAX_WORD = 12;
const COST_LEXICON = 1;
/** A two-character dictionary word is usually opaque (东西); longer ones usually split cleanly (火车站). */
const COST_DICT_SHORT = 1.2;
const COST_DICT_LONG = 2.5;
const COST_UNKNOWN_CHAR = 3;
/**
 * An unknown segment of n characters costs n + this: always a little less than splitting it
 * around an unknown character (澳大利亚 stays whole), always more than covering it with known
 * words (我的 → 我 + 的).
 */
const COST_UNKNOWN_SEGMENT_BASE = 1.9;
/** Two characters this frequent are two words even if a dictionary lists the pair (我去, 有了, 那是). */
const COMMON_CHARACTER_RANK = 300;
const BONUS_ICU_BOUNDARY = 0.02;
const RANK_WEIGHT = 0.05;
const RANK_CEILING = 20_000;

function bothCommon(first: string, second: string, index: LexIndex): boolean {
  const a = index.rankOf(first);
  const b = index.rankOf(second);
  return (
    a !== undefined && b !== undefined && a <= COMMON_CHARACTER_RANK && b <= COMMON_CHARACTER_RANK
  );
}

/**
 * @param chars     the run, one (NFKC-normalised) code point per element
 * @param cuts      ICU's word boundaries inside the run, as code-point offsets (0 and the end may be omitted)
 * @param index     the core lexicon
 * @param dictWords ICU segments the wider dictionary confirmed as words
 */
export function segmentHan(
  chars: readonly string[],
  cuts: ReadonlySet<number>,
  index: LexIndex,
  dictWords?: ReadonlySet<string>,
): HanPiece[] {
  const n = chars.length;
  if (!n) return [];
  const cost = new Float64Array(n + 1).fill(Infinity);
  const from = new Int32Array(n + 1).fill(-1);
  const kinds: Array<HanPiece['kind']> = new Array(n + 1);
  cost[0] = 0;
  const isCut = (at: number) => at === 0 || at === n || cuts.has(at);
  const maxLength = Math.min(MAX_WORD, Math.max(1, index.maxKeyLength));

  const relax = (start: number, end: number, price: number, kind: HanPiece['kind']) => {
    const total = (cost[start] as number) + price - (isCut(end) ? BONUS_ICU_BOUNDARY : 0);
    if (total < (cost[end] as number)) {
      cost[end] = total;
      from[end] = start;
      kinds[end] = kind;
    }
  };

  for (let i = 0; i < n; i++) {
    if (cost[i] === Infinity) continue;
    let word = '';
    let singleKnown = false;
    for (let length = 1; length <= maxLength && i + length <= n; length++) {
      word += chars[i + length - 1];
      const rank = index.rankOf(word);
      if (rank === undefined) continue;
      if (length === 1) singleKnown = true;
      relax(
        i,
        i + length,
        COST_LEXICON + (Math.min(rank, RANK_CEILING) / RANK_CEILING) * RANK_WEIGHT,
        'lexicon',
      );
    }
    if (!singleKnown) relax(i, i + 1, COST_UNKNOWN_CHAR, 'unknown');
    if (isCut(i)) {
      let end = i + 1;
      while (end < n && !cuts.has(end)) end++;
      const length = end - i;
      if (length > 1) {
        const segment = chars.slice(i, end).join('');
        if (!index.has(segment)) {
          if (
            dictWords?.has(segment) &&
            !(length === 2 && bothCommon(chars[i] as string, chars[i + 1] as string, index))
          ) {
            relax(i, end, length === 2 ? COST_DICT_SHORT : COST_DICT_LONG, 'dictionary');
          } else relax(i, end, length + COST_UNKNOWN_SEGMENT_BASE, 'unknown');
        }
      }
    }
  }

  const pieces: HanPiece[] = [];
  for (let end = n; end > 0;) {
    const start = from[end] as number;
    if (start < 0) {
      // Unreachable in practice (a single character is always an option); never loop forever.
      pieces.push({ start: end - 1, end, kind: 'unknown' });
      end--;
      continue;
    }
    pieces.push({ start, end, kind: kinds[end] as HanPiece['kind'] });
    end = start;
  }
  return pieces.reverse();
}
