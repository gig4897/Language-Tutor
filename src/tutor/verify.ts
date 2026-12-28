/**
 * Verify → repair → gloss.
 *
 * Every generated text passes through here before anyone sees it (product rule 2):
 *   1. tokenise and measure known-token coverage against the learner model;
 *   2. if it is too hard (or breaks a content rule), ONE repair call naming the offending words;
 *   3. if it is still too hard, gloss the unknown words (they stop counting against coverage)
 *      — or, for fluency material where nothing new is allowed, drop the offending lines.
 * The result always reports what was achieved; `ok: false` means the caller must fall back.
 */
import type { LangCode, LearnerState, Sentence, TextToken } from '@/contracts';
import type { AnnotateOptions, Annotator } from './text';
import { normKey, scriptShare } from './text';

/** What the model is asked for: target-language text and its English meaning. Nothing else. */
export interface Line {
  text: string;
  en: string;
  /** Requested only for hi/bn/ar, and used only when local romanisation is unavailable. */
  rom?: string;
  speaker?: string;
}

export interface Verification {
  source: 'model' | 'pack';
  /** Model calls spent on the text itself (1, or 2 when a repair was needed). */
  attempts: number;
  repaired: boolean;
  /** Coverage before fallback glossing — only the plan's own new items excluded. */
  rawCoverage: number;
  /** Word types the fallback had to gloss to bring the unglossed remainder into the band. */
  extraGlossed: string[];
  droppedLines: number;
  /** True when the final text meets the plan's minimum coverage. */
  inBand: boolean;
}

export interface Problem {
  /** Words the learner does not know, most frequent in the text first. */
  unknown: string[];
  /** Requested new words that did not appear. */
  missing: string[];
  /** Content-rule violations (e.g. numbers or names that are not in the culture note). */
  violations: string[];
  previous: Line[];
}

export interface VerifyRequest {
  lang: LangCode;
  state: LearnerState;
  /** Minimum share of known running tokens. */
  min: number;
  annotate: Omit<AnnotateOptions, 'en' | 'rom' | 'speaker'>;
  /** 'gloss' for input texts; 'drop' for fluency texts (no new language allowed). */
  policy: 'gloss' | 'drop';
  /** Item ids we asked the model to weave in. */
  want?: readonly string[];
  first: () => Promise<Line[]>;
  repair?: (problem: Problem) => Promise<Line[]>;
  /**
   * Set false when no rewrite could bring the text inside the band (a beginner who knows almost
   * no words): the repair call is then kept for missing words and content violations only, and
   * unknown words go straight to glossing.
   */
  repairUnknown?: boolean;
  /** Extra content check per line; returns the offending fragments (empty = fine). */
  check?: (line: Line) => string[];
}

export interface Verified {
  ok: boolean;
  sentences: Sentence[];
  coverage: number;
  /** Requested item ids that actually appear. */
  present: string[];
  /** Tokens glossed by the fallback, one per word type. */
  glossed: TextToken[];
  verification: Verification;
}

interface Attempt {
  lines: Line[];
  sentences: Sentence[];
  coverage: number;
  unknown: string[];
  present: string[];
  missing: string[];
  violations: string[];
  badLines: Set<number>;
}

const EPS = 1e-9;

export function cleanLines(lines: readonly Line[]): Line[] {
  return (
    lines
      // Only ordinary spaces and line breaks are collapsed: a no-break space (French "Ça va ?") is typography, not noise.
      .map((l) => ({
        ...l,
        text: String(l.text ?? '')
          .normalize('NFC')
          .replace(/[ \t\r\n]+/g, ' ')
          .trim(),
        en: String(l.en ?? '')
          .replace(/\s+/g, ' ')
          .trim(),
      }))
      .filter((l) => l.text.length > 0)
  );
}

/** Unknown, un-glossed word types in display order of how often they occur. */
export function unknownTypes(
  lang: LangCode,
  sentences: readonly Sentence[],
): Array<{ key: string; surface: string; tokens: TextToken[] }> {
  const groups = new Map<string, { key: string; surface: string; tokens: TextToken[] }>();
  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (!token.isWord || token.known || token.isNew) continue;
      const key = token.itemIds[0] ?? normKey(lang, token.surface);
      const group = groups.get(key);
      if (group) group.tokens.push(token);
      else groups.set(key, { key, surface: token.surface, tokens: [token] });
    }
  }
  return [...groups.values()].sort((a, b) => b.tokens.length - a.tokens.length);
}

