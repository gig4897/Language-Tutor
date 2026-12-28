/**
 * Elicited imitation: hear a sentence once — no text — and say it back. How much of it comes
 * back is a well-studied measure of listening and speaking together. It is scored from the
 * transcript with the speech module's intelligibility check (did a recogniser hear the words —
 * not "how native do you sound"). With no microphone the learner types what they heard, which
 * then counts for listening only.
 */
import { EarOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { CheckpointContent, LangCode } from '@/contracts';
import { checkIntelligibility } from '@/speech';
import { AudioButton, Banner, Button, langAttrs, MicButton, TextField, useA11yPref } from '@/ui';
import type { AudioState } from '@/ui';
import { useServices } from '../../services';
import { describeFailure, isAbort } from '../task/shared/failure';
import type { Failure } from '../task/shared/failure';
import { VendorSpeechQuestion } from '../speech-consent/VendorSpeechQuestion';
import { useListen } from '../task/shared/useListen';
import type { ImitationAnswer } from './scoring';
import { StepHeader } from './StepHeader';

export interface ImitationStepProps {
  lang: LangCode;
  sentences: CheckpointContent['imitation'];
  onActivity: () => void;
  /** Called after every sentence with the answers so far. */
  onProgress?: (answers: ImitationAnswer[]) => void;
  onDone: (answers: ImitationAnswer[]) => void;
  onStop: (answers: ImitationAnswer[]) => void;
}

type Phase = 'ready' | 'playing' | 'respond';

export function ImitationStep({ lang, sentences, onActivity, onProgress, onDone, onStop }: ImitationStepProps) {
  const { speech, tools } = useServices();
  const rate = useA11yPref('speechRate');
  const captions = useA11yPref('captions');
  const attrs = langAttrs(lang);
  const [answers, setAnswers] = useState<ImitationAnswer[]>([]);
  const [phase, setPhase] = useState<Phase>('ready');
  const [audio, setAudio] = useState<AudioState>('idle');
  const [playFailure, setPlayFailure] = useState<Failure | null>(null);
  const [typed, setTyped] = useState('');
  /** Typing was chosen (or forced) for this sentence. */
  const [typing, setTyping] = useState(false);
  const playing = useRef<AbortController | null>(null);
  const index = answers.length;
  const sentence = sentences[index];
  const previous = index > 0 ? sentences[index - 1] : undefined;

  const record = (heard: string, mode: 'spoken' | 'typed') => {
    if (!sentence) return;
    onActivity();
    const score = heard.trim() ? checkIntelligibility(tools, lang, sentence.text, heard).match : 0;
    const next = [...answers, { b: sentence.b, score, mode }];
    setAnswers(next);
    setPhase('ready');
    setTyped('');
    setTyping(false);
    setPlayFailure(null);
    onProgress?.(next);
    if (next.length >= sentences.length) onDone(next);
  };

  const mic = useListen(lang, {
    maxMs: 20_000,
    onTranscript: (transcript) => record(transcript.text, 'spoken'),
  });

  useEffect(
    () => () => {
      playing.current?.abort();
      speech.stop();
    },
    [speech],
  );

  const play = () => {
    if (!sentence || phase !== 'ready') return;
    onActivity();
    const controller = new AbortController();
    playing.current = controller;
    setPlayFailure(null);
    setAudio('loading');
    setPhase('playing');
    speech
      .speak(sentence.text, { lang, rate, signal: controller.signal, onBoundary: () => setAudio('playing') })
      .then(
        () => {
          if (controller.signal.aborted) return;
          setPhase('respond');
        },
        (error: unknown) => {
          if (controller.signal.aborted || isAbort(error)) return;
          // It was not heard, so it may be played again.
          setPlayFailure(describeFailure(error, { title: 'The sentence could not be played', message: 'Try once more.' }));
          setPhase('ready');
        },
      )
      .finally(() => {
        if (playing.current === controller) playing.current = null;
        setAudio('idle');
      });
  };

  const submitTyped = (event: FormEvent) => {
    event.preventDefault();
    record(typed, 'typed');
  };

  if (!sentence) return null;
  const useKeyboard = typing || !mic.available;

  return (
    <div className="flex flex-col gap-5" data-testid="imitation-step" data-phase={phase}>
      <StepHeader label="Listen and repeat" index={index} total={sentences.length} />

      {captions && previous ? (
        <p className="text-sm text-muted" data-testid="previous-sentence">
          The last one was{' '}
          <span className="tl tl-sm text-ink" {...attrs}>
            {previous.text}
          </span>{' '}
          — {previous.en}
        </p>
      ) : null}

      {phase !== 'respond' ? (
        <div className="flex flex-col items-center gap-4 rounded-lg bg-sunken px-4 py-7 text-center">
          <p className="max-w-sm text-base text-ink">
            {phase === 'ready' ? `You will hear a sentence once. Then ${useKeyboard ? 'type what you heard' : 'say it back'}, as closely as you can.` : 'Listen…'}
          </p>
          <AudioButton size="lg" variant="primary" label="Play the sentence" state={phase === 'ready' ? 'idle' : audio === 'idle' ? 'loading' : audio} onPlay={play} />
        </div>
      ) : useKeyboard ? (
        <form onSubmit={submitTyped} className="flex flex-col gap-3">
          <p className="text-base text-ink">Type what you heard.</p>
          <TextField
            label="What you heard"
            hideLabel
            size="lg"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              onActivity();
            }}
            placeholder="What you heard"
            lang={attrs.lang}
            dir="auto"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            enterKeyHint="done"
          />
          <VendorSpeechQuestion lang={lang} kind="listen" />
          {!mic.available && mic.unavailableReason && !mic.needsConsent ? <p className="text-sm text-muted">{mic.unavailableReason}</p> : null}
          <Button type="submit" className="self-end" disabled={!typed.trim()}>
            Done
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <MicButton
            size="md"
            state={mic.state}
            level={mic.level}
            prompt="Now say it back"
            onStart={() => {
              onActivity();
              mic.start();
            }}
            onStop={mic.stop}
            onTypeInstead={() => {
              mic.cancel();
              mic.dismissFailure();
              setTyping(true);
            }}
          />
          {mic.failure ? (
            <Banner tone="info" title={mic.failure.title} live onDismiss={mic.dismissFailure}>
              {mic.failure.message}
            </Banner>
          ) : null}
        </div>
      )}

      {playFailure ? (
        <Banner tone="info" title={playFailure.title} live>
          {playFailure.message}
        </Banner>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {phase === 'respond' ? (
          <Button variant="ghost" size="sm" leading={<EarOff className="size-4" />} onClick={() => record('', useKeyboard ? 'typed' : 'spoken')}>
            I did not catch it
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          className="ms-auto"
          onClick={() => {
            playing.current?.abort();
            mic.cancel();
            onStop(answers);
          }}
        >
          Stop here
        </Button>
      </div>
    </div>
  );
}
