import { LANGUAGES } from '@/contracts/languages';
import { ModelError } from '@/contracts/model';
import { SpeechError } from '@/contracts/speech';
import type { LangCode } from '@/contracts/languages';
import type { SpeechErrorCode } from '@/contracts/speech';

/** Short, plain-language next steps. Speech never blocks progress, so most end in "type instead". */
export const HINTS = {
  micDenied:
    'The microphone is turned off for this site. You can allow it in your browser settings, or type your answer.',
  micUnavailable: 'No microphone was found. You can type your answer instead.',
  noRecognizer: "Speech input isn't available here. You can type your answer instead.",
  network: "Couldn't reach the speech service. Check your connection and try again.",
  auth: "Your provider didn't accept the key. Check the connection in Settings.",
  busy: 'Your provider is limiting requests right now. Try again in a moment.',
  gesture: 'Tap the speaker to hear it.',
  playback: "The audio couldn't be played. Try again.",
  noVoice(lang: LangCode): string {
    return `This device has no ${LANGUAGES[lang].name} voice. A provider with speech adds one.`;
  },
} as const;

export function aborted(): SpeechError {
  return new SpeechError('aborted', 'Speech was stopped.');
}

export function isAborted(error: unknown): boolean {
  return error instanceof SpeechError && error.code === 'aborted';
}

/** The failure was the browser refusing to play sound before the learner has tapped. */
export function needsGesture(error: unknown): boolean {
  return error instanceof SpeechError && error.hint === HINTS.gesture;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw aborted();
}

/** Turn anything thrown along the way into a SpeechError the UI can show. */
export function toSpeechError(error: unknown, fallback: SpeechErrorCode = 'unknown'): SpeechError {
  if (error instanceof SpeechError) return error;
  if (error instanceof ModelError) {
    switch (error.code) {
      case 'auth':
        return new SpeechError('auth', error.message, error.hint ?? HINTS.auth);
      case 'network':
      case 'permission':
        return new SpeechError('network', error.message, error.hint ?? HINTS.network);
      case 'aborted':
        return aborted();
      case 'quota':
        return new SpeechError('unknown', error.message, error.hint ?? HINTS.busy);
      default:
        return new SpeechError(fallback, error.message, error.hint);
    }
  }
  const name = (error as { name?: unknown } | null)?.name;
  const message = error instanceof Error ? error.message : String(error);
  if (name === 'AbortError') return aborted();
  // fetch() rejects with a TypeError when the host is unreachable, blocked by CORS or offline.
  if (error instanceof TypeError) return new SpeechError('network', message, HINTS.network);
  return new SpeechError(fallback, message);
}

/** getUserMedia failures → mic-denied / mic-unavailable. */
export function micError(error: unknown): SpeechError {
  if (error instanceof SpeechError) return error;
  const name = (error as { name?: unknown } | null)?.name;
  const message = error instanceof Error ? error.message : 'The microphone could not be opened.';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return new SpeechError('mic-denied', message, HINTS.micDenied);
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'NotReadableError':
    case 'TrackStartError':
    case 'OverconstrainedError':
    case 'AbortError':
      return new SpeechError('mic-unavailable', message, HINTS.micUnavailable);
    default:
      return new SpeechError('mic-unavailable', message, HINTS.micUnavailable);
  }
}

/** A failed HTTP response from a provider's speech endpoint. */
export function httpError(status: number, kind: 'tts' | 'stt', lang: LangCode): SpeechError {
  const what = kind === 'tts' ? 'Speech request' : 'Transcription request';
  if (status === 401 || status === 403)
    return new SpeechError('auth', `${what} was refused (${status}).`, HINTS.auth);
  if (isNotServed(status)) {
    return kind === 'tts'
      ? new SpeechError(
          'no-voice',
          `This provider has no speech endpoint (${status}).`,
          HINTS.noVoice(lang),
        )
      : new SpeechError(
          'no-recognizer',
          `This provider has no transcription endpoint (${status}).`,
          HINTS.noRecognizer,
        );
  }
  if (status === 429)
    return new SpeechError('unknown', `${what} was rate-limited (429).`, HINTS.busy);
  if (status >= 500)
    return new SpeechError('network', `${what} failed (${status}).`, HINTS.network);
  return new SpeechError('unknown', `${what} failed (${status}).`);
}

/** Statuses that mean "this server does not serve that path at all". */
export function isNotServed(status: number): boolean {
  return status === 404 || status === 405 || status === 501;
}

/** Keeps a rejected promise from being reported as unhandled when the caller fires and forgets. */
export function quiet<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined);
  return promise;
}
