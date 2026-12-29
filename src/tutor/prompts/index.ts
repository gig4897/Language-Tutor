/**
 * Every prompt the tutor brain sends, in one place. Each file states its schema at the top.
 * Bump PROMPTS_VERSION (shared.ts) and the prompt's own `version` when wording or schema changes.
 *
 *   text.ts       stories, dialogues, speed-reading, culture and slang texts (+ repair, + plain fallback)
 *   questions.ts  comprehension questions over a verified text
 *   review.ts     carrier sentences for review items without a pack example
 *   task.ts       task opening line, role-play system prompt, turn protocol, goal judge
 *   debrief.ts    error analysis and the two independent CEFR grading passes
 *   lens.ts       camera: read text / name an object
 *   explain.ts    grounded "why?" answers from the grammar pack
 */
export * from './shared';
export * from './text';
export * from './questions';
export * from './review';
export * from './task';
export * from './debrief';
export * from './lens';
export * from './explain';
