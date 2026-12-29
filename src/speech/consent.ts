/**
 * The learner's answer to "may this app use your browser's own speech service?".
 *
 * Two browser features send data to the browser's vendor rather than to the model the learner
 * connected: built-in speech recognition (the learner's voice goes to Google or Microsoft in
 * Chrome and Edge) and network voices (the tutor's text does). The app promises that what the
 * learner says and reads goes only to the model they chose, so neither is used until the
 * learner has said yes — separately for listening and for speaking. The answer is kept on this
 * device only and is never synced.
 */
import type { VendorSpeech } from '@/contracts/speech';
import type { SpeechEnv } from './env';

export const CONSENT_KEY = 'continuo.speech-consent.v1';
export type ConsentAnswer = 'granted' | 'denied' | 'unset';

type Stored = Partial<Record<VendorSpeech, 'granted' | 'denied'>>;

export class VendorConsent {
  private answers: Stored = {};
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SpeechEnv['storage']) {
    try {
      const raw = storage?.getItem(CONSENT_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        for (const kind of ['listen', 'speak'] as const) {
          const answer = (parsed as Record<string, unknown>)[kind];
          if (answer === 'granted' || answer === 'denied') this.answers[kind] = answer;
        }
      }
    } catch {
      /* unreadable storage means nobody has agreed to anything */
    }
  }

  get(kind: VendorSpeech): ConsentAnswer {
    return this.answers[kind] ?? 'unset';
  }

  granted(kind: VendorSpeech): boolean {
    return this.answers[kind] === 'granted';
  }

  set(kind: VendorSpeech, granted: boolean): void {
    const answer = granted ? 'granted' : 'denied';
    if (this.answers[kind] === answer) return;
    this.answers = { ...this.answers, [kind]: answer };
    try {
      this.storage?.setItem(CONSENT_KEY, JSON.stringify(this.answers));
    } catch {
      /* private mode or a full disk: the answer still holds for this visit */
    }
    for (const listener of [...this.listeners]) listener();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
