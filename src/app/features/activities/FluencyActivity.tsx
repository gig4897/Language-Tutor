/**
 * Shadowing and retelling — the speaking half of the fluency strand (rule 8). Everything here
 * is material the learner already knows; nothing new is taught and nothing is scored.
 *
 *  shadow  listen to a sentence, then say it. With a microphone the speech module reports
 *          whether a recogniser understood it ("the recogniser understood you") — never an
 *          accent score. Without one: type it, or simply say it and carry on.
 *  retell  tell back what was just read, in timed rounds that get shorter. Spoken (the
 *          recogniser's words are shown, ungraded), typed, or aloud to oneself.
 *
 * Recorded with `record.fluencyFinished`.
 */
import { ArrowRight, Eye, EyeOff, Keyboard, Mic } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FluencyContent, LangCode, ListeningSession, Sentence, TextToken } from '@/contracts';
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

/** What both halves share: the clock, lookups and the events. */
function useFluency({ plan, content, state, onDone }: ActivityProps<FluencyContent>) {
  const session = useActivitySession();
  const clock = useActiveClock();
  const lookedUp = useRef(new Set<string>());
  const finished = useRef(false);

  const build = useCallback(
    (completed: boolean, upTo = content.sentences.length) =>
      record.fluencyFinished({
        plan,
        state,
        sentences: content.sentences.slice(0, upTo),
        lookedUp: [...lookedUp.current],
        mode: plan.kind === 'shadow' ? 'listen' : 'read',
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

  return { session, clock, build, onLookup, finish, finished };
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

  const playStep = useCallback(
    (target: ShadowStep | undefined) => {
      if (!target || !audio) return;
      void player.play(`s${target.round}-${target.index}`, target.sentence.text, { rate: target.round > 0 ? 1.1 : 1 }).then((result) => {
        if (result === 'ended') clock.touch();
      });
    },
    [audio, clock, player],
  );

  const go = (next: number) => {
    setFeedback(null);
    setAttempt(0);
    if (next >= steps.length) {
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
            {audio ? '' : ' There is no sound to play right now, so read each sentence aloud instead.'}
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
  const { plan, content } = props;
  const lang = plan.lang;
  const { speech } = useServices();
  const abilities = useAbilities(lang);
  const player = usePlayer(lang);
  const audio = abilities.canListen ? player : null;
  const showRom = useShowRomanization(lang, plan.constraints.romanization);
  const { session, clock, build, onLookup, finish, finished } = useFluency(props);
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

  const seconds = rounds[round] ?? rounds[rounds.length - 1] ?? 30;
  const useMic = mode === 'speak' && abilities.canSpeak;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      listening.current?.cancel();
    };
  }, []);

  const end = useCallback(() => {
    // The clock and the button can both end a round; only the first counts.
    if (!alive.current || !running.current) return;
    running.current = false;
    setPhase('after');
    setPeek(false);
    done.current += 1;
    clock.touch();
    const active = listening.current;
    if (active) {
      setMic('processing');
      void active.stop().catch(() => {});
    }
    if (!finished.current) session.checkpoint(build(false));
  }, [build, clock, finished, session]);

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

  const startRound = async () => {
    player.stop();
    setHeard(null);
    setTyped('');
    setProblem(null);
    setPeek(false);
    deadline.current = Date.now() + seconds * 1000;
    setLeft(seconds);
    running.current = true;
    setPhase('running');
    if (!useMic) return;
    setMic('listening');
    try {
      // Pauses are part of retelling: only the clock (or the learner) ends the turn.
      const active = await speech.listen({ lang, maxMs: seconds * 1000 + 500, silenceMs: seconds * 1000, onLevel: (value) => alive.current && setLevel(value) });
      if (!alive.current) {
        active.cancel();
        return;
      }
      listening.current = active;
      const transcript = await active.done;
      listening.current = null;
      if (!alive.current) return;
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
      listening.current = null;
      if (!alive.current) return;
      setMic('idle');
      setLevel(0);
      if ((error as { code?: unknown } | null)?.code === 'aborted') return;
      const hint = (error as { hint?: unknown } | null)?.hint;
      setProblem(typeof hint === 'string' && hint ? hint : 'The microphone could not be used. Carry on aloud, or type instead.');
    }
  };

  const nextRound = () => {
    if (round + 1 >= rounds.length) {
      player.stop();
      finish(`${done.current} ${done.current === 1 ? 'round' : 'rounds'}: ${rounds.slice(0, done.current).join(', ')} seconds`);
      return;
    }
    setRound(round + 1);
    setPhase('read');
  };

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
            Nothing here is marked.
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
              onChange={(event) => setTyped(event.target.value)}
              lang={langAttrs(lang).lang}
              dir="auto"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
            />
          ) : useMic ? (
            <MicButton state={mic} level={level} onStart={() => {}} onStop={end} onTypeInstead={() => setMode('type')} size="md" />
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
            onClick={() => setPeek((value) => !value)}
          >
            {peek ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
            {peek ? 'Put the text away' : 'Peek at the text'}
          </button>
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
        </div>
      ) : null}

      <ActivityFooter>
        {phase === 'read' ? (
          <>
            {round === 0 ? <NotNow /> : <NotNow label="Stop here" />}
            <Button onClick={() => void startRound()}>{round === 0 ? `Start — ${seconds} seconds` : `Again — ${seconds} seconds`}</Button>
          </>
        ) : phase === 'running' ? (
          <Button variant="secondary" onClick={end}>
            I have finished
          </Button>
        ) : (
          <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={nextRound}>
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
      {mode === 'speak' && !canSpeak ? <p className="basis-full text-sm text-muted">{micReason ?? 'The microphone is not available here.'} Say it aloud to yourself — it still does the job.</p> : null}
    </div>
  );
}
