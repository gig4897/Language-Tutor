/**
 * The conversation test — whole conversations through the real tutor with a scripted learner.
 *
 *   script.ts   what a learner script holds, and what makes a file valid
 *   play.ts     play the conversations with the model under test (exam items)
 *   checks.ts   the automatic checks, over a stored conversation
 *   sheet.ts    the read checks: a sheet for readers, their judgements back in
 *   score.ts    weights, and the score per level and overall
 */
export {
  CONVERSATION_LEVELS, MAX_CORRECTIONS, MAX_PLANTED, MAX_TURNS, MAX_TURN_WORDS, MIN_STEP_WORDS, MIN_TURNS, PER_LEVEL, REACTION_OPENERS, checkConversationFile, completedAt, corrected, correctedAll, fragmentReason, kindOf,
  parseConversationFile, plantedIn, reactionOpener, rightsOf, truthOf,
  zConversation, zConversationFile, zLearnerTurn, zPlantedError,
} from './script';
export type { CheckContext, Conversation, ConversationFile, ConversationLevel, LearnerTurn, PlantedError, ScriptIssue } from './script';
export { CONVERSATION_TIMEOUT_FACTOR, PATIENT_LIMITS, PLAN, callsOf, conversationExamItems, conversationItemId, placedLearner, playConversation, taskPlan } from './play';
export type { ConversationDeps, ConversationTutor, PlayEnv, TutorLimits } from './play';
export {
  ASKS_SHARE, BEYOND_FREE, BEYOND_ZERO, LEVEL_BAND, LIVE_SHARE, allowedLatinOf, checkDebrief, checkGoals, checkHint, checkKind, checkLine, checkVocabulary, gradeConversation, scoreBeyond, scoreLine,
} from './checks';
export type { ConversationChecks, ConversationRecord, DebriefCheck, FinalJudgement, GoalCheck, GradeEnv, HintCheck, KindCheck, LineChecks, LineContext, ReportedError, TutorLine, VocabularyCheck } from './checks';
export {
  CONVERSATION_WEIGHTS, CORRECT_ZERO_AT, READ_CHECKS, automaticScore, conversationItems, disagreementsOf, lineIdOf, readScore, stampOf, steepCorrect, summariseConversation,
} from './score';
export type { ConversationDetail, ConversationSummary, Disagreement, LineJudgement, ReadCheck, Reading } from './score';
export { READER_INSTRUCTIONS, SHEET_KIND, applyJudgements, buildJudgeSheet, mergeReadings, sheetIdOf, sheetLineId, zJudgementFile } from './sheet';
export type { AppliedJudgements, JudgeSheet, JudgementFile, SheetConversation, SheetLine, SheetSources } from './sheet';
