/**
 * Tutor brain — public surface.
 *
 *   createTutor(deps)        the Tutor service (realise · taskTurn · debrief · lens · annotate · explain)
 *   measureProduction(...)   deterministic ProductionMeasures for a stretch of free production
 *   countTokens(lang, text)  the token counter used for the tutor/learner talk ratio
 *
 * Prompts and their schemas live in ./prompts (one readable place, versioned).
 */
export { createTutor } from './tutor';
export type { TutorBrain, TutorOptions } from './tutor';

export { measureProduction, PAUSE_MS, BAND_WIDTH } from './measure';
export type { ProductionInput, ProductionDeps } from './measure';

export { countTokens } from './text';
export type { RomanizationFor } from './text';
export { TutorError } from './errors';
export type { TutorErrorCode } from './errors';

export { PROMPTS_VERSION } from './prompts/shared';

export { TALK_RATIO, MIN_REPLY_TOKENS, BEGINNER_REPLY_TOKENS } from './task-turn';
export { MAX_DEBRIEF_ERRORS } from './debrief';
export type { DebriefInput, DebriefResult } from './debrief';
export { MAX_RECOGNITION_SHARE, RECALL_KINDS } from './realise/review';
export { PERCEPTION_VOICES } from './realise/drills';
export type { PerceptionTrial, VoicedPerceptionContent } from './realise/drills';
export type { VerifiedStoryContent } from './realise/text';
export type { Verification } from './verify';
