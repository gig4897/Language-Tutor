/**
 * One timed open prompt, spoken — or written, when there is no microphone. Mild time pressure
 * only: the clock is shown quietly, recording stops by itself at the limit, and a typed answer
 * is never cut off mid-sentence.
 */
import { useEffect, useRef, useState } from 'react';
import { LANGUAGES } from '@/contracts/languages';
import type { LangCode, Text } from '@/contracts';
import { Button, useA11yPref } from '@/ui';
import { Composer } from '../task/shared/Composer';
import { useLiveSpeechStatus } from '../task/shared/useListen';
import type { OpenAnswer } from './scoring';
import { StepHeader } from './StepHeader';

/** How long the learner speaks for, at most. */
export const SPEAKING_MS = 45_000;
/** Writing takes longer than saying. */
export const WRITING_MS = 90_000;

export interface SpeakingStepProps {
  lang: LangCode;
  prompt: Text;
  onActivity: () => void;
  onDone: (answer: OpenAnswer) => void;
  onSkip: () => void;
}

const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export function SpeakingStep({ lang, prompt, onActivity, onDone, onSkip }: SpeakingStepProps) {
  const name = LANGUAGES[lang].name;
  // Only used to word the instructions and set the clock; the composer owns the recording itself.
  const status = useLiveSpeechStatus(lang);
  const noMic = useA11yPref('noMic');
  const canListen = !noMic && status?.canListen === true;
  const limit = canListen ? SPEAKING_MS : WRITING_MS;
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const begun = useRef(false);

  const begin = () => {
    onActivity();
    if (begun.current) return;
    begun.current = true;
    setStartedAt(Date.now());
  };

  useEffect(() => {
    if (startedAt === null) return;
    const tick = () => setLeft(Math.max(0, limit - (Date.now() - startedAt)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [startedAt, limit]);

  const timeUp = left !== null && left <= 0;

  return (
    <div className="flex flex-col gap-5" data-testid="speaking-step">
      <StepHeader label="One short answer" />
      <div>
        <p className="display text-xl text-ink" data-testid="speaking-prompt">
          {prompt.en}
        </p>
        <p className="mt-2 text-base text-muted">
          {canListen
            ? `Answer in ${name}. Say as much as you can — you have about ${Math.round(SPEAKING_MS / 1000)} seconds, and it stops by itself.`
            : `Answer in ${name}. Write as much as you can in about a minute and a half.`}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 text-sm text-muted">
        <span aria-hidden="true" className="tabular-nums" data-testid="clock">
          {clock(left ?? limit)}
        </span>
        <span role="status">{timeUp ? 'That is the time. Finish your sentence and send it.' : ''}</span>
      </div>

      <Composer
        lang={lang}
        prefer="speak"
        multiline
        maxMs={SPEAKING_MS}
        label={`Your answer in ${name}`}
        placeholder={`Your answer in ${name}`}
        sendLabel="Use this answer"
        onActivity={begin}
        onListenStart={begin}
        onSend={(message) => onDone({ text: message.text, via: message.via, ...(message.speech ? { speech: message.speech } : {}) })}
      />

      <Button variant="ghost" size="sm" className="self-start" onClick={onSkip}>
        Skip this part
      </Button>
    </div>
  );
}
