/**
 * Model qualification — public surface.
 *
 *   runQuickCheck(model, lang, deps, options?)  → ModelFitness   in-app check for a connected model
 *   runFullExam(model, lang, deps, options?)    → ExamResult     the exam behind docs/models
 *   runExam(model, lang, deps, options?)        → ExamResult     either size
 *   buildExam / estimate                        the paper itself, and how big it is
 *   judge / THRESHOLDS / toFitness              verdict rules, in one place
 *   summarise                                   item results → section scores (pure)
 *   regrade                                     re-apply current scoring to stored replies (no model calls)
 *   matchAnswer                                 the one lenient comparison every typed answer goes through
 *   createCanvasRenderer                        browser text → image, for the vision section
 *   recommend                                   the recommendation rule (fit at every level of training)
 *   conversation/…                              the conversation test: scripts, play, checks, judge sheets
 *
 * See README.md in this directory.
 */
export { CONVERSATION_VERSION, EXAM_VERSION, PAPER_SEED } from './version';
export { LIVE_PROMPTS_EDITION } from './tutor-seam';
export { runExam, runFullExam, runPreparedExam, runQuickCheck, summarise, summariseBands } from './run';
export { BLUEPRINTS, assembleExam, buildExam, estimate } from './build';
export type { Blueprint, BuildOptions } from './build';
export { NOT_SAT, THRESHOLDS, judge, overallScore, recommend, speedScore, toFitness } from './verdict';
export type { ConversationState, Gate, Judgement, Recommendation, Thresholds } from './verdict';
export { createCanvasRenderer } from './render';
export { BANDS, ExamCancelled, SECTIONS, bandOf } from './types';
export type {
  Band, BandSummary, Exam, ExamCheckpoint, ExamDeps, ExamItem, ExamOptions, ExamProgress, ExamResult, ExamSize, ItemOutcome, ItemResult, RunContext, Sample, SectionId, SectionSummary,
  SpeedSummary,
} from './types';
export { DROPPED, regrade } from './regrade';
export type { RegradeOptions } from './regrade';
export { buildBank, isScorableError, loadBank, stripRomanTail, vettedPairs } from './bank';
export type { Bank, VettedPair } from './bank';
export { foldAlternations, matchAnswer, normalizeLenient } from './lenient';
export { UNDER_REVIEW, isUnderReview } from './review';
export type { UnderReview } from './review';
export type { AnswerMatch } from './lenient';
export * from './conversation';
