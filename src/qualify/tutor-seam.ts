/**
 * The one place where the exam reaches into the tutor brain.
 *
 * The exam must send the prompts the app really sends, so it imports the tutor's prompt builders
 * and its reply parser rather than keeping copies that would drift. Those are not (yet) part of
 * `@/tutor`'s public index; keeping every such import in this file means a rename there is a
 * one-line fix here.
 */
export {
  LIVE_PROMPTS_EDITION, PROMPTS_VERSION, analysisPrompt, judgePrompt, languageName, lensTextPrompt, openingPrompt, questionsPrompt, scriptRule,
  shortName, taskSystemPrompt, textPrompt, turnPrompt,
} from '@/tutor/prompts';
export type { AnalysisOut, DebriefBrief, JudgeOut, Pitch, TaskBrief, TextBrief, TextOut, TurnBrief } from '@/tutor/prompts';
export { parseTurn, quoted, talkBudget, visibleReply } from '@/tutor/task-turn';
export { playScenario } from '@/tutor/realise/variation';
