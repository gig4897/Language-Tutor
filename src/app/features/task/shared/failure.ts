/**
 * Calm, specific words for things that go wrong (a model that cannot be reached, a microphone
 * that is blocked). Every failure names what happened and gives a next step, and none of them
 * loses what the learner has already done.
 */
import { ModelError } from '@/contracts/model';
import { SpeechError } from '@/contracts/speech';

export interface Failure {
  /** What happened, in a few words. */
  title: string;
  /** The next step. */
  message: string;
  /** Stable code, for tests and for deciding what to offer. */
  code: string;
}

const MODEL_TITLE: Record<string, string> = {
  auth: 'Your model did not accept the key',
  quota: 'Your model is not taking requests right now',
  network: 'Your model could not be reached',
  permission: 'The browser blocked the way to your model',
  'model-not-found': 'The model was not found',
  'context-length': 'That was too much for this model',
  'bad-output': 'The model did not give a usable reply',
  unsupported: 'This model cannot do that',
  refused: 'The model declined to reply',
  unavailable: 'The model service is busy',
  unknown: 'The reply did not arrive',
};

const SPEECH_TITLE: Record<string, string> = {
  'mic-denied': 'The microphone is blocked',
  'mic-unavailable': 'No microphone was found',
  'no-recognizer': 'Speech input is not available here',
  'no-voice': 'There is no voice for this language here',
  network: 'The speech service could not be reached',
  auth: 'The speech service did not accept the key',
  quota: 'The speech service is busy',
  'needs-gesture': 'Audio is waiting for a tap',
  unknown: 'That recording could not be used',
};

/** Whether an error only says "this was stopped on purpose". */
export function isAbort(error: unknown): boolean {
  if (error instanceof ModelError || error instanceof SpeechError) return error.code === 'aborted';
  return error instanceof Error && error.name === 'AbortError';
}

/** Errors with a `hint` (ModelError, SpeechError, the tutor's own) carry a plain next step. */
function hintOf(error: unknown): string | undefined {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return typeof hint === 'string' && hint.trim() ? hint.trim() : undefined;
}

export function describeFailure(error: unknown, fallback: { title: string; message: string }): Failure {
  if (error instanceof ModelError) {
    return { code: error.code, title: MODEL_TITLE[error.code] ?? fallback.title, message: hintOf(error) ?? fallback.message };
  }
  if (error instanceof SpeechError) {
    return { code: error.code, title: SPEECH_TITLE[error.code] ?? fallback.title, message: hintOf(error) ?? fallback.message };
  }
  const code = typeof (error as { code?: unknown } | null)?.code === 'string' ? (error as { code: string }).code : 'unknown';
  if (code === 'needs-model') {
    return { code, title: 'No model is connected', message: hintOf(error) ?? 'Connect a model in Settings to have a conversation. Reviews and script practice work without one.' };
  }
  return { code, title: fallback.title, message: hintOf(error) ?? fallback.message };
}

/** A speech failure after which asking again will not help: offer typing for the rest of the activity. */
export function micIsGone(code: string): boolean {
  return code === 'mic-denied' || code === 'mic-unavailable' || code === 'no-recognizer';
}
