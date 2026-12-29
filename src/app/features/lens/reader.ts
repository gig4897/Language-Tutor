/**
 * THE SEAM: one function that takes an image and returns a `LensResult`.
 *
 * Today the only reader is the learner's connected model, through `tutor.lens`. An offline OCR
 * fallback for printed text belongs here and nowhere else: when the tutor throws `ModelError`
 * with code 'unsupported' (no model, or one that cannot see) and `request.mode === 'text'`, run
 * the OCR, pass its lines through `tutor.annotate`, and return them with `via: 'ocr-fallback'`.
 * The screen already words its "who read this" line from `via`, and nothing else changes.
 */
import type { LangCode, LearnerState, LensResult, Tutor } from '@/contracts';

export interface LensRequest {
  mode: 'text' | 'object';
  /** A data: URL (JPEG), already downscaled. */
  imageDataUrl: string;
  lang: LangCode;
  state: LearnerState;
  /** Aborted when the learner cancels, so the model is not kept busy for nobody. */
  signal?: AbortSignal;
}

export type LensReader = (request: LensRequest) => Promise<LensResult>;

export function createLensReader(tutor: Pick<Tutor, 'lens'>): LensReader {
  return (request) => tutor.lens(request);
}

export type LensProblemKind = 'needs-vision' | 'failed';

export interface LensProblem {
  kind: LensProblemKind;
  /** What went wrong, in a sentence. */
  message: string;
  /** What to do next. */
  hint?: string;
}

interface ModelErrorLike {
  name: string;
  code: string;
  message: string;
  hint?: string;
}

function isModelError(error: unknown): error is ModelErrorLike {
  return Boolean(error) && typeof error === 'object' && (error as { name?: unknown }).name === 'ModelError' && typeof (error as { code?: unknown }).code === 'string';
}

/** A calm, specific message for whatever stopped a capture from being read. */
export function lensProblem(error: unknown, mode: 'text' | 'object'): LensProblem {
  if (isModelError(error)) {
    if (error.code === 'unsupported') return { kind: 'needs-vision', message: error.message, hint: error.hint };
    if (error.code === 'bad-output') {
      return {
        kind: 'failed',
        message: mode === 'text' ? 'The model could not read that picture.' : 'The model could not tell what that is.',
        hint: error.hint ?? (mode === 'text' ? 'Try again with the words filling the frame, in good light.' : 'Try again with the thing in the middle of the frame, in good light.'),
      };
    }
    return { kind: 'failed', message: error.message, hint: error.hint };
  }
  return { kind: 'failed', message: 'The picture could not be read just now.', hint: 'Your photo is still here. Check the connection and try again.' };
}

/** "Read by your connected model — it can make mistakes." */
export function viaLine(result: Pick<LensResult, 'via' | 'mode'>, modelLabel: string | null): string {
  const verb = result.mode === 'text' ? 'Read' : 'Named';
  if (result.via === 'ocr-fallback') return `${verb} on this device, without a model. It can make mistakes.`;
  return `${verb} by your connected model${modelLabel ? ` (${modelLabel})` : ''}. It can make mistakes.`;
}
