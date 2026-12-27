import { describe, expect, it } from 'vitest';
import { LANG_CODES } from '@/contracts/languages';
import { ModelError } from '@/contracts/model';
import { SpeechError } from '@/contracts/speech';
import {
  aborted,
  HINTS,
  httpError,
  isAborted,
  isNotServed,
  micError,
  needsGesture,
  quiet,
  throwIfAborted,
  toSpeechError,
} from './errors';

describe('toSpeechError', () => {
  it('passes speech errors through untouched', () => {
    const error = new SpeechError('mic-denied', 'no', 'hint');
    expect(toSpeechError(error)).toBe(error);
  });

  it('translates model-hub errors, keeping their hint', () => {
    expect(toSpeechError(new ModelError('auth', 'bad key', 'Paste it again.'))).toMatchObject({
      code: 'auth',
      hint: 'Paste it again.',
    });
    expect(toSpeechError(new ModelError('auth', 'bad key'))).toMatchObject({
      code: 'auth',
      hint: HINTS.auth,
    });
    expect(toSpeechError(new ModelError('network', 'unreachable')).code).toBe('network');
    expect(toSpeechError(new ModelError('permission', 'local network blocked')).code).toBe(
      'network',
    );
    expect(toSpeechError(new ModelError('quota', 'slow down'))).toMatchObject({
      code: 'unknown',
      hint: HINTS.busy,
    });
    expect(toSpeechError(new ModelError('aborted', 'stopped')).code).toBe('aborted');
    expect(toSpeechError(new ModelError('model-not-found', 'no such model'), 'no-voice').code).toBe(
      'no-voice',
    );
  });

  it('recognises aborts and network failures from fetch', () => {
    expect(toSpeechError(new DOMException('stopped', 'AbortError')).code).toBe('aborted');
    expect(toSpeechError(new TypeError('Failed to fetch'))).toMatchObject({
      code: 'network',
      hint: HINTS.network,
    });
    expect(toSpeechError('odd')).toMatchObject({ code: 'unknown', message: 'odd' });
    expect(toSpeechError(new Error('x'), 'no-recognizer').code).toBe('no-recognizer');
  });
});

describe('error helpers', () => {
  it('maps microphone failures', () => {
    const named = (name: string) => Object.assign(new Error('x'), { name });
    expect(micError(named('NotAllowedError')).code).toBe('mic-denied');
    expect(micError(named('NotFoundError')).code).toBe('mic-unavailable');
    expect(micError(named('SomethingNew')).code).toBe('mic-unavailable');
    expect(micError('weird')).toMatchObject({
      code: 'mic-unavailable',
      hint: HINTS.micUnavailable,
    });
    const original = new SpeechError('aborted', 'x');
    expect(micError(original)).toBe(original);
  });

  it('maps HTTP statuses for both services', () => {
    expect(httpError(404, 'tts', 'bn')).toMatchObject({
      code: 'no-voice',
      hint: HINTS.noVoice('bn'),
    });
    expect(httpError(405, 'stt', 'bn')).toMatchObject({
      code: 'no-recognizer',
      hint: HINTS.noRecognizer,
    });
    expect(httpError(403, 'stt', 'es').code).toBe('auth');
    expect(httpError(502, 'tts', 'es').code).toBe('network');
    expect(httpError(418, 'tts', 'es')).toMatchObject({ code: 'unknown', hint: undefined });
    expect([404, 405, 501].every(isNotServed)).toBe(true);
    expect(isNotServed(400)).toBe(false);
  });

  it('writes every hint as one short, calm sentence or two', () => {
    const hints = [
      HINTS.micDenied,
      HINTS.micUnavailable,
      HINTS.noRecognizer,
      HINTS.network,
      HINTS.auth,
      HINTS.busy,
      HINTS.gesture,
      HINTS.playback,
      ...LANG_CODES.map((lang) => HINTS.noVoice(lang)),
    ];
    for (const hint of hints) {
      expect(hint.length).toBeLessThanOrEqual(120);
      expect(hint).not.toContain('!');
      expect(hint.endsWith('.')).toBe(true);
    }
    expect(HINTS.noVoice('bn')).toContain('Bengali');
  });

  it('identifies aborts and tap-needed failures', () => {
    expect(isAborted(aborted())).toBe(true);
    expect(isAborted(new Error('x'))).toBe(false);
    expect(needsGesture(new SpeechError('unknown', 'x', HINTS.gesture))).toBe(true);
    expect(needsGesture(new SpeechError('unknown', 'x'))).toBe(false);
    const control = new AbortController();
    expect(() => throwIfAborted(control.signal)).not.toThrow();
    control.abort();
    expect(() => throwIfAborted(control.signal)).toThrow(SpeechError);
    expect(() => throwIfAborted(undefined)).not.toThrow();
  });

  it('quiet() keeps the rejection for whoever awaits it', async () => {
    const promise = quiet(Promise.reject(aborted()));
    await expect(promise).rejects.toMatchObject({ code: 'aborted' });
  });
});
