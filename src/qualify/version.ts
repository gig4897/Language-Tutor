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
 *   2026-12-28.2  new paper and new cut-offs. Fit is 90, usable is 85 (the owner's decision). Half of
 *                 every levelled part of the full exam is intermediate (B1–B2) material, reported as
 *                 its own sub-score next to a basic (A1–A2) one; role-plays on the pack's own B1–B2
 *                 tasks (personal, discussion, a variation); a B1 text inside a 600-word list;
 *                 23 probably ambiguous items of the key held back for review. Every model re-run.
 *   2026-12-29.1  scoring only. "English" in a reply is found on whole words in the Unicode sense
 *                 (an accented word is never cut at its accent), and in Mandarin, Hindi, Arabic and
 *                 Bengali a name or initialism in Latin letters, or a Latin-script word the pack
 *                 itself uses, is no longer English; the role-play patterns for "handed the word
 *                 over" match whole words in every script; 28 more pairs that the authors and
 *                 checkers of the conversation scripts judged unfair (acceptable as said, or
 *                 with two fair corrections) are held back for review. Stored replies were
 *                 re-scored; no model was re-run. Three standings moved (docs/models, "Re-scoring").
 *   2026-12-29.2  scoring only. A vocabulary answer that names the option's letter in Arabic,
 *                 Hindi or Bengali script ("ب" for B) counts, as the word itself already did.
 *                 Stored replies were re-scored; no model was re-run.
 */
export const EXAM_VERSION = '2026-12-29.2';

/**
 * The seed the paper is drawn with unless a caller passes its own. It is kept apart from the
 * exam version so that a change of SCORING does not reshuffle the questions: results re-scored
 * under a new version and fresh runs still answer the same paper (given the same content).
 */
export const PAPER_SEED = '2026-12-28.2';

/**
 * Version of the conversation test (src/qualify/conversation): its checks, weights and the shape
 * of the learner scripts. It is kept apart from the exam version because the test is sat on top
 * of the paper: adding or changing it does not touch what the paper measured.
 *
 *   2026-12-29.1  first version: eight scripted conversations a language through the real tutor,
 *                 automatic checks plus read checks, a score at each level of training.
 *   2026-12-29.2  before any model sat it: word lists matched as whole words in the language
 *                 tools' lenient form (spelling variants of Hindi, Bengali and Arabic are one
 *                 word; accents ignored in Latin script; an Arabic proclitic allowed on a
 *                 phrase's first word); a planted mistake may have up to three accepted
 *                 corrections; the corrected "English" check; names from the task are not English.
 *   2026-12-29.3  in a scene played in Egyptian Arabic only words the Standard Arabic list holds are
 *                 weighed against the level. (Sat with edition 2 of the tutor's live instructions.)
 */
export const CONVERSATION_VERSION = '2026-12-29.3';
