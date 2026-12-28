/**
 * Perception — high-variability training on one hard sound contrast (rule 9).
 *
 * Each trial plays ONE word of a minimal pair, in a voice that changes from trial to trial
 * (the `voice` index the tutor assigns), and the learner picks which word it was. Feedback is
 * immediate. If the device has a single voice for the language the drill still runs, and says
 * so. The whole block is recorded once, with `record.perceptionFinished`.
 */
import { ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LangCode, PerceptionContent, Text } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { record } from '@/engine';
import { AudioButton, Button } from '@/ui';
import { useAbilities } from '../stream/capabilities';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { ChoiceList } from './shared/ChoiceList';
import { useActiveClock } from './shared/clock';
import { ActivityFooter, Instruction, NotNow, StepCount, TargetLine, useShowRomanization, Verdict } from './shared/layout';
import { usePlayer } from './shared/player';

type Trial = PerceptionContent['trials'][number];

/** How long the result of a trial stays up before the next word plays. */
const PAUSE_RIGHT_MS = 900;
const PAUSE_WRONG_MS = 1900;

export default function PerceptionActivity({ plan, content, state, onDone }: ActivityProps<PerceptionContent>) {
  const lang = plan.lang;
  const abilities = useAbilities(lang);
  const session = useActivitySession();
  const clock = useActiveClock();
  const player = usePlayer(lang);
  const showRom = useShowRomanization(lang, plan.constraints.romanization);
  const trials: Trial[] = content.trials;

  const [phase, setPhase] = useState<'intro' | 'trials' | 'result'>('intro');
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Array<{ correct: boolean; ms: number }>>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const trialStart = useRef(0);
  const finished = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const trial = trials[index];
  const right = results.filter((result) => result.correct).length;

  const build = useCallback(
    (list: ReadonlyArray<{ correct: boolean; ms: number }>, completed: boolean) => record.perceptionFinished({ plan, state, trials: [...list], ms: clock.elapsed(), completed, now: Date.now() }),
    [clock, plan, state],
  );

  useEffect(() => {
    if (finished.current || results.length === 0) return;
    session.describe(`${results.filter((result) => result.correct).length} of ${results.length} heard right`);
    session.checkpoint(build(results, false));
  }, [build, results, session]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const play = useCallback(
    (at: number) => {
      const next = trials[at];
      if (!next) return;
      trialStart.current = clock.elapsed();
      void player.play(`t${at}`, next.play.text, next.voice === undefined ? {} : { voice: next.voice });
    },
    [clock, player, trials],
  );

  const start = () => {
    setPhase('trials');
    play(0);
  };

  const next = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setChosen(null);
    if (index + 1 < trials.length) {
      setIndex(index + 1);
      play(index + 1);
    } else {
      player.stop();
      setPhase('result');
    }
  };

  const choose = (option: number) => {
    if (!trial || chosen !== null) return;
    clock.touch();
    const correct = option === trial.answerIndex;
    setChosen(option);
    setResults((list) => [...list, { correct, ms: Math.max(0, clock.elapsed() - trialStart.current) }]);
    timer.current = setTimeout(next, correct ? PAUSE_RIGHT_MS : PAUSE_WRONG_MS);
  };

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    session.describe(`${right} of ${results.length} heard right`);
    onDone({ events: build(results, true), completed: true });
  };

  const option = (text: Text) => (
    <span className="flex flex-col items-center gap-0.5">
      <TargetLine text={text} lang={lang} size="md" rom={showRom} align="center" as="span" />
      <span className="text-sm text-muted" lang="en">
        {text.en}
      </span>
    </span>
  );

  if (!abilities.canListen && abilities.ready) {
    return (
      <div>
        <h3 className="text-xl text-ink">{content.contrast.title}</h3>
        <Instruction className="mt-3">This one is done by ear, and there is no sound to play it with right now. It will come back when there is.</Instruction>
        <ActivityFooter>
          <NotNow label="Carry on" />
        </ActivityFooter>
      </div>
    );
  }

  return (
    <div>
      {phase === 'trials' ? (
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="eyebrow">Listen and choose</p>
          <StepCount step={index + 1} total={trials.length} noun="Word" />
        </div>
      ) : (
        <h3 className="mb-3 text-xl text-ink">{content.contrast.title}</h3>
      )}

      {phase === 'intro' ? (
        <div className="flex flex-col gap-3">
          <p className="text-base text-ink">{content.contrast.tip}</p>
          <p className="text-sm text-muted">
            You will hear one word at a time. Pick the one you heard. {trials.length} words, about {plan.estMinutes} {plan.estMinutes === 1 ? 'minute' : 'minutes'}.
          </p>
          {abilities.voiceCount < 2 ? (
            <p className="text-sm text-muted">
              This device has one {LANGUAGES[lang].name} voice, so every word comes in the same voice. Several voices train the ear better; a model provider with speech adds them.
            </p>
          ) : null}
        </div>
      ) : null}

      {phase === 'trials' && trial ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-3 py-2">
            <AudioButton size="lg" variant="primary" label="Play the word again" state={player.stateOf(`t${index}`)} onPlay={() => play(index)} onStop={player.stop} />
            <Instruction id="perception-q" className="text-center">
              Which word did you hear?
            </Instruction>
          </div>
          <ChoiceList labelledBy="perception-q" layout="tiles" options={[option(trial.options[0]), option(trial.options[1])]} chosen={chosen} answer={trial.answerIndex} onChoose={choose} />
          <p role="status" className="min-h-6 text-center text-sm text-muted">
            {chosen === null ? '' : chosen === trial.answerIndex ? 'Yes.' : `It was ${trial.options[trial.answerIndex].rom ?? trial.options[trial.answerIndex].text}.`}
          </p>
          {player.problem ? (
            <p role="status" className="text-center text-sm text-muted">
              {player.problem}
            </p>
          ) : null}
        </div>
      ) : null}

      {phase === 'result' ? <PerceptionResult right={right} total={results.length} tip={content.contrast.tip} lang={lang} /> : null}

      <ActivityFooter quiet={phase === 'trials'}>
        {phase === 'intro' ? (
          <>
            <NotNow />
            <Button onClick={start}>Start listening</Button>
          </>
        ) : phase === 'trials' ? (
          <NotNow label="Stop here" />
        ) : (
          <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={finish}>
            Continue
          </Button>
        )}
      </ActivityFooter>
    </div>
  );
}

function PerceptionResult({ right, total, tip }: { right: number; total: number; tip: string; lang: LangCode }) {
  const share = total > 0 ? right / total : 0;
  const tone = share >= 0.85 ? 'right' : 'info';
  const title = `${right} of ${total} heard right.`;
  return (
    <Verdict tone={tone} title={title}>
      {share >= 0.85
        ? 'Your ear has this pair. It will be checked again later, in other voices.'
        : share >= 0.7
          ? 'Getting there. It comes back soon, and it gets easier each time.'
          : `This pair is hard for English speakers at first — that is normal. ${tip}`}
    </Verdict>
  );
}
