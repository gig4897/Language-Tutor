/**
 * Objective measures of a stretch of free production (speaking or writing) — computed
 * deterministically, with no model, so they mean the same thing on every device and with
 * every connected LLM. They accompany the two-pass rubric grade in a `production.scored` event.
 */
import type { LangCode, LanguageTools, LexEntry, ProductionMeasures } from '@/contracts';
import { clamp, round } from './util';

export interface ProductionInput {
  lang: LangCode;
  /** Everything the learner said or wrote, one entry per turn. */
  texts: readonly string[];
  /** Language errors found in those turns (all of them, not only the ones chosen for feedback). */
  errorCount?: number;
  /** Speaking only: length of the learner's audio and, if known, its pauses. */
  timing?: {
    durationMs: number;
    /** Length of each silence, ms. Only those over 250 ms count as pauses. */
    pausesMs?: readonly number[];
    /** Or a ready-made ratio from the speech provider (Transcript.pauseRatio). */
    pauseRatio?: number;
  };
}

export interface ProductionDeps {
  tools: LanguageTools;
  /** The language's core lexicon (entries or an id → entry map). */
  lexicon: readonly LexEntry[] | ReadonlyMap<string, LexEntry>;
}

/** A silence shorter than this is articulation, not a pause. */
export const PAUSE_MS = 250;
/** Width of a frequency band for lexical sophistication: band 1 = the 1,000 most frequent lemmas. */
export const BAND_WIDTH = 1000;
const CONTENT_POS = new Set(['noun', 'verb', 'adj', 'adv']);

export async function measureProduction(
  input: ProductionInput,
  deps: ProductionDeps,
): Promise<ProductionMeasures> {
  const byId: ReadonlyMap<string, LexEntry> =
    deps.lexicon instanceof Map
      ? deps.lexicon
      : new Map((deps.lexicon as readonly LexEntry[]).map((e) => [e.id, e]));
  const types = new Set<string>();
  const bands: number[] = [];
  let tokens = 0;

  for (const text of input.texts) {
    if (!text.trim()) continue;
    for (const token of await deps.tools.tokenize(input.lang, text)) {
      if (!token.isWord) continue;
      tokens++;
      const id = token.itemIds[0];
      types.add(id ?? `~${deps.tools.normalize(input.lang, token.surface)}`);
      const entry = id ? byId.get(id) : undefined;
      // Off-list words are left out: we cannot tell a rare word from a misspelling.
      if (entry && CONTENT_POS.has(entry.pos)) bands.push(Math.ceil(entry.rank / BAND_WIDTH));
    }
  }

  const measures: ProductionMeasures = {
    tokens,
    // Guiraud's index (root type–token ratio): distinct lemmas / √tokens. Unlike plain TTR it
    // does not collapse as the sample grows, and unlike MTLD it is defined for short samples.
    lexicalDiversity: tokens ? round(types.size / Math.sqrt(tokens), 2) : 0,
    lexicalSophistication: bands.length
      ? round(bands.reduce((a, b) => a + b, 0) / bands.length, 2)
      : 0,
    errorsPer100: tokens && input.errorCount ? round((input.errorCount / tokens) * 100, 1) : 0,
  };

  const timing = input.timing;
  if (timing && timing.durationMs > 0) {
    measures.wordsPerMinute = round(tokens / (timing.durationMs / 60000), 1);
    if (typeof timing.pauseRatio === 'number')
      measures.pauseRatio = round(clamp(timing.pauseRatio, 0, 1), 3);
    else if (timing.pausesMs) {
      const paused = timing.pausesMs.filter((p) => p > PAUSE_MS).reduce((a, b) => a + b, 0);
      measures.pauseRatio = round(clamp(paused / timing.durationMs, 0, 1), 3);
    }
  }
  return measures;
}
