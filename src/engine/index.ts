/**
 * The learning engine: pure, deterministic, no DOM, no storage, no network, no model.
 *
 *   createEngine()  → the contract's Engine (reduce, profile, nextActivity, learnerContext,
 *                     pKnown / isKnown, coverage, placementEvents)
 *   record          → the only way to turn an activity outcome into events (see README.md)
 *   params          → every tunable number, each tagged research-brief or design choice
 */
export { createEngine, type EngineOptions, type LearningEngine } from './engine';
export * as record from './record';
export * as params from './params';

/** Placement probe: which frequency rank to ask about next (null when the probe is finished). */
export { nextProbeRank, placementTargets, type ProbeAnswer } from './placement';
/** Per-item romanisation fading (rule 10), for the tutor and the UI. */
export { romanizationFor } from './romanization';
/** The engine's richer state types (a superset of the contract's LearnerState). */
export type { EngineError, EngineExtras, EngineItem, EngineState, RecentActivity } from './state';
/** Lower-level pieces, exported for tests and tooling. */
export { selectActivity, loadPacks, type NextActivityInput, type Packs } from './selector';
export { errorItemId, isErrorItemId, variationKey } from './ids';
export { chooseTask, taskKindOf, tasksAtLevel, type TaskChoice, type TaskChoiceInput } from './task-choice';
export { retrievability, intervalDays } from './memory';
export { expectedScore } from './ability';
export { cefrLabel } from './context';
export { createDayClock, type DayClock } from './time';
/** Vocabulary ↔ level, and what the learner can demonstrably recall (for progress screens). */
export { lexicalLevel, vocabularyAt, pKnowsWord, type LexicalRecord } from './vocabulary';
