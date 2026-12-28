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
 *   createCanvasRenderer                        browser text → image, for the vision section
 *
 * See README.md in this directory.
 */
export { EXAM_VERSION } from './version';
export { runExam, runFullExam, runPreparedExam, runQuickCheck, summarise } from './run';
export { BLUEPRINTS, assembleExam, buildExam, estimate } from './build';
export type { Blueprint, BuildOptions } from './build';
export { THRESHOLDS, judge, overallScore, speedScore, toFitness } from './verdict';
export type { Gate, Judgement, Thresholds } from './verdict';
export { createCanvasRenderer } from './render';
export { ExamCancelled, SECTIONS } from './types';
export type {
  Exam, ExamCheckpoint, ExamDeps, ExamItem, ExamOptions, ExamProgress, ExamResult, ExamSize, ItemOutcome, ItemResult, RunContext, Sample, SectionId, SectionSummary,
  SpeedSummary,
} from './types';
export { regrade } from './regrade';
export { buildBank, loadBank } from './bank';
export type { Bank } from './bank';
