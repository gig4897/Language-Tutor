/**
 * Shadowing and retelling — the speaking half of the fluency strand (rule 8). Everything here
 * is material the learner already knows; nothing new is taught.
 *
 *  shadow  listen to a sentence, then say it. With a microphone the speech module reports
 *          whether a recogniser understood it ("the recogniser understood you") — never an
 *          accent score. Without one: type it, or simply say it and carry on. Never scored:
 *          it is rehearsal, with the sentence in view.
 *  retell  tell back what was just read, in timed rounds that get shorter. Spoken (the
 *          recogniser's words are shown), typed, or aloud to oneself. The FIRST telling, with
 *          the text put away, is the learner producing language of their own: it is graded
 *          against the level descriptions (`tutor.gradeProduction`) and counts towards
 *          speaking, or writing if typed. Later rounds repeat it for speed and are not scored;
 *          nor is a round in which the learner looked at the text, or one said to nobody.
 *
 * Recorded with `record.fluencyFinished`.
 */
import { ArrowRight, Eye, EyeOff, Keyboard, Mic } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FluencyContent, LangCode, ListeningSession, ProductionMeasures, Sentence, TextToken } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { record } from '@/engine';
import { AudioButton, Button, cn, langAttrs, MicButton, ProgressRing, TargetText, TextField } from '@/ui';
import type { MicState } from '@/ui';
import { useServices } from '../../services';
import { VendorSpeechQuestion } from '../speech-consent/VendorSpeechQuestion';
import { useAbilities } from '../stream/capabilities';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { useActiveClock } from './shared/clock';
import { ActivityFooter, Instruction, isEnglish, NotNow, StepCount, TargetLine, useShowRomanization, Verdict } from './shared/layout';
import { usePlayer } from './shared/player';
import type { Player } from './shared/player';
import { SpokenAnswer } from './shared/SpokenAnswer';
import type { SpokenResult } from './shared/SpokenAnswer';

export default function FluencyActivity(props: ActivityProps<FluencyContent>) {
  // The plan decides which half this is; the content is taken as it comes (a text handed over
  // without rounds or a prompt still makes a perfectly good thing to shadow or retell).
  const shadow = props.plan.kind === 'shadow';
  const given = props.content as Partial<FluencyContent>;
  const content: FluencyContent = {
    kind: shadow ? 'shadow' : 'retell',
    sentences: given.sentences ?? [],
    rounds: Array.isArray(given.rounds) && given.rounds.length > 0 ? given.rounds : shadow ? [0] : [60, 45, 30],
    prompt:
      given.prompt ??
      (shadow
        ? { text: 'Listen, then say each sentence yourself.', en: 'Listen, then say each sentence yourself.' }
        : { text: 'Tell it back in your own words. Each round is a little shorter.', en: 'Tell it back in your own words. Each round is a little shorter.' }),
  };
  return shadow ? <Shadow {...props} content={content} /> : <Retell {...props} content={content} />;
}

/** A graded telling: which skill it was given in, and what the grader made of it. */
interface Production {
  skill: 'speaking' | 'writing';
  level: number;
  confidence: number;
  measures: ProductionMeasures;
}

/** How long "Continue" waits for a grade that is still on its way before going on without it. */
const GRADE_WAIT_MS = 8000;

/** What both halves share: the clock, lookups and the events. */
function useFluency({ plan, content, state, onDone }: ActivityProps<FluencyContent>) {
  const session = useActivitySession();
  const clock = useActiveClock();
  const lookedUp = useRef(new Set<string>());
  const finished = useRef(false);
  /** The retell's graded first telling, once there is one. */
  const production = useRef<Production | null>(null);

  const build = useCallback(
    (completed: boolean, upTo = content.sentences.length) =>
      record.fluencyFinished({
        plan,
        state,
        sentences: content.sentences.slice(0, upTo),
        lookedUp: [...lookedUp.current],
        mode: plan.kind === 'shadow' ? 'listen' : 'read',
        ...(production.current ? { production: production.current } : {}),
        ms: clock.elapsed(),
        completed,
        now: Date.now(),
      }),
    [clock, content.sentences, plan, state],
  );

  const onLookup = (token: TextToken) => {
    const id = token.itemIds[0];
    if (id) lookedUp.current.add(id);
  };

  const finish = (summary: string) => {
    if (finished.current) return;
    finished.current = true;
    session.describe(summary);
    onDone({ events: build(true), completed: true });
  };

  return { session, clock, build, onLookup, finish, finished, production };
}