export async function verifyText(annotator: Annotator, request: VerifyRequest): Promise<Verified> {
  const { lang, state, min } = request;
  const want = request.want ?? [];

  const evaluate = async (raw: readonly Line[]): Promise<Attempt | null> => {
    const lines = cleanLines(raw);
    if (!lines.length) return null;
    // A reply in the wrong script (usually English) is not worth repairing word by word.
    const joined = lines.map((l) => l.text).join(' ');
    if (scriptShare(lang, joined) < 0.6) return null;
    const sentences: Sentence[] = [];
    for (const line of lines) {
      sentences.push(
        await annotator.sentence(lang, line.text, state, {
          ...request.annotate,
          en: line.en,
          rom: line.rom,
          romIsGuess: true,
          speaker: line.speaker,
        }),
      );
    }
    const seen = new Set(sentences.flatMap((s) => s.tokens.flatMap((t) => t.itemIds)));
    const present = want.filter((id) => seen.has(id));
    const violations: string[] = [];
    const badLines = new Set<number>();
    if (request.check) {
      lines.forEach((line, i) => {
        const found = request.check?.(line) ?? [];
        if (found.length) {
          badLines.add(i);
          violations.push(...found);
        }
      });
    }
    return {
      lines,
      sentences,
      coverage: annotator.coverage(sentences),
      unknown: unknownTypes(lang, sentences).map((g) => g.surface),
      present,
      missing: want.filter((id) => !seen.has(id)),
      violations: [...new Set(violations)],
      badLines,
    };
  };

  const hard = (a: Attempt) => request.repairUnknown !== false && a.coverage + EPS < min;
  const good = (a: Attempt) =>
    !hard(a) && a.violations.length === 0 && (want.length === 0 || a.present.length > 0);
  const better = (a: Attempt, b: Attempt) => {
    const rank = (x: Attempt) => [
      x.violations.length === 0 ? 1 : 0,
      x.coverage + EPS >= min ? 1 : 0,
      x.present.length,
      x.coverage,
    ];
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++)
      if (ra[i] !== rb[i]) return (ra[i] as number) > (rb[i] as number);
    return false;
  };

  let attempts = 1;
  let repaired = false;
  let best = await evaluate(await request.first());

  if ((!best || !good(best)) && request.repair) {
    attempts = 2;
    try {
      const fixed = await evaluate(
        await request.repair({
          unknown: request.repairUnknown === false ? [] : (best?.unknown.slice(0, 12) ?? []),
          missing: best?.missing.slice(0, 8) ?? [],
          violations: best?.violations.slice(0, 8) ?? [],
          previous: best?.lines ?? [],
        }),
      );
      if (fixed && (!best || better(fixed, best))) {
        best = fixed;
        repaired = true;
      }
    } catch (error) {
      if (isAbortLike(error)) throw error;
      // A failed repair is not fatal: carry on with what we have and gloss.
    }
  }

  const verification: Verification = {
    source: 'model',
    attempts,
    repaired,
    rawCoverage: best?.coverage ?? 0,
    extraGlossed: [],
    droppedLines: 0,
    inBand: false,
  };
  if (!best)
    return { ok: false, sentences: [], coverage: 0, present: [], glossed: [], verification };

  let sentences = best.sentences;
  // Lines that still break a content rule after the repair are removed, never shown.
  if (best.badLines.size) {
    sentences = sentences.filter((_, i) => !best.badLines.has(i));
    verification.droppedLines += best.badLines.size;
  }

  const glossed: TextToken[] = [];
  let coverage = sentences.length ? annotator.coverage(sentences) : 0;

  if (sentences.length && coverage + EPS < min) {
    if (request.policy === 'gloss') {
      for (const group of unknownTypes(lang, sentences)) {
        const first = group.tokens[0];
        if (!first?.gloss) continue; // nothing vetted to show — it stays counted as unknown
        for (const token of group.tokens) token.isNew = true;
        glossed.push(first);
        verification.extraGlossed.push(group.surface);
        coverage = annotator.coverage(sentences);
        if (coverage + EPS >= min) break;
      }
    } else {
      const kept = sentences.filter((s) => s.tokens.every((t) => !t.isWord || t.known || t.isNew));
      verification.droppedLines += sentences.length - kept.length;
      sentences = kept;
      coverage = sentences.length ? annotator.coverage(sentences) : 0;
    }
  }

  const seen = new Set(sentences.flatMap((s) => s.tokens.flatMap((t) => t.itemIds)));
  verification.inBand = sentences.length > 0 && coverage + EPS >= min;
  return {
    ok: verification.inBand,
    sentences,
    coverage,
    present: want.filter((id) => seen.has(id)),
    glossed,
    verification,
  };
}

function isAbortLike(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || (error as { code?: string }).code === 'aborted')
  );
}
