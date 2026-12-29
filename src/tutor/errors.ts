import { ModelError } from '@/contracts';
import type { ActivityKind } from '@/contracts';

export type TutorErrorCode =
  | 'needs-model' // the activity cannot be built from the packs alone and no model is connected
  | 'missing-content' // the plan points at pack content that does not exist
  | 'not-enough-material' // the packs hold nothing this learner can do yet for this kind (e.g. too few known sentences)
  | 'unverifiable'; // generated text could not be brought inside the coverage band and no fallback exists

/**
 * Raised when an activity truly cannot be built. `hint` is a plain next step for the learner.
 * Errors from `realise` carry the plan's `kind`; when `avoid` is true that kind cannot run
 * right now whatever is tried, so the stream should pass it to `engine.nextActivity({ avoid })`.
 */
export class TutorError extends Error {
  /** Kind of the plan that could not be realised (set by `Tutor.realise`). */
  kind?: ActivityKind;

  constructor(
    public readonly code: TutorErrorCode,
    message: string,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'TutorError';
  }

  /** True when retrying the same kind now would fail the same way. */
  get avoid(): boolean {
    return this.code !== 'unverifiable';
  }
}

export function isTutorError(error: unknown): error is TutorError {
  return error instanceof TutorError || (error instanceof Error && error.name === 'TutorError');
}

export function isAbort(error: unknown): boolean {
  if (error instanceof ModelError) return error.code === 'aborted';
  return error instanceof Error && error.name === 'AbortError';
}

export const NEEDS_MODEL_HINT =
  'Connect a model in Settings to use this. Reviews, script practice and checkpoints work without one.';