function Prompt({ content, lang, showRom }: { content: FluencyContent; lang: LangCode; showRom: boolean }) {
  const { prompt } = content;
  if (isEnglish(prompt)) return <Instruction>{prompt.text}</Instruction>;
  return (
    <div>
      <TargetLine text={prompt} lang={lang} size="md" rom={showRom} />
      <p className="mt-1 text-base text-muted" lang="en">
        {prompt.en}
      </p>
    </div>
  );
}

/* ───────────────────────────── shadowing ───────────────────────────── */

interface ShadowStep {
  round: number;
  sentence: Sentence;
  index: number;
}

function Shadow(props: ActivityProps<FluencyContent>) {
  const { plan, content } = props;
  const lang = plan.lang;
  const abilities = useAbilities(lang);
  const player = usePlayer(lang);
  const audio = abilities.canListen;
  const showRom = useShowRomanization(lang, plan.constraints.romanization);
  const { session, clock, build, onLookup, finish, finished } = useFluency(props);

  const rounds = Math.max(1, Math.min(2, content.rounds.length || 1));
  const steps = useMemo<ShadowStep[]>(() => Array.from({ length: rounds }, (_, round) => content.sentences.map((sentence, index) => ({ round, sentence, index }))).flat(), [content.sentences, rounds]);

  const [at, setAt] = useState(-1);
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<SpokenResult | null>(null);
  const tally = useRef({ said: 0, understood: 0, checked: 0 });
  const step = at >= 0 ? steps[at] : undefined;

  /** A sentence shown before the voices were known, to be played once they are. */
  const owed = useRef<ShadowStep | null>(null);

  const playStep = useCallback(
    (target: ShadowStep | undefined) => {
      owed.current = target && abilities.checkingSound ? target : null;
      if (!target || !audio) return;
      void player.play(`s${target.round}-${target.index}`, target.sentence.text, { rate: target.round > 0 ? 1.1 : 1 }).then((result) => {
        if (result === 'ended') clock.touch();
      });
    },
    [abilities.checkingSound, audio, clock, player],
  );

  useEffect(() => {
    if (!owed.current || abilities.checkingSound) return;
    playStep(owed.current);
  }, [abilities.checkingSound, playStep]);

  const go = (next: number) => {
    setFeedback(null);
    setAttempt(0);
    if (next >= steps.length) {
      owed.current = null;
      player.stop();
      const { said, understood, checked } = tally.current;
      finish(checked > 0 ? `${said} sentences said, ${understood} of ${checked} understood by the recogniser` : `${said} sentences said aloud`);
      return;
    }
    setAt(next);
    playStep(steps[next]);
    if (next > 0 && !finished.current) session.checkpoint(build(false, Math.min(content.sentences.length, next)));
  };

  const onResult = (result: SpokenResult) => {
    owed.current = null;
    clock.touch();
    tally.current.said += attempt === 0 ? 1 : 0;
    if (result.via === 'self') {
      go(at + 1);
      return;
    }
    tally.current.checked += attempt === 0 ? 1 : 0;
    const ok = result.via === 'mic' ? result.understood : result.correct;
    if (ok) tally.current.understood += 1;
    setFeedback(result);
  };

  const ok = feedback ? (feedback.via === 'mic' ? feedback.understood : feedback.via === 'typed' ? feedback.correct : true) : false;

  return (
    <div>
      {step ? (
        <>
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="eyebrow">{step.round === 0 ? 'Listen, then say it' : 'Once more, a little quicker'}</p>
            <StepCount step={at + 1} total={steps.length} noun="Sentence" />
          </div>
          <div className={cn('flex items-start gap-2', LANGUAGES[lang].dir === 'rtl' && 'flex-row-reverse')}>
            {audio ? (
              <AudioButton className="mt-0.5 shrink-0" label="Play the sentence again" state={player.stateOf(`s${step.round}-${step.index}`)} onPlay={() => playStep(step)} onStop={player.stop} />
            ) : null}
            <TargetText
              className="min-w-0 flex-1"
              sentence={step.sentence}
              lang={lang}
              size="lg"
              romanization={plan.constraints.romanization}
              tokenRomanization={(token) => token.romanization}
              translation="reveal"
              onLookup={onLookup}
              speakingCharIndex={player.activeKey === `s${step.round}-${step.index}` ? player.charIndex : null}
              {...(step.sentence.variety ? { variety: step.sentence.variety } : {})}
            />
          </div>
          {player.problem ? (
            <p role="status" className="mt-3 text-sm text-muted">
              {player.problem}
            </p>
          ) : null}
          <div className="mt-5">
            {feedback ? (
              <ShadowFeedback result={feedback} lang={lang} target={step.sentence.text} />
            ) : (
              <SpokenAnswer
                key={`${at}-${attempt}`}
                lang={lang}
                targets={[step.sentence.text]}
                onResult={onResult}
                selfReport="I said it"
                prompt="Tap, then say the sentence"
                typeLabel="Type the sentence"
              />
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <Prompt content={content} lang={lang} showRom={showRom} />
          <p className="text-sm text-muted">
            {content.sentences.length} {content.sentences.length === 1 ? 'sentence' : 'sentences'} you already know{rounds > 1 ? ', twice through' : ''}.{' '}
            {abilities.canSpeak ? 'After each one you will hear whether a speech recogniser understood you — that is all it can tell.' : (abilities.micReason ?? '')}
            {audio || abilities.checkingSound ? '' : ' There is no sound to play right now, so read each sentence aloud instead.'}
          </p>
        </div>
      )}

      <ActivityFooter quiet={Boolean(step) && !feedback}>
        {!step ? (
          <>
            <NotNow />
            <Button onClick={() => go(0)}>Start</Button>
          </>
        ) : feedback ? (
          <>
            {!ok ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setFeedback(null);
                  setAttempt(attempt + 1);
                  playStep(step);
                }}
              >
                Try it again
              </Button>
            ) : null}
            <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={() => go(at + 1)}>
              {at + 1 < steps.length ? 'Next sentence' : 'Continue'}
            </Button>
          </>
        ) : (
          <NotNow label="Stop here" />
        )}
      </ActivityFooter>
    </div>
  );
}

