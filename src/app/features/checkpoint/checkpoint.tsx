/**
 * Checkpoint — the three-minute calibration (PLAN §4): yes/no vocabulary with invented words,
 * elicited imitation, and one timed open answer.
 *
 * Framed as what it is: a measurement that sharpens the score, not a test to pass. There is no
 * result screen with grades — only "your score is now more precise" and the range before and
 * after. Everything is recorded with `record.checkpointFinished`; `onDone` is called exactly
 * once (on "Continue" or "Stop here"). "Not now" goes through the stream's session, which is
 * also given, after every answer, the events to keep if the learner leaves part-way.
 */
import { ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { LANGUAGES } from '@/contracts/languages';
import type { CheckpointContent, NewEvent } from '@/contracts';
import { Button, useA11yPref } from '@/ui';
import { useModelConnections } from '../../hooks';
import { useServices } from '../../services';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { ActionRow } from '../task/shared/ActionRow';
import { useActiveTime } from '../task/shared/useActiveTime';
import { useLiveSpeechStatus } from '../task/shared/useListen';
import { ImitationStep } from './ImitationStep';
import { Result } from './Result';
import { checkpointEvents, describeChange, enoughVocab, gradeOpenAnswer, previewRange } from './scoring';
import type { CheckpointAnswers, ImitationAnswer, OpenAnswer, ProductionAnswer, ScoreRange, VocabAnswer } from './scoring';
import { SpeakingStep } from './SpeakingStep';
import { VocabStep } from './VocabStep';

type Step = 'intro' | 'vocab' | 'imitation' | 'speaking' | 'result';

/** Waiting for the model to read the open answer is capped: the check is meant to take three minutes. */
export const GRADING_TIMEOUT_MS = 60_000;

export default function CheckpointActivity({ plan, content, state: learner, context, onDone }: ActivityProps<CheckpointContent>) {
  const services = useServices();
  const { tutor } = services;
  const lang = plan.lang;
  const name = LANGUAGES[lang].name;
  const time = useActiveTime();
  const noAudio = useA11yPref('noAudio');
  const noMic = useA11yPref('noMic');
  const status = useLiveSpeechStatus(lang);
  const { connected: hasModel, loading: modelLoading } = useModelConnections();
  const session = useActivitySession();

  const canHear = !noAudio && status?.canSpeak === true;
  const canListen = !noMic && status?.canListen === true;
  const hasImitation = content.imitation.length > 0 && canHear;
  const hasSpeaking = hasModel && content.speakingPrompt.en.trim().length > 0;
  const showRom = content.vocab.length > 0 && content.vocab.every((word) => !!word.rom);

  const [step, setStep] = useState<Step>('intro');
  /** The parts this run includes, fixed when the learner presses Begin. */
  const [parts, setParts] = useState<{ imitation: boolean; speaking: boolean }>({ imitation: false, speaking: false });
  const [after, setAfter] = useState<ScoreRange | null | undefined>(undefined);
  const [grading, setGrading] = useState(false);

  const answers = useRef<{ vocab: VocabAnswer[]; imitation: ImitationAnswer[]; production?: ProductionAnswer }>({ vocab: [], imitation: [] });
  const built = useRef<NewEvent[] | null>(null);
  const finished = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const before: ScoreRange = { score: learner.fluency.score, lo: learner.fluency.lo, hi: learner.fluency.hi };
  const latest = useRef({ plan, learner, onDone });
  latest.current = { plan, learner, onDone };

  const eventsFor = useCallback(
    (completed: boolean): NewEvent[] => {
      const now = latest.current;
      const given: CheckpointAnswers = answers.current;
      return checkpointEvents({ plan: now.plan, state: now.learner, answers: given, ms: time.total(), completed, now: Date.now() });
    },
    [time],
  );

  const finish = useCallback(
    (completed: boolean) => {
      if (finished.current) return;
      finished.current = true;
      const anything = answers.current.vocab.length > 0 || answers.current.imitation.length > 0;
      // The events shown in the preview are the ones recorded (same timestamps, same content).
      const events = completed && built.current ? built.current : anything ? eventsFor(completed) : [];
      latest.current.onDone({ events, completed });
    },
    [eventsFor],
  );

  /** After each answer: what to keep if the learner leaves now, and the line it folds into. */
  const progress = (update: Partial<{ vocab: VocabAnswer[]; imitation: ImitationAnswer[] }>) => {
    Object.assign(answers.current, update);
    if (finished.current) return;
    const { vocab, imitation } = answers.current;
    session.describe(`${vocab.length} ${vocab.length === 1 ? 'word' : 'words'}${imitation.length > 0 ? `, ${imitation.length} ${imitation.length === 1 ? 'sentence' : 'sentences'}` : ''}`);
    session.checkpoint(eventsFor(false));
  };

  // Each new step starts at its top, with focus on the step for screen readers.
  useEffect(() => {
    if (step === 'intro') return;
    const node = root.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    if (typeof node.scrollIntoView === 'function' && node.getBoundingClientRect().top < 0) node.scrollIntoView({ block: 'start' });
  }, [step]);

  /** Build the events, then work out the range they lead to. */
  const conclude = useCallback(async () => {
    setStep('result');
    const events = eventsFor(true);
    built.current = events;
    session.checkpoint(events);
    const range = await previewRange(services, lang, events);
    // The line this folds into says what happened — and claims precision only if it was gained.
    const fluency = latest.current.learner.fluency;
    const change = describeChange({ score: fluency.score, lo: fluency.lo, hi: fluency.hi }, range);
    session.describe(!enoughVocab(answers.current.vocab) ? 'Not enough answers to count this time' : change === 'sharper' ? 'Your score is more precise' : change === 'updated' ? 'Your score was brought up to date' : 'Answers recorded');
    setAfter(range);
  }, [eventsFor, lang, services, session]);

  const afterVocab = (vocab: VocabAnswer[], included = parts) => {
    answers.current.vocab = vocab;
    if (included.imitation) setStep('imitation');
    else if (included.speaking) setStep('speaking');
    else void conclude();
  };

  const afterImitation = (imitation: ImitationAnswer[]) => {
    answers.current.imitation = imitation;
    if (parts.speaking) setStep('speaking');
    else void conclude();
  };

  const afterSpeaking = async (answer: OpenAnswer | null) => {
    time.touch();
    if (!answer) {
      void conclude();
      return;
    }
    setGrading(true);
    setStep('result');
    try {
      const graded = await Promise.race([
        gradeOpenAnswer({ tutor, lang, prompt: content.speakingPrompt, answer, state: learner, context }),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), GRADING_TIMEOUT_MS)),
      ]);
      if (graded) answers.current.production = graded;
    } catch {
      // The model could not grade it: the check simply goes without this part.
    }
    if (finished.current) return;
    setGrading(false);
    await conclude();
  };

  const stop = () => {
    time.touch();
    finish(false);
  };

  if (step === 'intro') {
    const imitationNote = content.imitation.length === 0 ? null : !canHear && status !== null ? 'The listen-and-repeat part is left out, because audio is off or there is no voice for this language here.' : null;
    const speakingNote = !modelLoading && !hasModel ? 'With a model connected, the check also looks at one short answer in your own words.' : null;
    return (
      <div className="flex flex-col gap-5" data-testid="checkpoint-intro">
        <div>
          <h3 className="display text-2xl text-ink">A three-minute check</h3>
          <p className="mt-2 text-base text-ink">This is a measurement, not a test to pass. It makes your score more precise — nothing is marked right or wrong, and honest answers are the useful ones.</p>
        </div>
        <ol className="flex flex-col gap-3">
          <IntroPart n={1} title="Words">
            Say whether you know what each one means. A few are invented, so only say yes when you are sure.
          </IntroPart>
          {hasImitation ? (
            <IntroPart n={2} title="Listen and repeat">
              {canListen ? 'Hear a sentence once, then say it back.' : 'Hear a sentence once, then type what you heard.'}
            </IntroPart>
          ) : null}
          {hasSpeaking ? (
            <IntroPart n={hasImitation ? 3 : 2} title="One short answer">
              {canListen ? `Say a little about something in ${name}. Your model reads it to place your speaking.` : `Write a little about something in ${name}. Your model reads it to place your writing.`}
            </IntroPart>
          ) : null}
        </ol>
        {imitationNote || speakingNote ? (
          <p className="text-sm text-muted">
            {imitationNote} {speakingNote}
          </p>
        ) : null}
        <ActionRow>
          <Button variant="ghost" onClick={() => session.setAside()}>
            Not now
          </Button>
          <Button
            trailing={<ArrowRight className="size-5" />}
            onClick={() => {
              time.touch();
              const included = { imitation: hasImitation, speaking: hasSpeaking };
              setParts(included);
              // A pack with no words to ask about (it should not happen) goes straight to the next part.
              if (content.vocab.length > 0) setStep('vocab');
              else afterVocab([], included);
            }}
          >
            Begin
          </Button>
        </ActionRow>
      </div>
    );
  }

  return (
    <div ref={root} tabIndex={-1} className="focus:outline-none" role="group" aria-label="Checkpoint">
      {step === 'vocab' ? (
        <VocabStep
          lang={lang}
          words={content.vocab}
          showRom={showRom}
          onActivity={time.touch}
          onProgress={(vocab) => progress({ vocab })}
          onDone={(vocab) => afterVocab(vocab)}
          onStop={(vocab) => {
            answers.current.vocab = vocab;
            stop();
          }}
        />
      ) : null}
      {step === 'imitation' ? (
        <ImitationStep
          lang={lang}
          sentences={content.imitation}
          onActivity={time.touch}
          onProgress={(imitation) => progress({ imitation })}
          onDone={afterImitation}
          onStop={(imitation) => {
            answers.current.imitation = imitation;
            stop();
          }}
        />
      ) : null}
      {step === 'speaking' ? <SpeakingStep lang={lang} prompt={content.speakingPrompt} onActivity={time.touch} onDone={(answer) => void afterSpeaking(answer)} onSkip={() => void afterSpeaking(null)} /> : null}
      {step === 'result' ? (
        <Result
          before={before}
          after={after}
          change={describeChange(before, after ?? null)}
          grading={grading}
          tooFew={!enoughVocab(answers.current.vocab)}
          onContinue={() => {
            time.touch();
            finish(true);
          }}
        />
      ) : null}
    </div>
  );
}

function IntroPart({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span aria-hidden="true" className="numeral mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-sunken text-sm text-ink">
        {n}
      </span>
      <div className="min-w-0">
        <p className="font-semibold text-ink">{title}</p>
        <p className="text-base text-muted">{children}</p>
      </div>
    </li>
  );
}
