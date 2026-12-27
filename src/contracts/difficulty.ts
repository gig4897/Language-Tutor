/**
 * One shared mapping from frequency rank to difficulty on the ability scale
 * (A1 achieved = 1.0 … C2 = 6.0). Used by the data pipeline (to stamp `b` on lexicon entries)
 * and by the engine (for items that are not in the packs).
 *
 * Anchors follow commonly cited lemma counts per CEFR level: ~500 words by A1, ~1,250 by A2,
 * ~2,500 by B1, ~4,500 by B2, ~8,000 by C1, ~16,000 by C2. Between anchors we interpolate
 * linearly in log(rank). These are design values, not measured ones; the engine refines item
 * difficulty from pooled evidence later.
 */
const ANCHORS: Array<[rank: number, b: number]> = [
  [1, 0.2],
  [500, 1.0],
  [1250, 2.0],
  [2500, 3.0],
  [4500, 4.0],
  [8000, 5.0],
  [16000, 6.0],
  [40000, 6.8],
];

export function rankToB(rank: number): number {
  const r = Math.max(1, rank);
  const first = ANCHORS[0]!;
  const last = ANCHORS[ANCHORS.length - 1]!;
  if (r <= first[0]) return first[1];
  if (r >= last[0]) return last[1];
  for (let i = 1; i < ANCHORS.length; i++) {
    const [r1, b1] = ANCHORS[i]!;
    const [r0, b0] = ANCHORS[i - 1]!;
    if (r <= r1) {
      const t = (Math.log(r) - Math.log(r0)) / (Math.log(r1) - Math.log(r0));
      return Math.round((b0 + t * (b1 - b0)) * 1000) / 1000;
    }
  }
  return last[1];
}

/** Inverse of rankToB: the frequency rank whose difficulty equals `b`. */
export function bToRank(b: number): number {
  const first = ANCHORS[0]!;
  const last = ANCHORS[ANCHORS.length - 1]!;
  if (b <= first[1]) return first[0];
  if (b >= last[1]) return last[0];
  for (let i = 1; i < ANCHORS.length; i++) {
    const [r1, b1] = ANCHORS[i]!;
    const [r0, b0] = ANCHORS[i - 1]!;
    if (b <= b1) {
      const t = (b - b0) / (b1 - b0);
      return Math.round(Math.exp(Math.log(r0) + t * (Math.log(r1) - Math.log(r0))));
    }
  }
  return last[0];
}

const CEFR_B: Record<string, number> = { A1: 0.6, A2: 1.5, B1: 2.5, B2: 3.5, C1: 4.5, C2: 5.5 };
/** Difficulty of something tagged with a CEFR level (the midpoint of working towards it). */
export function cefrToB(cefr: string): number {
  return CEFR_B[cefr] ?? 2.5;
}

/** Score 0–600 → CEFR label and progress through the current band. */
export function scoreToCefr(score: number): { cefr: 'pre-A1' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'; progress: number } {
  const s = Math.max(0, Math.min(600, score));
  const labels = ['pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
  const band = Math.min(6, Math.floor(s / 100));
  return { cefr: labels[band]!, progress: band === 6 ? 1 : (s - band * 100) / 100 };
}
