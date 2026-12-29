/**
 * The model board: which models can teach which language, as published on the website.
 *
 * Written by the model-qualification runner (scripts/qualify) to `public/models/board.json`
 * and read by the app's public "models" page and by the connect screen. It is the summary of
 * the published results, not the results themselves (those live in docs/models/).
 *
 * The owner's rules for it:
 *  - a model is acceptable only if it also passes the conversation test;
 *  - we recommend only models that are acceptable at every level of training;
 *  - every result is shown, and any model may still be used — recommendations are marked by
 *    drawing a box round them, not by hiding the rest.
 */
import { z } from 'zod';
import { LANG_CODES } from './languages';

/** Where the app fetches the board from (same origin, static file). */
export const MODEL_BOARD_PATH = '/models/board.json';

/** The levels of training a model is tested at. */
export const BOARD_LEVELS = ['A1', 'A2', 'B1', 'B2'] as const;
export type BoardLevel = (typeof BOARD_LEVELS)[number];

const zScore = z.number().min(0).max(100);

/** The conversation test: real tutor conversations with a scripted learner, at each level. */
export const zBoardConversation = z.object({
  /** Overall conversation score 0–100. */
  score: zScore,
  /** Score 0–100 at each level that was sat. */
  byLevel: z.partialRecord(z.enum(BOARD_LEVELS), zScore),
  /**
   * True once a reader has judged the language of the tutor's lines (correct, natural, an answer
   * to what the learner said). Until then the score rests on the automatic checks alone and the
   * model cannot be recommended.
   */
  read: z.boolean(),
});
export type BoardConversation = z.infer<typeof zBoardConversation>;

/** One model in one language. */
export const zBoardCell = z.object({
  /** Overall exam score 0–100. */
  score: zScore,
  /** good = fit to teach; marginal = usable, expect mistakes; poor = not recommended. */
  verdict: z.enum(['good', 'marginal', 'poor']),
  /**
   * The verdict on the exam paper alone, given only when the conversation test changed it
   * (a model that is fit on paper and not in conversation is not fit).
   */
  paperVerdict: z.enum(['good', 'marginal', 'poor']).optional(),
  /** Sub-scores 0–100 on beginner (A1–A2) and intermediate (B1–B2) material. */
  basic: zScore.optional(),
  intermediate: zScore.optional(),
  /** Absent while the model has not sat the conversation test. */
  conversation: zBoardConversation.optional(),
  /**
   * We recommend this model for this language: fit, at every level of training, the
   * conversation test included, on a complete and current result. Drawn with a solid box.
   */
  recommended: z.boolean(),
  /**
   * Has passed every automatic check, the conversation test included, but its conversations have
   * not all been read yet. Drawn with a dashed box. Never true together with `recommended`.
   */
  provisional: z.boolean().optional(),
  /**
   * Fit on the paper as a whole but below the usable bar on intermediate (B1–B2) material:
   * fit for beginners only. Never true together with `recommended` or `provisional`.
   */
  beginnersOnly: z.boolean().optional(),
  /** Short plain reasons and caveats ("Fit for beginners only", "Lost answers to hidden reasoning"). */
  notes: z.array(z.string()).optional(),
  /** The result is from an earlier paper or an incomplete run; shown, never recommended. */
  stale: z.boolean().optional(),
});
export type BoardCell = z.infer<typeof zBoardCell>;

export const zBoardModel = z.object({
  /** Provider-qualified id as used to connect it (e.g. "google/gemma-4-31b-it"). */
  id: z.string().min(1),
  name: z.string().min(1),
  family: z.string().min(1),
  /** How this row differs from the plain model, when it does ("reasoning off"). */
  variant: z.string().optional(),
  /** The `id` of the row for the same model that this row is a variant or an older run of. */
  sameAs: z.string().optional(),
  /** Open weights (can be run on your own hardware) or a closed cloud model. */
  open: z.boolean(),
  /** Total parameters in billions, for open models. */
  paramsB: z.number().positive().optional(),
  /** What it takes to run it yourself, in plain words ("16 GB GPU or 24 GB Mac"). */
  hardware: z.string().optional(),
  note: z.string().optional(),
  /** One entry per language the model sat. */
  results: z.partialRecord(z.enum(LANG_CODES), zBoardCell),
  /** Recommended in every one of the seven languages. The row is drawn with a box. */
  recommendedAll: z.boolean(),
});
export type BoardModel = z.infer<typeof zBoardModel>;

export const zModelBoard = z.object({
  examVersion: z.string().min(1),
  /** ISO date-time the board was generated. */
  generatedAt: z.string().min(1),
  /** The bars, 0–100: fit and usable. */
  thresholds: z.object({ fit: zScore, usable: zScore }),
  /** The rules behind a recommendation, one plain sentence each, shown with the table. */
  rules: z.array(z.string().min(1)),
  /** True while no model has sat the conversation test yet (nothing is recommended). */
  conversationPending: z.boolean().optional(),
  /** The languages the conversation test exists for so far. */
  conversationLangs: z.array(z.enum(LANG_CODES)).optional(),
  models: z.array(zBoardModel),
});
export type ModelBoard = z.infer<typeof zModelBoard>;