function ShadowFeedback({ result, lang, target }: { result: SpokenResult; lang: LangCode; target: string }) {
  if (result.via === 'self') return null;
  if (result.via === 'typed') {
    return result.correct ? (
      <Verdict tone="right" title={result.accentOnly ? 'That is the sentence — mind the accents.' : 'That is the sentence.'} />
    ) : (
      <Verdict tone={result.close ? 'close' : 'wrong'} title={result.close ? 'Nearly.' : 'Not quite the same.'}>
        <span className="tl tl-sm" {...langAttrs(lang)}>
          {target}
        </span>
      </Verdict>
    );
  }
  if (result.understood) return <Verdict tone="right" title="The recogniser understood you." />;
  return (
    <Verdict tone="info" title="The recogniser did not catch all of it.">
      <p>
        {result.transcript ? (
          <>
            It heard{' '}
            <span className="tl tl-sm" {...langAttrs(lang)}>
              “{result.transcript}”
            </span>
            .
          </>
        ) : (
          'It heard nothing.'
        )}{' '}
        That says what a machine made of it, not how you sound to a person.
      </p>
      {result.heard.some((word) => !word.ok) ? (
        <p className="mt-1 text-sm text-muted">
          Not caught:{' '}
          {result.heard
            .filter((word) => !word.ok)
            .map((word, i) => (
              <span key={i}>
                {i > 0 ? ', ' : ''}
                <span className="tl tl-sm" {...langAttrs(lang)}>
                  {word.token}
                </span>
              </span>
            ))}
        </p>
      ) : null}
    </Verdict>
  );
}

/* ───────────────────────────── retelling ───────────────────────────── */

type Mode = 'speak' | 'type';

