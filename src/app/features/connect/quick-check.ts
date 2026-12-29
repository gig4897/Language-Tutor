/**
 * The seam to the model qualification module (src/qualify): run its short exam for one
 * language on a connected model and get a `ModelFitness` back.
 *
 * The exam is loaded only when it is first needed, so its question bank stays out of the app's
 * first download, and it is passed in as a function so screens can be tested with a fake.
 */
import type { ContentRepo, LangCode, LanguageTools, ModelFitness, TutorModel } from '@/contracts';

export interface CheckProgress {
  done: number;
  total: number;
  /** The part of the exam the last finished item belonged to (e.g. "grammar"). */
  section?: string;
}

export interface CheckInput {
  model: TutorModel;
  lang: LangCode;
  content: ContentRepo;
  tools: LanguageTools;
  signal: AbortSignal;
  onProgress: (progress: CheckProgress) => void;
}

export type ModelCheck = (input: CheckInput) => Promise<ModelFitness>;

/** Thrown (by the real check or a fake) when the learner cancels. */
export const isCancelled = (error: unknown, signal?: AbortSignal): boolean =>
  signal?.aborted === true || (error instanceof Error && (error.name === 'ExamCancelled' || error.name === 'AbortError'));

export const runModelCheck: ModelCheck = async ({ model, lang, content, tools, signal, onProgress }) => {
  const qualify = await import('@/qualify');
  return qualify.runQuickCheck(
    model,
    lang,
    { content, tools, renderText: qualify.createCanvasRenderer() },
    { signal, onProgress: (progress) => onProgress({ done: progress.done, total: progress.total, section: progress.section }) },
  );
};

/** Plain names for the parts of the exam, in the order they are shown. */
export const SECTION_LABEL: Record<string, string> = {
  structure: 'Structured answers',
  grammar: 'Grammar',
  correction: 'Corrections',
  vocabulary: 'Vocabulary',
  script: 'Writing in the right script',
  constraint: 'Staying within the words you know',
  conduct: 'Behaving like a tutor',
  debrief: 'Feedback after a conversation',
  speed: 'Speed',
  vision: 'Reading text in images',
};

export const sectionLabel = (id: string): string => SECTION_LABEL[id] ?? id.charAt(0).toLocaleUpperCase() + id.slice(1);
