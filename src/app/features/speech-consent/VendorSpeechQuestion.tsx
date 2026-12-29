/**
 * The one-time question about the browser's own speech service.
 *
 * Chrome and Edge can turn speech into text, and can speak with "network" voices — but both
 * work on the browser maker's servers, so the learner's audio (or the tutor's text) leaves the
 * device for a company that is not the model they connected. The speech hub therefore uses
 * neither until the learner has said yes (`SpeechStatus.listenNeedsConsent` /
 * `speakNeedsConsent`). This component asks, once, at the moment the microphone or the tutor's
 * voice is first wanted, and records the answer with `speech.setVendorConsent`. Typing and
 * reading always work, whatever the answer; it can be changed in Settings › About and privacy.
 *
 * It renders nothing when there is nothing to ask: the route is not the browser's, the answer
 * has been given, or the microphone / audio is switched off in the accessibility settings.
 */
import { useId, useState } from 'react';
import type { LangCode, VendorSpeech } from '@/contracts';
import { Button, cn, useA11yPref } from '@/ui';
import { useServices } from '../../services';
import { useLiveSpeechStatus } from '../stream/capabilities';

export const VENDOR_SPEECH_COPY: Record<VendorSpeech, { question: string; yes: string; no: string; label: string }> = {
  listen: {
    label: 'Use your browser’s speech recognition?',
    question:
      'Your browser can turn speech into text, but it does that on its maker’s servers (Google for Chrome, Microsoft for Edge). Use it? You can type instead, or connect a provider that transcribes speech.',
    yes: 'Use the browser’s',
    no: 'Type instead',
  },
  speak: {
    label: 'Use your browser’s voice?',
    question:
      'Your browser can read the tutor’s words aloud, but the only voice it has for this language works on its maker’s servers (Google for Chrome, Microsoft for Edge), so the text is sent there. Use it? You can read instead, or connect a provider that speaks.',
    yes: 'Use the browser’s',
    no: 'Read instead',
  },
};

/** Whether the question for `kind` is still open for this language, and how to answer it. */
export function useVendorSpeechQuestion(lang: LangCode, kind: VendorSpeech): { open: boolean; answer: (granted: boolean) => void } {
  const { speech } = useServices();
  const status = useLiveSpeechStatus(lang);
  const off = useA11yPref(kind === 'listen' ? 'noMic' : 'noAudio');
  // Hidden at once on an answer; the hub then reports that consent is no longer needed.
  const [answered, setAnswered] = useState(false);
  const needs = kind === 'listen' ? status?.listenNeedsConsent === true : status?.speakNeedsConsent === true;
  const open = needs && !off && !answered && typeof speech.setVendorConsent === 'function';
  return {
    open,
    answer: (granted) => {
      setAnswered(true);
      speech.setVendorConsent?.(kind, granted);
    },
  };
}

export interface VendorSpeechQuestionProps {
  lang: LangCode;
  kind: VendorSpeech;
  className?: string;
  /** Called after either answer (e.g. to move focus back to the field). */
  onAnswered?: (granted: boolean) => void;
}

export function VendorSpeechQuestion({ lang, kind, className, onAnswered }: VendorSpeechQuestionProps) {
  const { open, answer } = useVendorSpeechQuestion(lang, kind);
  const id = useId();
  if (!open) return null;
  const copy = VENDOR_SPEECH_COPY[kind];
  const choose = (granted: boolean) => {
    answer(granted);
    onAnswered?.(granted);
  };
  return (
    <div role="group" aria-labelledby={id} data-testid={`vendor-speech-${kind}`} className={cn('rounded-lg border border-line bg-surface p-4', className)}>
      <p id={id} className="text-sm text-ink">
        {copy.question}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => choose(true)}>
          {copy.yes}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => choose(false)}>
          {copy.no}
        </Button>
      </div>
    </div>
  );
}
