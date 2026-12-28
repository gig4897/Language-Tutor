/**
 * Exam version. Bump it whenever items, prompts of the exam's own sections, scoring or
 * thresholds change: results from different versions are not comparable, and a stored
 * `ModelFitness` with an older version should be re-checked.
 *
 *   2026-12-27.1  first ladder
 *   2026-12-28.1  scoring only: cloze replies are graded on what stands in the gap; the key's own
 *                 correction always earns full marks; every typed answer goes through the lenient
 *                 comparison; "errors" marked as merely unnatural are no longer exam items.
 *                 Stored replies were re-scored; no model was re-run.
 */
export const EXAM_VERSION = '2026-12-28.1';

/**
 * The seed the paper is drawn with unless a caller passes its own. It is kept apart from the
 * exam version so that a change of SCORING does not reshuffle the questions: results re-scored
 * under a new version and fresh runs still answer the same paper (given the same content).
 */
export const PAPER_SEED = '2026-12-27.1';
