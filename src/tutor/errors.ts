import { ModelError } from '@/contracts';

export type TutorErrorCode =
  | 'needs-model' // the activity cannot be built from the packs alone and no model is connected
  | 'missing-content' // the plan points at pack content that does not exist
  | 'unverifiable'; // generated text could not be brought inside the coverage band and no fallback exists

/** Raised when an activity truly cannot be built. `hint` is a plain next step for the learner. */
export class TutorError extends Error {
  constructor(
    public readonly code: TutorErrorCode,
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'TutorError';
  }
}

export function isAbort(error: unknown): boolean {
  if (error instanceof ModelError) return error.code === 'aborted';
  return error instanceof Error && error.name === 'AbortError';
}

export const NEEDS_MODEL_HINT =
  'Connect a model in Settings to use this. Reviews, script practice and checkpoints work without one.';
