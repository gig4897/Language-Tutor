/**
 * For the fake speech hubs used in component tests: the vendor-consent half of the SpeechHub
 * contract, behaving as the contract says the real hub does — a route that only the browser's
 * own service can serve is unusable until the learner says yes, asks while the answer is unset,
 * and never asks again once it is given.
 */
import type { SpeechStatus, VendorSpeech } from '@/contracts';

export type VendorAnswer = 'granted' | 'denied' | 'unset';

export interface VendorConsentFake {
  vendorConsent(kind: VendorSpeech): VendorAnswer;
  setVendorConsent(kind: VendorSpeech, granted: boolean): void;
  /** The status the hub would report, given what it could do if every route were allowed. */
  apply(status: SpeechStatus): SpeechStatus;
  subscribe(listener: () => void): () => void;
  /** Every answer given, in order. */
  answers: Array<[VendorSpeech, boolean]>;
}

export function vendorConsentFake(vendorOnly: Partial<Record<VendorSpeech, boolean>> = {}, initial: Partial<Record<VendorSpeech, VendorAnswer>> = {}): VendorConsentFake {
  const state: Record<VendorSpeech, VendorAnswer> = { listen: initial.listen ?? 'unset', speak: initial.speak ?? 'unset' };
  const listeners = new Set<() => void>();
  const fake: VendorConsentFake = {
    answers: [],
    vendorConsent: (kind) => state[kind],
    setVendorConsent(kind, granted) {
      fake.answers.push([kind, granted]);
      state[kind] = granted ? 'granted' : 'denied';
      listeners.forEach((listener) => listener());
    },
    apply(status) {
      const next: SpeechStatus = { ...status };
      if (vendorOnly.listen) {
        next.canListen = status.canListen && state.listen === 'granted';
        if (!next.canListen) next.sttProvider = null;
        next.listenNeedsConsent = status.canListen && state.listen === 'unset';
      }
      if (vendorOnly.speak) {
        next.canSpeak = status.canSpeak && state.speak === 'granted';
        if (!next.canSpeak) next.ttsProvider = null;
        next.speakNeedsConsent = status.canSpeak && state.speak === 'unset';
      }
      return next;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return fake;
}