function Retell(props: ActivityProps<FluencyContent>) {
  const { plan, content, state, context } = props;
  const lang = plan.lang;
  const { speech, tutor } = useServices();
  const abilities = useAbilities(lang);
  const player = usePlayer(lang);
  const audio = abilities.canListen ? player : null;
  const showRom = useShowRomanization(lang, plan.constraints.romanization);
  const { session, clock, build, onLookup, finish, finished, production } = useFluency(props);
  const rounds = content.rounds.length > 0 ? content.rounds : [60, 45, 30];

  const [round, setRound] = useState(0);
  const [phase, setPhase] = useState<'read' | 'running' | 'after'>('read');
  const [mode, setMode] = useState<Mode>('speak');
  const [left, setLeft] = useState(0);
  const [peek, setPeek] = useState(false);
  const [typed, setTyped] = useState('');
  const [heard, setHeard] = useState<string | null>(null);
  const [mic, setMic] = useState<MicState>('idle');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const listening = useRef<ListeningSession | null>(null);
  const deadline = useRef(0);
  const alive = useRef(true);
  const running = useRef(false);
  const done = useRef(0);
  /** The first telling is scored; these say what it was and whether it can be. */
  const roundNow = useRef(0);
  const typedNow = useRef('');
  const typing = useRef(false);
  /** The learner looked at the text during the first telling: it is then practice, not a test. */
  const peekedFirst = useRef(false);
  const startedAt = useRef(0);
  /** The round was started before the app knew whether there is a microphone. */
  const micOwed = useRef(false);
  /** Which telling the microphone is open for: one that comes late must not touch the next round. */
  const telling = useRef(0);
  const grading = useRef<{ pending: boolean; settled: Promise<void>; stop: AbortController } | null>(null);
  /** 'none' until a first telling was handed to the grader. */
  const [scoring, setScoring] = useState<'none' | 'speaking' | 'writing'>('none');
  const [wrapping, setWrapping] = useState(false);

  const seconds = rounds[round] ?? rounds[rounds.length - 1] ?? 30;
  const useMic = mode === 'speak' && abilities.canSpeak;
  roundNow.current = round;
  typing.current = mode === 'type';

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      listening.current?.cancel();
      grading.current?.stop.abort();
    };
  }, []);

  /**
   * Hand the first telling to the grader, in the background: the learner goes on to the next
   * round meanwhile. A grade the model could not give (no model, no answer) leaves the retell
   * as the practice it also is.
   */
  const grade = useCallback(
    (text: string, skill: 'speaking' | 'writing', durationMs: number, telling: number) => {
      if (grading.current || telling !== 0 || peekedFirst.current || !text.trim()) return;
      const stop = new AbortController();
      const entry = { pending: true, stop, settled: Promise.resolve() };
      grading.current = entry;
      setScoring(skill);
      entry.settled = tutor
        .gradeProduction({
          lang,
          text: text.trim(),
          prompt: content.prompt.en,
          skill,
          state,
          context,
          ...(skill === 'speaking' && durationMs > 0 ? { timing: { durationMs } } : {}),
          signal: stop.signal,
        })
        .then((result) => {
          if (!alive.current || !(result.confidence > 0)) return;
          production.current = { skill, level: result.level, confidence: result.confidence, measures: result.measures };
          // Keep the saved record in step, in case the learner stops before the last round.
          if (!finished.current) session.checkpoint(build(false));
        })
        .catch(() => {})
        .finally(() => {
          entry.pending = false;
        });
    },
    [build, content.prompt.en, context, finished, lang, production, session, state, tutor],
  );

  const end = useCallback(() => {
    // The clock and the button can both end a round; only the first counts.
    if (!alive.current || !running.current) return;
    running.current = false;
    micOwed.current = false;
    setPhase('after');
    setPeek(false);
    done.current += 1;
    clock.touch();
    const active = listening.current;
    if (active) {
      setMic('processing');
      void active.stop().catch(() => {});
    }
    if (typing.current) grade(typedNow.current, 'writing', Date.now() - startedAt.current, roundNow.current);
    if (!finished.current) session.checkpoint(build(false));
  }, [build, clock, finished, grade, session]);

  // The countdown.
  useEffect(() => {
    if (phase !== 'running') return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining <= 0) end();
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [phase, end]);

  /** Listen to the telling under way, for what is left of its time. */
  const hear = async () => {
    const mine = ++telling.current;
    const toldIn = roundNow.current;
    const isCurrent = () => alive.current && telling.current === mine;
    setProblem(null);
    setMic('listening');
    try {
      const leftMs = Math.max(0, deadline.current - Date.now());
      // Pauses are part of retelling: only the clock (or the learner) ends the turn.
      const active = await speech.listen({ lang, maxMs: leftMs + 500, silenceMs: leftMs, onLevel: (value) => isCurrent() && setLevel(value) });
      if (!isCurrent() || !running.current) {
        // It opened too late: the round is over.
        active.cancel();
        if (isCurrent()) setMic('idle');
        return;
      }
      listening.current = active;
      const transcript = await active.done;
      if (!alive.current) return;
      // Scored for the round it was told in, wherever the learner has got to since.
      grade(transcript.text, 'speaking', transcript.durationMs, toldIn);
      if (!isCurrent()) return;
      listening.current = null;
      setHeard(transcript.text.trim());
      setMic('idle');
      setLevel(0);
      // The recogniser stopped by itself (its own time limit): that ends the round too.
      if (running.current) {
        running.current = false;
        done.current += 1;
        clock.touch();
      }
      setPhase('after');
    } catch (error) {
      if (!isCurrent()) return;
      listening.current = null;
      setMic('idle');
      setLevel(0);
      if ((error as { code?: unknown } | null)?.code === 'aborted') return;
      const hint = (error as { hint?: unknown } | null)?.hint;
      setProblem(typeof hint === 'string' && hint ? hint : 'The microphone could not be used. Carry on aloud, or type instead.');
    }
  };

  // Start was pressed while the app was still checking for a microphone: listen as soon as there
  // turns out to be one. The round is under way meanwhile, so nobody waits for the check.
  useEffect(() => {
    if (!micOwed.current || abilities.checkingMic) return;
    micOwed.current = false;
    if (useMic && running.current) void hear();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the check is done
  }, [abilities.checkingMic]);

  const startRound = () => {
    player.stop();
    setHeard(null);
    setTyped('');
    setProblem(null);
    setPeek(false);
    typedNow.current = '';
    startedAt.current = Date.now();
    deadline.current = Date.now() + seconds * 1000;
    setLeft(seconds);
    running.current = true;
    setPhase('running');
    if (useMic) void hear();
    else micOwed.current = mode === 'speak' && abilities.checkingMic;
  };

  const nextRound = () => {
    if (round + 1 >= rounds.length) {
      player.stop();
      const summary = `${done.current} ${done.current === 1 ? 'round' : 'rounds'}: ${rounds.slice(0, done.current).join(', ')} seconds`;
      const waiting = grading.current;
      if (!waiting?.pending) {
        finish(summary);
        return;
      }
      // The first telling is still being read: give it a moment, then go on with or without it.
      setWrapping(true);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const patience = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, GRADE_WAIT_MS);
      });
      void Promise.race([waiting.settled, patience]).then(() => {
        clearTimeout(timer);
        if (alive.current) finish(summary);
      });
      return;
    }
    // A transcript still on its way belongs to the round just told.
    telling.current += 1;
    listening.current = null;
    setMic('idle');
    setLevel(0);
    setRound(round + 1);
    setPhase('read');
  };

  /** What this round counts for, said before it starts. */
  const counts =
    round > 0
      ? 'This round is for speed and is not scored.'
      : mode === 'type'
        ? 'This first telling counts towards your writing.'
        : useMic
          ? 'This first telling counts towards your speaking.'
          : abilities.checkingMic
            ? ''
            : 'Said aloud to yourself, nothing is scored.';

  const text = (
    <ol className="flex flex-col gap-1" aria-label="The text to retell">
      {content.sentences.map((sentence, index) => {
        const key = `r${index}`;
        return (
          <li key={key} className={cn('-mx-2 flex items-start gap-1.5 rounded-lg px-2 py-1.5', LANGUAGES[lang].dir === 'rtl' && 'flex-row-reverse', audio?.activeKey === key && 'bg-sunken')}>
            {audio ? (
              <AudioButton
                size="sm"
                variant="ghost"
                className="mt-0.5 shrink-0"
                label="Play this sentence"
                state={audio.stateOf(key)}
                onPlay={() => void audio.play(key, sentence.text)}
                onStop={audio.stop}
              />
            ) : null}
            <TargetText
              className="min-w-0 flex-1"
              sentence={sentence}
              lang={lang}
              romanization={plan.constraints.romanization}
              tokenRomanization={(token) => token.romanization}
              translation="reveal"
              onLookup={onLookup}
              speakingCharIndex={audio?.activeKey === key ? audio.charIndex : null}
              {...(sentence.variety ? { variety: sentence.variety } : {})}
            />
          </li>
        );
      })}
    </ol>
  );

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="eyebrow">{phase === 'read' ? (round === 0 ? 'Read it once more' : 'A quick look, then again') : `Round ${round + 1}`}</p>
        <StepCount step={round + 1} total={rounds.length} noun="Round" />
      </div>

      {phase === 'read' ? (
        <div className="flex flex-col gap-4">
          {round === 0 ? <Prompt content={content} lang={lang} showRom={showRom} /> : null}
          {text}
          <p className="text-sm text-muted">
            When you start, the text is put away and you have {seconds} seconds to tell it back in your own words.{' '}
            {rounds.length > 1 && round === 0 ? `Then again in ${rounds.slice(1).join(' and ')}. ` : ''}
            {counts}
          </p>
          {/* Telling it back aloud wants the microphone; if the only way to it is the browser's own service, ask once. */}
          <VendorSpeechQuestion lang={lang} kind="listen" />
          <RetellMode mode={mode} canSpeak={abilities.canSpeak} micReason={abilities.micReason} onChange={setMode} />
        </div>
      ) : null}

      {phase === 'running' ? (
        <div className="flex flex-col items-center gap-4">
          <ProgressRing value={left / Math.max(1, seconds)} size={7} label={`${left} seconds left`}>
            <span className="numeral text-3xl text-ink" aria-hidden="true">
              {left}
            </span>
          </ProgressRing>
          {mode === 'type' ? (
            <TextField
              multiline
              rows={5}
              label="Tell it back"
              wrapperClassName="w-full"
              value={typed}
              onChange={(event) => {
                typedNow.current = event.target.value;
                setTyped(event.target.value);
              }}
              lang={langAttrs(lang).lang}
              dir="auto"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
            />
          ) : useMic ? (
            <MicButton state={mic} level={level} onStart={() => void hear()} onStop={end} onTypeInstead={() => setMode('type')} size="md" />
          ) : (
            <Instruction className="text-center">Tell it back aloud, in your own words.</Instruction>
          )}
          {problem ? (
            <p role="status" className="text-center text-sm text-muted">
              {problem}
            </p>
          ) : null}
          <button
            type="button"
            className="tap-area inline-flex min-h-9 items-center gap-1.5 rounded-full text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-ink"
            aria-expanded={peek}
            onClick={() => {
              if (round === 0) peekedFirst.current = true;
              setPeek((value) => !value);
            }}
          >
            {peek ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            {peek ? 'Put the text away' : 'Peek at the text'}
          </button>
          {round === 0 && peekedFirst.current ? <p className="text-center text-sm text-muted">With the text in view, this round is practice and is not scored.</p> : null}
          {peek ? <div className="w-full">{text}</div> : null}
        </div>
      ) : null}

      {phase === 'after' ? (
        <div className="flex flex-col gap-4">
          <Verdict tone="info" title={round + 1 < rounds.length ? `That is round ${round + 1}. The next one is ${rounds[round + 1]} seconds.` : 'That is the last round.'}>
            {round + 1 < rounds.length ? 'Saying the same thing in less time is what builds speed.' : 'Each round you had less time for the same story — that is fluency practice doing its work.'}
          </Verdict>
          {mic === 'processing' ? <p className="text-sm text-muted">Working out what the recogniser heard…</p> : null}
          {heard ? (
            <div>
              <p className="eyebrow mb-1">What the recogniser heard</p>
              <p className="tl tl-sm" {...langAttrs(lang)}>
                {heard}
              </p>
            </div>
          ) : null}
          {mode === 'type' && typed.trim() ? (
            <div>
              <p className="eyebrow mb-1">What you wrote</p>
              <p className="tl tl-sm" {...langAttrs(lang)}>
                {typed.trim()}
              </p>
            </div>
          ) : null}
          {round === 0 && scoring !== 'none' ? <p className="text-sm text-muted">This first telling counts towards your {scoring}. The next rounds are for speed.</p> : null}
        </div>
      ) : null}

      <ActivityFooter>
        {phase === 'read' ? (
          <>
            {round === 0 ? <NotNow /> : <NotNow label="Stop here" />}
            <Button onClick={startRound}>{round === 0 ? `Start — ${seconds} seconds` : `Again — ${seconds} seconds`}</Button>
          </>
        ) : phase === 'running' ? (
          <Button variant="secondary" onClick={end}>
            I have finished
          </Button>
        ) : (
          <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} loading={wrapping} onClick={nextRound}>
            {round + 1 < rounds.length ? 'Next round' : 'Continue'}
          </Button>
        )}
      </ActivityFooter>
    </div>
  );
}

function RetellMode({ mode, canSpeak, micReason, onChange }: { mode: Mode; canSpeak: boolean; micReason: string | null; onChange: (mode: Mode) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant={mode === 'speak' ? 'tonal' : 'ghost'} aria-pressed={mode === 'speak'} leading={<Mic className="size-4" aria-hidden="true" />} onClick={() => onChange('speak')}>
        Say it
      </Button>
      <Button size="sm" variant={mode === 'type' ? 'tonal' : 'ghost'} aria-pressed={mode === 'type'} leading={<Keyboard className="size-4" aria-hidden="true" />} onClick={() => onChange('type')}>
        Type it
      </Button>
      {mode === 'speak' && !canSpeak && micReason ? <p className="basis-full text-sm text-muted">{micReason} Say it aloud to yourself — it still does the job.</p> : null}
    </div>
  );
}
