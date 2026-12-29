/**
 * Script — the writing system and its sounds, from the first session (rule 10).
 *
 * New symbols are introduced one at a time with their sound, example words and the symbols
 * they are easily confused with. Then come the prompts: recognise it, pick it out by ear, read
 * a word aloud, and write it by hand over a faint guide. Writing and (without a microphone)
 * reading aloud are checked by the learner against the model; there is no stroke recognition
 * and no accent score.
 *
 * Every trial is recorded with `record.scriptTrial`.
 */
import { ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { LangCode, LearnerState, NewEvent, ScriptContent, ScriptUnit } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { record } from '@/engine';
import { AudioButton, Button, langAttrs, Tag } from '@/ui';
import { useAbilities } from '../stream/capabilities';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { ChoiceList } from './shared/ChoiceList';
import { useActiveClock } from './shared/clock';
import { ActivityFooter, Instruction, NotNow, StepCount, TargetLine, TwoWay, Verdict } from './shared/layout';
import { usePlayer } from './shared/player';
import type { Player } from './shared/player';
import { SelfCheck } from './shared/SelfCheck';
import { SpokenAnswer } from './shared/SpokenAnswer';
import type { SpokenResult } from './shared/SpokenAnswer';
import { TraceCanvas } from './shared/TraceCanvas';

type ScriptPrompt = ScriptContent['prompts'][number];
type TrialKind = ScriptPrompt['prompt'];

export interface ScriptTrial {
  unitId: string;
  prompt: TrialKind;
  correct: boolean;
  ms: number;
  assisted: boolean;
  /** The learner judged it themself: compared with the answer, the recording or the guide. */
  selfChecked?: boolean;
  at: number;
}

export type ScriptStep = { type: 'meet'; unit: ScriptUnit } | { type: 'drill'; prompt: ScriptPrompt };

/** Symbols not yet met are introduced first, then the prompts run in the tutor's order. */
export function buildScriptSteps(content: ScriptContent, state: Pick<LearnerState, 'items'>): ScriptStep[] {
  const meets: ScriptStep[] = content.units.filter((unit) => !state.items.has(unit.id)).map((unit) => ({ type: 'meet', unit }));
  return [...meets, ...content.prompts.map((prompt): ScriptStep => ({ type: 'drill', prompt }))];
}

/** The events for a script activity. Exported for tests. */
export function scriptEvents(input: {
  plan: ActivityProps['plan'];
  state: LearnerState;
  trials: readonly ScriptTrial[];
  met: readonly string[];
  ms: number;
  completed: boolean;
  now: number;
}): NewEvent[] {
  const { plan, state } = input;
  const events: NewEvent[] = [];
  for (const trial of input.trials) {
    events.push(...record.scriptTrial({ state, unitId: trial.unitId, prompt: trial.prompt, correct: trial.correct, ms: trial.ms, assisted: trial.assisted, selfChecked: trial.selfChecked, activityId: plan.id, now: trial.at }));
  }
  const drilled = new Set(input.trials.map((trial) => trial.unitId));
  for (const unitId of input.met) {
    if (!drilled.has(unitId) && !state.items.has(unitId)) events.push(...record.introduce({ lang: plan.lang, itemId: unitId, source: 'script', now: input.now }));
  }
  events.push(...record.activityFinished({ plan, ms: input.ms, completed: input.completed, now: input.now + 1 }));
  const introduced = new Set<string>();
  return events.filter((event) => {
    if (event.type !== 'item.introduced') return true;
    if (introduced.has(event.itemId)) return false;
    introduced.add(event.itemId);
    return true;
  });
}

const KIND_NAME: Partial<Record<ScriptUnit['kind'], string>> = {
  letter: 'Letter',
  vowel: 'Vowel',
  'vowel-sign': 'Vowel sign',
  consonant: 'Consonant',
  conjunct: 'Joined letters',
  diacritic: 'Mark',
  tone: 'Tone',
  initial: 'Initial sound',
  final: 'Final sound',
  character: 'Character',
  component: 'Component',
  numeral: 'Numeral',
  'spelling-rule': 'Spelling',
};

export default function ScriptActivity({ plan, content, state, onDone }: ActivityProps<ScriptContent>) {
  const lang = plan.lang;
  const abilities = useAbilities(lang);
  const session = useActivitySession();
  const clock = useActiveClock();
  const player = usePlayer(lang);
  const audio = abilities.canListen ? player : null;
  const steps = useMemo(() => buildScriptSteps(content, state), [content, state]);

  const [index, setIndex] = useState(0);
  const [trials, setTrials] = useState<ScriptTrial[]>([]);
  /** A choice was made and its feedback is on screen. */
  const [answered, setAnswered] = useState<{ chosen: number; correct: boolean } | null>(null);
  const met = useRef<string[]>([]);
  const stepStart = useRef(clock.elapsed());
  const finished = useRef(false);
  const step = steps[index];

  const build = useCallback(
    (list: readonly ScriptTrial[], completed: boolean) => scriptEvents({ plan, state, trials: list, met: met.current, ms: clock.elapsed(), completed, now: Date.now() }),
    [clock, plan, state],
  );

  useEffect(() => {
    if (finished.current || (trials.length === 0 && met.current.length === 0)) return;
    session.checkpoint(build(trials, false));
  }, [build, index, session, trials]);

  const advance = (list: ScriptTrial[]) => {
    player.stop();
    setAnswered(null);
    stepStart.current = clock.elapsed();
    if (index + 1 < steps.length) {
      setIndex(index + 1);
      return;
    }
    if (finished.current) return;
    finished.current = true;
    onDone({ events: build(list, true), completed: true });
  };

  const push = (prompt: ScriptPrompt, correct: boolean, as: TrialKind = prompt.prompt, assisted = false, selfChecked = false): ScriptTrial[] => {
    const list = [...trials, { unitId: prompt.unitId, prompt: as, correct, ms: Math.max(0, clock.elapsed() - stepStart.current), assisted, ...(selfChecked ? { selfChecked: true } : {}), at: Date.now() }];
    setTrials(list);
    return list;
  };

  if (!step) {
    return (
      <div>
        <Instruction>There is nothing to practise here right now.</Instruction>
        <ActivityFooter>
          <Button onClick={() => !finished.current && ((finished.current = true), onDone({ events: build([], true), completed: true }))}>Continue</Button>
        </ActivityFooter>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="eyebrow flex items-center gap-2">{step.type === 'meet' ? <Tag tone="new">new</Tag> : <span>{DRILL_HEADING[step.prompt.prompt]}</span>}</p>
        <StepCount step={index + 1} total={steps.length} />
      </div>

      {step.type === 'meet' ? (
        <MeetUnit key={step.unit.id} unit={step.unit} lang={lang} player={audio} />
      ) : (
        <Drill
          key={index}
          prompt={step.prompt}
          lang={lang}
          player={audio}
          canSpeak={abilities.canSpeak}
          answered={answered}
          onChoice={(chosen, correct, as) => {
            clock.touch();
            setAnswered({ chosen, correct });
            push(step.prompt, correct, as);
          }}
          onSelf={(correct, as, assisted) => advance(push(step.prompt, correct, as, assisted, true))}
          onChecked={(correct, as) => advance(push(step.prompt, correct, as))}
          onContinue={() => advance(trials)}
          leading={<NotNow label={index === 0 ? 'Not now' : 'Stop here'} />}
          problem={player.problem}
        />
      )}

      {step.type === 'meet' ? (
        <>
          {player.problem ? (
            <p role="status" className="mt-3 text-sm text-muted">
              {player.problem}
            </p>
          ) : null}
          <ActivityFooter>
            {index === 0 ? <NotNow /> : null}
            <Button
              trailing={<ArrowRight className="size-5" aria-hidden="true" />}
              onClick={() => {
                if (!met.current.includes(step.unit.id)) met.current.push(step.unit.id);
                advance(trials);
              }}
            >
              {steps[index + 1]?.type === 'meet' ? 'Next' : 'Try them'}
            </Button>
          </ActivityFooter>
        </>
      ) : null}
    </div>
  );
}

const DRILL_HEADING: Record<TrialKind, string> = {
  recognize: 'What is it?',
  listen: 'Which one do you hear?',
  'read-aloud': 'Read it aloud',
  trace: 'Write it',
};

/* ───────────────────────────── meeting a symbol ───────────────────────────── */

function MeetUnit({ unit, lang, player }: { unit: ScriptUnit; lang: LangCode; player: Player | null }) {
  const latin = LANGUAGES[lang].script === 'latin';
  const first = unit.examples[0];
  // A bare spelling pattern or vowel mark is not something a voice can say; an example word is.
  const say = latin || unit.kind === 'diacritic' || unit.kind === 'vowel-sign' || unit.kind === 'spelling-rule' ? (first?.text ?? unit.symbol) : unit.symbol;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center gap-2 rounded-xl bg-saffron-soft px-4 py-6 text-center">
        <TargetLine text={{ text: unit.symbol }} lang={lang} size="xl" align="center" />
        <p className="text-lg font-semibold text-ink">{unit.rom}</p>
        <p className="text-sm text-muted">{[KIND_NAME[unit.kind], unit.name, unit.ipa ? `/${unit.ipa.replace(/^\/|\/$/g, '')}/` : null].filter(Boolean).join(' · ')}</p>
        {player ? (
          <AudioButton className="mt-1" text={say === unit.symbol ? 'Hear it' : 'Hear it in a word'} state={player.stateOf('unit')} onPlay={() => void player.play('unit', say)} onStop={player.stop} />
        ) : null}
      </div>

      {unit.note ? <p className="text-base text-ink">{unit.note}</p> : null}

      {unit.forms ? (
        <div>
          <p className="eyebrow mb-2">How it joins</p>
          <dl className="grid grid-cols-4 gap-2 text-center">
            {(['isolated', 'initial', 'medial', 'final'] as const).map((position) => (
              <div key={position} className="rounded-lg border border-line bg-surface p-2">
                <dd className="tl tl-lg" {...langAttrs(lang)}>
                  {unit.forms?.[position]}
                </dd>
                <dt className="mt-1 text-xs text-muted">{POSITION[position]}</dt>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {unit.components && unit.components.length > 0 ? (
        <p className="text-base text-ink">
          <span className="text-muted">Made of </span>
          {unit.components.map((part, i) => (
            <span key={part}>
              {i > 0 ? <span className="text-muted"> + </span> : null}
              <span className="tl tl-sm" {...langAttrs(lang)}>
                {part}
              </span>
            </span>
          ))}
        </p>
      ) : null}

      <div>
        <p className="eyebrow mb-2">In words</p>
        <ul className="flex flex-col gap-1">
          {unit.examples.map((example, i) => {
            const key = `ex-${i}`;
            return (
              <li key={key} className="flex items-center gap-3 rounded-lg px-1 py-1.5">
                {player ? (
                  <AudioButton size="sm" variant="ghost" label={`Hear ${example.text}`} state={player.stateOf(key)} onPlay={() => void player.play(key, example.text)} onStop={player.stop} />
                ) : null}
                <TargetLine text={example} lang={lang} size="md" rom className="min-w-0" />
                <span className="ms-auto text-end text-sm text-muted" lang="en">
                  {example.en}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      {unit.confusables.length > 0 ? (
        <p className="text-base text-ink">
          <span className="text-muted">Easy to mix up with </span>
          {unit.confusables.map((symbol, i) => (
            <span key={symbol}>
              {i > 0 ? <span className="text-muted">, </span> : null}
              <span className="tl tl-md" {...langAttrs(lang)}>
                {symbol}
              </span>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

const POSITION = { isolated: 'alone', initial: 'start', medial: 'middle', final: 'end' } as const;

/* ───────────────────────────── the prompts ───────────────────────────── */

interface DrillProps {
  prompt: ScriptPrompt;
  lang: LangCode;
  player: Player | null;
  canSpeak: boolean;
  answered: { chosen: number; correct: boolean } | null;
  /** A choice was tapped: show its feedback, then the footer moves on. */
  onChoice: (chosen: number, correct: boolean, as?: TrialKind) => void;
  /** A self-checked or spoken result: move on at once. */
  /** The learner's own verdict on an answer nothing checked. */
  onSelf: (correct: boolean, as?: TrialKind, assisted?: boolean) => void;
  /** An answer that was checked (typed and compared, or said and recognised). */
  onChecked: (correct: boolean, as?: TrialKind) => void;
  /** After a choice's feedback. */
  onContinue: () => void;
  /** The quiet way out, for the action row each prompt draws. */
  leading: ReactNode;
  problem: string | null;
}

/** The action row of a choice prompt: a quiet way out before the answer, "Continue" after it. */
function ChoiceFooter({ answered, onContinue, leading }: Pick<DrillProps, 'answered' | 'onContinue' | 'leading'>) {
  return answered ? (
    <ActivityFooter>
      <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={onContinue}>
        Continue
      </Button>
    </ActivityFooter>
  ) : (
    <ActivityFooter quiet>{leading}</ActivityFooter>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="status" className="text-center text-sm text-muted">
      {text}
    </p>
  ) : null;
}

function Drill(props: DrillProps) {
  switch (props.prompt.prompt) {
    case 'recognize':
      return <Recognise {...props} />;
    case 'listen':
      return <PickByEar {...props} />;
    case 'read-aloud':
      return <ReadAloud {...props} />;
    case 'trace':
      return <Trace {...props} />;
  }
}

function Recognise({ prompt, lang, player, answered, onChoice, onSelf, onContinue, leading }: DrillProps) {
  const options = prompt.options;
  if (!options || options.length < 2) {
    return (
      <SelfCheck
        leading={leading}
        revealLabel="Show how it is read"
        onReveal={() => void player?.play('answer', prompt.stimulus.text)}
        onResult={(ok) => onSelf(ok)}
        answer={<p className="text-lg font-semibold text-ink">{prompt.answer}</p>}
      >
        <TargetLine text={{ text: prompt.stimulus.text }} lang={lang} size="xl" align="center" />
        <Instruction className="text-center">How is it read? Say it to yourself, then check.</Instruction>
      </SelfCheck>
    );
  }
  const answerIndex = options.indexOf(prompt.answer);
  return (
    <>
      <div className="flex flex-col gap-4">
        <TargetLine text={{ text: prompt.stimulus.text }} lang={lang} size="xl" align="center" />
        <Instruction id="script-q" className="text-center">
          How is it read?
        </Instruction>
        <ChoiceList
          labelledBy="script-q"
          options={options.map((option) => (
            <span key={option}>{option}</span>
          ))}
          chosen={answered?.chosen ?? null}
          answer={answerIndex}
          onChoose={(chosen) => onChoice(chosen, chosen === answerIndex)}
        />
      </div>
      <ChoiceFooter answered={answered} onContinue={onContinue} leading={leading} />
    </>
  );
}

/** What a voice should say for a symbol: the first of its spellings ("ai, ei" → "ai"). */
export function spokenForm(symbol: string): string {
  return symbol.split(/\s*[,/+]\s*/)[0]?.trim() || symbol;
}

function PickByEar({ prompt, lang, player, answered, onChoice, onSelf, onContinue, leading, problem }: DrillProps) {
  const options = prompt.options;
  const byEar = player !== null;
  const played = useRef(false);
  const spoken = spokenForm(prompt.stimulus.text);

  // Play it once as the prompt appears (the tap that brought the learner here allows sound), or as
  // soon as there turns out to be a voice.
  useEffect(() => {
    if (!player || played.current || answered) return;
    played.current = true;
    void player.play('stimulus', spoken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byEar]);

  const cue = byEar ? (
    <div className="flex flex-col items-center gap-3">
      <AudioButton size="lg" variant="primary" label="Play it again" state={player.stateOf('stimulus')} onPlay={() => void player.play('stimulus', spoken)} onStop={player.stop} />
      <Instruction id="script-q" className="text-center">
        Which one did you hear?
      </Instruction>
    </div>
  ) : (
    <Instruction id="script-q" className="text-center">
      Which one is read <span className="font-semibold">“{prompt.stimulus.rom ?? prompt.stimulus.en}”</span>?
    </Instruction>
  );

  if (!options || options.length < 2) {
    return (
      <SelfCheck leading={leading} onResult={(ok) => onSelf(ok, byEar ? 'listen' : 'recognize')} answer={<TargetLine text={{ text: prompt.answer }} lang={lang} size="xl" align="center" />}>
        {cue}
      </SelfCheck>
    );
  }
  const answerIndex = options.indexOf(prompt.answer);
  return (
    <>
      <div className="flex flex-col gap-4">
        {cue}
        <Problem text={problem} />
        <ChoiceList
          labelledBy="script-q"
          layout="tiles"
          options={options.map((option) => (
            <span key={option} className="tl tl-lg block text-center" {...langAttrs(lang)}>
              {option}
            </span>
          ))}
          chosen={answered?.chosen ?? null}
          answer={answerIndex}
          onChoose={(chosen) => onChoice(chosen, chosen === answerIndex, byEar ? 'listen' : 'recognize')}
        />
      </div>
      <ChoiceFooter answered={answered} onContinue={onContinue} leading={leading} />
    </>
  );
}

function ReadAloud({ prompt, lang, player, canSpeak, onSelf, onChecked, leading, problem }: DrillProps) {
  const [attempts, setAttempts] = useState(0);
  const [heard, setHeard] = useState<string | null>(null);
  const [decideMyself, setSelf] = useState(false);
  const self = decideMyself || !canSpeak;
  const word = prompt.stimulus;
  const targets = useMemo(() => [...new Set([word.text, prompt.answer].filter(Boolean))], [prompt.answer, word.text]);

  const model = (
    <div className="flex items-center gap-3">
      {player ? <AudioButton label="Hear it again" state={player.stateOf('answer')} onPlay={() => void player.play('answer', word.text)} onStop={player.stop} /> : null}
      <div className="min-w-0">
        {word.rom ? <p className="text-lg font-semibold text-ink">{word.rom}</p> : null}
        <p className="text-base text-muted" lang="en">
          {word.en}
        </p>
      </div>
    </div>
  );

  if (self) {
    return (
      <SelfCheck
        leading={leading}
        revealLabel={player ? 'Hear it and compare' : 'Show how it is read'}
        yesLabel="Matched"
        onReveal={() => void player?.play('answer', word.text)}
        onResult={(ok) => onSelf(ok)}
        answer={model}
      >
        <TargetLine text={{ text: word.text }} lang={lang} size="xl" align="center" />
        <Instruction className="text-center">Read it aloud, then check yourself.</Instruction>
      </SelfCheck>
    );
  }

  const onResult = (result: SpokenResult) => {
    if (result.via === 'typed') onChecked(result.correct, 'recognize');
    else if (result.via === 'self') onSelf(true);
    else if (result.understood) onChecked(true);
    else if (attempts === 0) {
      setAttempts(1);
      setHeard(result.transcript);
    } else setSelf(true); // The recogniser is not a judge of single words: let the learner compare instead.
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        <TargetLine text={{ text: word.text }} lang={lang} size="xl" align="center" />
        {heard !== null ? (
          <Verdict tone="info" title="The recogniser did not catch that">
            {heard ? `It heard “${heard}”. ` : ''}Have one more go, or compare with the recording yourself.
          </Verdict>
        ) : null}
        <SpokenAnswer key={attempts} lang={lang} targets={targets} onResult={onResult} prompt="Tap, then read it aloud" typeLabel="Type how it is read" />
        {heard !== null ? (
          <div className="flex justify-center">
            <Button variant="ghost" onClick={() => setSelf(true)}>
              Compare it myself
            </Button>
          </div>
        ) : null}
        <Problem text={problem} />
      </div>
      <ActivityFooter quiet>{leading}</ActivityFooter>
    </>
  );
}

function Trace({ prompt, lang, onSelf }: DrillProps) {
  const sound = prompt.stimulus.rom;
  return (
    <>
      <div className="flex flex-col gap-4">
        <Instruction className="text-center">Write it by hand, over the faint guide.</Instruction>
        {sound ? <p className="-mt-2 text-center text-sm text-muted">It is read “{sound}”.</p> : null}
        <TraceCanvas guide={prompt.answer} lang={lang} />
      </div>
      <ActivityFooter>
        <TwoWay no="Not yet" yes="Matches" onResult={(ok) => onSelf(ok)} />
      </ActivityFooter>
    </>
  );
}
