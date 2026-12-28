/**
 * Review — spaced retrieval, always inside a sentence (rules 4 and 5).
 *
 * Recall prompts (cloze, produce, speak) are typed or spoken: there is never a word bank and
 * never multiple choice. Typed answers go through the language tools' `compare`: an accent slip
 * is accepted and pointed out; a near miss gets one more try. A hint ladder (first letter →
 * romanisation → the answer) is there when wanted, and using it marks the answer as assisted.
 * Meaning prompts (recognize, listen) are think-then-check, graded honestly by the learner.
 *
 * A word that has never been met is shown first, in its sentence, with its meaning, audio and
 * its emoji or picture (rule 3), and asked for only afterwards. The tutor marks such a first
 * meeting with `intro` on the prompt and places the easy recall a few prompts later; the order
 * it gives is the order played.
 *
 * Grades come from `record.grade`, events from `record.review`.
 */
import { ArrowRight, Lightbulb } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { LangCode, LearnerState, NewEvent, PromptKind, Rating, ReviewContent, ReviewPrompt, Sentence, Skill, TextToken } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { record } from '@/engine';
import { AudioButton, Button, cn, ImageFigure, langAttrs, Tag, TargetText, TextField } from '@/ui';
import { useLearner } from '../../state/learner';
import { useServices } from '../../services';
import { useAbilities } from '../stream/capabilities';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { useActiveClock } from './shared/clock';
import { ActivityFooter, Instruction, NotNow, StepCount, TargetLine, TwoWay, useShowRomanization, Verdict } from './shared/layout';
import type { VerdictTone } from './shared/layout';
import { usePlayer } from './shared/player';
import type { Player } from './shared/player';
import { SelfCheck } from './shared/SelfCheck';
import { SpokenAnswer } from './shared/SpokenAnswer';
import type { SpokenResult } from './shared/SpokenAnswer';
import { TraceCanvas } from './shared/TraceCanvas';

/* ───────────────────────────── pure helpers (tested) ───────────────────────────── */

export interface ReviewStep {
  type: 'meet' | 'ask';
  prompt: ReviewPrompt;
}

const isMeaningPrompt = (kind: PromptKind) => kind === 'recognize' || kind === 'listen';

/**
 * The order of play.
 *
 * A prompt that carries `intro` is a first meeting the tutor built (the word, its meaning, its
 * emoji or picture, its sentence): it is shown where the tutor put it, and the recall the tutor
 * placed a few prompts later is asked there — so the set is played in the order given.
 *
 * A never-met word that arrives without one (older content, a model-made set) is still not
 * tested cold: it is shown first, then every prompt is asked. A meaning prompt for such a word
 * is the meeting itself, so it is not asked again.
 */
export function buildSteps(prompts: readonly ReviewPrompt[], state: Pick<LearnerState, 'items'>): ReviewStep[] {
  const introduced = new Set(prompts.filter((prompt) => prompt.intro).map((prompt) => prompt.itemId));
  const fresh = (prompt: ReviewPrompt) => !state.items.has(prompt.itemId) && !introduced.has(prompt.itemId);
  const seen = new Set<string>();
  const meets: ReviewStep[] = [];
  for (const prompt of prompts) {
    if (!fresh(prompt) || seen.has(prompt.itemId)) continue;
    seen.add(prompt.itemId);
    meets.push({ type: 'meet', prompt });
  }
  const rest: ReviewStep[] = [];
  for (const prompt of prompts) {
    if (prompt.intro) rest.push({ type: 'meet', prompt });
    else if (!(fresh(prompt) && isMeaningPrompt(prompt.prompt))) rest.push({ type: 'ask', prompt });
  }
  return [...meets, ...rest];
}

/** Index of the token that carries the item, or -1 when the whole sentence is the item. */
export function itemTokenIndex(prompt: ReviewPrompt): number {
  if (prompt.gapTokenIndex !== undefined) return prompt.gapTokenIndex;
  return prompt.sentence.tokens.findIndex((token) => token.isWord && token.itemIds.includes(prompt.itemId));
}

const GAP = '_____';

/** The sentence with the item's token replaced by a gap (optionally starting with a hint). */
export function withGap(sentence: Sentence, index: number, shown = ''): Sentence {
  const tokens: TextToken[] = sentence.tokens.map((token, i) => (i === index ? { surface: `${shown}${GAP}`, isWord: false, itemIds: [], known: true, isNew: false } : token));
  const { rom, ...rest } = sentence;
  // A sentence-level romanisation would give the answer away, unless its own gap is already blanked.
  return { ...rest, tokens, text: tokens.map((token) => token.surface).join(''), ...(rom && rom.includes('…') ? { rom } : {}) };
}

/** The sentence with a brand-new item's token marked as new (for its first meeting). */
export function withMark(sentence: Sentence, index: number): Sentence {
  if (index < 0) return sentence;
  return { ...sentence, tokens: sentence.tokens.map((token, i) => (i === index ? { ...token, isNew: true } : token)) };
}

function romOf(prompt: ReviewPrompt, lang: LangCode): string | undefined {
  if (LANGUAGES[lang].romanization === 'none') return undefined;
  const index = prompt.gapTokenIndex;
  const fromToken = index === undefined ? undefined : prompt.sentence.tokens[index]?.rom;
  if (fromToken) return fromToken;
  if (prompt.hint && !prompt.hint.endsWith('…')) return prompt.hint;
  return index === undefined ? prompt.sentence.rom : undefined;
}

export interface HintStep {
  kind: 'letter' | 'rom' | 'answer';
  label: string;
  text: string;
}

/** first letter → romanisation (where the language has one) → the answer. */
export function hintLadder(prompt: ReviewPrompt, lang: LangCode): HintStep[] {
  const answer = prompt.answers[0] ?? '';
  const letters = Array.from(answer);
  const steps: HintStep[] = [];
  if (letters.length > 1 && letters[0]) steps.push({ kind: 'letter', label: 'First letter', text: letters[0] });
  const rom = romOf(prompt, lang);
  if (rom) steps.push({ kind: 'rom', label: 'How it sounds', text: rom });
  steps.push({ kind: 'answer', label: 'The answer', text: answer });
  return steps;
}

/** What the item means, for a first meeting and for showing the answer. */
export function meaningOf(prompt: ReviewPrompt): string {
  if (prompt.intro?.text.en) return prompt.intro.text.en;
  if (isMeaningPrompt(prompt.prompt)) return prompt.answers.slice(0, 3).join(', ');
  const index = itemTokenIndex(prompt);
  const gloss = index >= 0 ? prompt.sentence.tokens[index]?.gloss : undefined;
  return gloss ?? prompt.cue ?? prompt.sentence.en;
}

interface Settled {
  correct: boolean;
  /** A typo-level miss on the first try (graded "hard" whatever the retry). */
  nearMiss?: boolean;
  assisted: boolean;
  /** How it was actually answered, when that differs from the prompt (spoken → typed, heard → read). */
  prompt?: PromptKind;
  skill?: Skill;
  /** Skip the "here is the answer" step: the learner has just seen it. */
  seen?: boolean;
  /**
   * The learner judged this answer themself (nothing checked it). Recorded as such: it can lose
   * a word they held or win one back, but cannot add a word to the score for the first time.
   */
  selfChecked?: boolean;
  note?: string;
  /** What the recogniser heard, if speech was used. */
  heard?: string;
}

interface Result {
  itemId: string;
  prompt: PromptKind;
  skill: Skill;
  rating: Rating;
  ms: number;
  assisted: boolean;
  selfChecked?: boolean;
  at: number;
}

/** Turn what happened into the events to append. Exported for tests. */
export function reviewEvents(input: {
  plan: ActivityProps['plan'];
  state: LearnerState;
  results: readonly Result[];
  /** Items shown for the first time but not yet asked for. */
  met: readonly string[];
  /** Other words the learner tapped for a meaning. */
  lookedUp: readonly string[];
  ms: number;
  completed: boolean;
  now: number;
}): NewEvent[] {
  const { plan, state } = input;
  const events: NewEvent[] = [];
  for (const result of input.results) {
    events.push(
      ...record.review({
        state,
        itemId: result.itemId,
        prompt: result.prompt,
        skill: result.skill,
        rating: result.rating,
        ms: result.ms,
        assisted: result.assisted,
        selfChecked: result.selfChecked,
        activityId: plan.id,
        now: result.at,
      }),
    );
  }
  const asked = new Set(input.results.map((result) => result.itemId));
  for (const itemId of input.met) {
    if (!asked.has(itemId) && !state.items.has(itemId)) events.push(...record.introduce({ lang: plan.lang, itemId, source: 'frequency', now: input.now }));
  }
  for (const itemId of input.lookedUp) {
    if (!asked.has(itemId)) events.push(...record.dictionaryLookup({ state, itemId, now: input.now }));
  }
  events.push(...record.activityFinished({ plan, ms: input.ms, completed: input.completed, now: input.now + 1 }));
  // The same item can be introduced by more than one helper call; once is enough.
  const introduced = new Set<string>();
  return events.filter((event) => {
    if (event.type !== 'item.introduced') return true;
    if (introduced.has(event.itemId)) return false;
    introduced.add(event.itemId);
    return true;
  });
}

/* ───────────────────────────── the activity ───────────────────────────── */

export default function ReviewActivity({ plan, content, state, onDone }: ActivityProps<ReviewContent>) {
  const lang = plan.lang;
  const abilities = useAbilities(lang);
  const session = useActivitySession();
  const clock = useActiveClock();
  const player = usePlayer(lang);
  const steps = useMemo(() => buildSteps(content.prompts, state), [content.prompts, state]);

  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [settled, setSettled] = useState<Settled | null>(null);
  const met = useRef<string[]>([]);
  const lookedUp = useRef(new Set<string>());
  const stepStart = useRef(clock.elapsed());
  const finished = useRef(false);

  const step = steps[index];

  const build = useCallback(
    (list: readonly Result[], completed: boolean) => reviewEvents({ plan, state, results: list, met: met.current, lookedUp: [...lookedUp.current], ms: clock.elapsed(), completed, now: Date.now() }),
    [clock, plan, state],
  );

  useEffect(() => {
    if (finished.current || (results.length === 0 && met.current.length === 0)) return;
    session.checkpoint(build(results, false));
  }, [build, index, results, session]);

  const advance = (list: Result[]) => {
    player.stop();
    setSettled(null);
    stepStart.current = clock.elapsed();
    if (index + 1 < steps.length) {
      setIndex(index + 1);
      return;
    }
    if (finished.current) return;
    finished.current = true;
    onDone({ events: build(list, true), completed: true });
  };

  const commit = (outcome: Settled, effortless = false) => {
    if (!step) return;
    const { prompt } = step;
    const rating = outcome.nearMiss ? record.grade({ correct: false, close: true }) : record.grade({ correct: outcome.correct, assisted: outcome.assisted, effortless });
    const list = [
      ...results,
      {
        itemId: prompt.itemId,
        prompt: outcome.prompt ?? prompt.prompt,
        skill: outcome.skill ?? prompt.skill,
        rating,
        ms: Math.max(0, clock.elapsed() - stepStart.current),
        assisted: outcome.assisted,
        ...(outcome.selfChecked ? { selfChecked: true } : {}),
        at: Date.now(),
      },
    ];
    setResults(list);
    advance(list);
  };

  const settle = (outcome: Settled) => {
    clock.touch();
    if (outcome.seen) commit(outcome);
    else setSettled(outcome);
  };

  const onLookup = (token: TextToken) => {
    const id = token.itemIds[0];
    if (id && id !== step?.prompt.itemId) lookedUp.current.add(id);
  };

  if (!step) {
    // Nothing to review (the engine's "nothing is due" plan): say so and move on.
    return (
      <div>
        <Instruction>Nothing is due right now. That is how it should be between reviews.</Instruction>
        <ActivityFooter>
          <Button
            onClick={() => {
              if (finished.current) return;
              finished.current = true;
              onDone({ events: build([], true), completed: true });
            }}
          >
            Continue
          </Button>
        </ActivityFooter>
      </div>
    );
  }

  const { prompt } = step;
  const tokenIndex = itemTokenIndex(prompt);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="eyebrow flex items-center gap-2">{step.type === 'meet' ? <Tag tone="new">new</Tag> : <span>{HEADING[prompt.prompt]}</span>}</p>
        <StepCount step={index + 1} total={steps.length} />
      </div>

      {step.type === 'meet' ? (
        <Meet key={`meet-${index}`} prompt={prompt} lang={lang} plan={plan} player={abilities.canListen ? player : null} onLookup={onLookup} />
      ) : settled ? (
        <Aftermath prompt={prompt} lang={lang} plan={plan} settled={settled} player={abilities.canListen ? player : null} tokenIndex={tokenIndex} />
      ) : (
        <Ask
          key={`ask-${index}`}
          prompt={prompt}
          lang={lang}
          plan={plan}
          player={abilities.canListen ? player : null}
          canSpeak={abilities.canSpeak}
          onLookup={onLookup}
          onSettle={settle}
          leading={<NotNow label={index === 0 ? 'Not now' : 'Stop here'} />}
          problem={player.problem}
        />
      )}

      {player.problem && (step.type === 'meet' || settled) ? (
        <p role="status" className="mt-3 text-sm text-muted">
          {player.problem}
        </p>
      ) : null}

      {step.type === 'ask' && !settled ? null : (
        <ActivityFooter>
          {step.type === 'meet' ? (
            <>
              {index === 0 ? <NotNow /> : null}
              <Button
                trailing={<ArrowRight className="size-5" aria-hidden="true" />}
                onClick={() => {
                  if (!met.current.includes(prompt.itemId)) met.current.push(prompt.itemId);
                  // A meaning prompt for a brand-new word was this meeting: record it as shown, not recalled.
                  if (isMeaningPrompt(prompt.prompt)) commit({ correct: true, assisted: true, prompt: 'recognize', skill: 'reading' });
                  else advance(results);
                }}
              >
                Continue
              </Button>
            </>
          ) : settled ? (
            <>
              {settled.correct && !settled.assisted && !settled.nearMiss ? (
                <Button variant="ghost" onClick={() => commit(settled, true)}>
                  Too easy
                </Button>
              ) : null}
              <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={() => commit(settled)}>
                Continue
              </Button>
            </>
          ) : null}
        </ActivityFooter>
      )}
    </div>
  );
}

const HEADING: Record<PromptKind, string> = {
  cloze: 'Fill the gap',
  produce: 'Say it in the language',
  speak: 'Say it aloud',
  listen: 'Listen',
  recognize: 'Do you remember?',
  'read-aloud': 'Read it aloud',
  trace: 'Write it',
};

/* ───────────────────────────── a first meeting ───────────────────────────── */

interface PieceProps {
  prompt: ReviewPrompt;
  lang: LangCode;
  plan: ActivityProps['plan'];
  player: Player | null;
}

function Meet({ prompt, lang, plan, player, onLookup }: PieceProps & { onLookup: (token: TextToken) => void }) {
  const { lexicon } = useLearner();
  const showRom = useShowRomanization(lang, plan.constraints.romanization);
  const index = itemTokenIndex(prompt);
  const token = index >= 0 ? prompt.sentence.tokens[index] : undefined;
  // The tutor's own first-meeting material wins; the lexicon fills in for prompts without it.
  const intro = prompt.intro;
  const entry = useMemo(() => intro?.entry ?? lexicon.find((item) => item.id === prompt.itemId), [intro, lexicon, prompt.itemId]);
  const word = intro?.text.text ?? entry?.lemma ?? token?.surface ?? prompt.sentence.text;
  const rom = intro?.text.rom ?? entry?.rom ?? token?.rom ?? (index < 0 ? prompt.sentence.rom : undefined);
  const emoji = intro?.emoji ?? entry?.emoji;
  const image = intro?.image;
  const wholeSentence = index < 0 || prompt.sentence.tokens.filter((t) => t.isWord).length <= 1;
  return (
    <div className="flex flex-col gap-4">
      {image ? <ImageFigure image={image} aspect="16/9" className="max-w-md" /> : null}
      <div className="flex items-center gap-4 rounded-lg bg-saffron-soft p-4">
        {emoji && !image ? (
          <span aria-hidden="true" className="shrink-0 text-4xl">
            {emoji}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <TargetLine text={{ text: word, ...(rom ? { rom } : {}) }} lang={lang} size="lg" rom={showRom || Boolean(rom)} />
          <p className="mt-1 text-base text-ink" lang="en">
            {meaningOf(prompt)}
          </p>
        </div>
        {player ? <AudioButton label={`Hear ${word}`} state={player.stateOf('word')} onPlay={() => void player.play('word', word)} onStop={player.stop} /> : null}
      </div>
      {wholeSentence ? null : (
        <div className={cn('flex items-start gap-2', LANGUAGES[lang].dir === 'rtl' && 'flex-row-reverse')}>
          {player ? (
            <AudioButton
              size="sm"
              variant="ghost"
              className="mt-0.5"
              label="Play the sentence"
              state={player.stateOf('sentence')}
              onPlay={() => void player.play('sentence', prompt.sentence.text)}
              onStop={player.stop}
            />
          ) : null}
          <TargetText
            className="min-w-0 flex-1"
            sentence={withMark(prompt.sentence, index)}
            lang={lang}
            romanization={plan.constraints.romanization}
            tokenRomanization={(t) => t.romanization}
            translation={prompt.sentence.en ? 'shown' : 'hidden'}
            onLookup={onLookup}
            speakingCharIndex={player?.activeKey === 'sentence' ? player.charIndex : null}
            {...(prompt.sentence.variety ? { variety: prompt.sentence.variety } : {})}
          />
        </div>
      )}
      <p className="text-sm text-muted">Take it in. You will be asked for it in a moment.</p>
    </div>
  );
}

/* ───────────────────────────── asking ───────────────────────────── */

interface AskProps extends PieceProps {
  canSpeak: boolean;
  onLookup: (token: TextToken) => void;
  onSettle: (outcome: Settled) => void;
  /** The quiet way out, for the action row each prompt draws. */
  leading: ReactNode;
  /** A line about audio that could not be played. */
  problem: string | null;
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="status" className="text-sm text-muted">
      {text}
    </p>
  ) : null;
}

function Ask(props: AskProps) {
  const { prompt } = props;
  switch (prompt.prompt) {
    case 'cloze':
    case 'produce':
      return <TypedRecall {...props} />;
    case 'speak':
      return <SpokenRecall {...props} />;
    case 'read-aloud':
      return props.canSpeak ? <SpokenRecall {...props} /> : <AloudCheck {...props} />;
    case 'trace':
      return <TraceCheck {...props} />;
    case 'listen':
    case 'recognize':
      return <MeaningCheck {...props} />;
  }
}

/** The sentence, with a gap where the item goes — the frame every recall prompt is asked in. */
function Frame({ prompt, lang, plan, shown, onLookup, translation }: PieceProps & { shown?: string; onLookup: (token: TextToken) => void; translation: 'shown' | 'reveal' | 'hidden' }) {
  const index = prompt.gapTokenIndex;
  if (index === undefined) return null;
  return (
    <TargetText
      sentence={withGap(prompt.sentence, index, shown)}
      lang={lang}
      size="lg"
      romanization={plan.constraints.romanization}
      tokenRomanization={(token) => token.romanization}
      translation={prompt.sentence.en ? translation : 'hidden'}
      onLookup={onLookup}
      {...(prompt.sentence.variety ? { variety: prompt.sentence.variety } : {})}
    />
  );
}

/** A learner without the keyboard for the script can answer the way it sounds. */
function typingHelp(lang: LangCode): string {
  switch (LANGUAGES[lang].script) {
    case 'han':
      return 'Type the characters, or the pinyin.';
    case 'arabic':
      return 'Type it in Arabic script, or the way it sounds in Latin letters.';
    case 'devanagari':
      return 'Type it in Devanagari, or the way it sounds in Latin letters.';
    case 'bengali':
      return 'Type it in Bengali script, or the way it sounds in Latin letters.';
    default:
      return '';
  }
}

function Cue({ children }: { children: ReactNode }) {
  return (
    <p className="text-lg text-ink" lang="en">
      <span className="text-muted">How do you say </span>
      <span className="font-semibold">“{children}”</span>
      <span className="text-muted">?</span>
    </p>
  );
}

function TypedRecall({ prompt, lang, plan, player, onLookup, onSettle, leading }: AskProps) {
  const { tools } = useServices();
  const formId = useId();
  const ladder = useMemo(() => hintLadder(prompt, lang), [prompt, lang]);
  const [hints, setHints] = useState(0);
  const [text, setText] = useState('');
  const [retry, setRetry] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const rom = romOf(prompt, lang);
  const accepted = useMemo(() => (rom ? [...prompt.answers, rom] : prompt.answers), [prompt.answers, rom]);
  const letter = hints > 0 && ladder[0]?.kind === 'letter' ? ladder[0].text : '';
  const shownHints = ladder.slice(0, hints).filter((step) => step.kind !== 'answer');
  const next = ladder[hints];
  const hasGap = prompt.gapTokenIndex !== undefined;

  useEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const given = text.trim();
    if (!given) {
      field.current?.focus();
      return;
    }
    const result = tools.compare(lang, accepted, given);
    const assisted = hints > 0;
    if (result.correct) {
      onSettle({ correct: true, nearMiss: retry, assisted, ...(result.accentOnly ? { note: `Mind the accents: ${prompt.answers[0] ?? ''}` } : {}) });
    } else if (result.close && !retry) {
      setRetry(true);
      field.current?.focus();
    } else {
      onSettle({ correct: false, nearMiss: retry || result.close, assisted });
    }
  };

  const takeHint = () => {
    if (!next) return;
    if (next.kind === 'answer') {
      onSettle({ correct: false, assisted: true });
      return;
    }
    setHints(hints + 1);
    field.current?.focus();
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        {prompt.prompt === 'produce' && prompt.cue ? <Cue>{prompt.cue}</Cue> : null}
        <Frame prompt={prompt} lang={lang} plan={plan} player={player} shown={letter} onLookup={onLookup} translation={prompt.prompt === 'cloze' ? 'shown' : 'reveal'} />
        {prompt.prompt === 'cloze' && !hasGap && prompt.cue ? <Cue>{prompt.cue}</Cue> : null}

        <form id={formId} onSubmit={submit} className="flex flex-col gap-3">
          <TextField
            ref={field}
            label={hasGap ? 'The missing word' : `In ${LANGUAGES[lang].name}`}
            size="lg"
            value={text}
            onChange={(event) => setText(event.target.value)}
            lang={langAttrs(lang).lang}
            dir="auto"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            hint={retry ? <span className="font-medium text-saffron-ink">Close. Check the spelling and try once more.</span> : rom ? typingHelp(lang) : undefined}
          />
          {shownHints.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm text-muted" aria-label="Hints" role="status">
              {shownHints.map((step) => (
                <li key={step.kind}>
                  {step.label}:{' '}
                  {step.kind === 'letter' ? (
                    <span className="tl tl-sm text-ink" {...langAttrs(lang)}>
                      {step.text}
                    </span>
                  ) : (
                    <span className="font-medium text-ink">{step.text}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {next ? (
            <div className="flex justify-end">
              <Button type="button" size="sm" variant="ghost" leading={<Lightbulb className="size-4" aria-hidden="true" />} onClick={takeHint}>
                {next.kind === 'answer' ? 'Show me the answer' : hints === 0 ? 'A hint' : 'Another hint'}
              </Button>
            </div>
          ) : null}
        </form>
      </div>
      <ActivityFooter>
        {leading}
        <Button type="submit" form={formId}>
          Check
        </Button>
      </ActivityFooter>
    </>
  );
}

function SpokenRecall({ prompt, lang, plan, player, onLookup, onSettle, leading, problem }: AskProps) {
  const [attempts, setAttempts] = useState(0);
  const [heard, setHeard] = useState<string | null>(null);
  const reading = prompt.prompt === 'read-aloud';
  const rom = romOf(prompt, lang);
  const targets = useMemo(() => {
    const forms = reading ? [prompt.sentence.text, ...prompt.answers] : [...prompt.answers];
    if (rom) forms.push(rom);
    return [...new Set(forms.filter(Boolean))];
  }, [prompt, reading, rom]);

  const onResult = (result: SpokenResult) => {
    if (result.via === 'typed') {
      onSettle({
        correct: result.correct,
        nearMiss: !result.correct && result.close,
        assisted: false,
        prompt: reading ? 'recognize' : 'produce',
        skill: reading ? 'reading' : 'writing',
        ...(result.accentOnly ? { note: `Mind the accents: ${prompt.answers[0] ?? ''}` } : {}),
      });
      return;
    }
    if (result.via === 'self') {
      // "I said it": nothing heard it, so it is the learner's own word for it.
      onSettle({ correct: true, assisted: false, selfChecked: true });
      return;
    }
    if (result.understood) {
      onSettle({ correct: true, assisted: false, heard: result.transcript });
    } else if (attempts === 0) {
      setAttempts(1);
      setHeard(result.transcript);
    } else {
      onSettle({ correct: false, assisted: false, heard: result.transcript });
    }
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        {reading ? (
          <TargetLine text={{ text: prompt.sentence.text }} lang={lang} size="xl" align="center" />
        ) : (
          <>
            {prompt.cue ? <Cue>{prompt.cue}</Cue> : null}
            <Frame prompt={prompt} lang={lang} plan={plan} player={player} onLookup={onLookup} translation="reveal" />
          </>
        )}
        {heard !== null ? (
          <Verdict tone="info" title="The recogniser did not catch that">
            {heard ? (
              <>
                It heard{' '}
                <span className="tl tl-sm" {...langAttrs(lang)}>
                  “{heard}”
                </span>
                . Have one more go, or type it.
              </>
            ) : (
              'It heard nothing. Have one more go, or type it.'
            )}
          </Verdict>
        ) : null}
        <SpokenAnswer
          key={attempts}
          lang={lang}
          targets={targets}
          onResult={onResult}
          prompt={reading ? 'Tap, then read it aloud' : 'Tap, then say it'}
          typeLabel={reading ? 'Type how it is read' : `In ${LANGUAGES[lang].name}`}
        />
        <Problem text={problem} />
      </div>
      <ActivityFooter quiet>{leading}</ActivityFooter>
    </>
  );
}

/** Read aloud with nothing to listen: say it, then hear the model and compare honestly. */
function AloudCheck({ prompt, lang, player, onSettle, leading }: AskProps) {
  const rom = romOf(prompt, lang) ?? prompt.answers.find((answer) => answer !== prompt.sentence.text);
  return (
    <SelfCheck
      leading={leading}
      revealLabel={player ? 'Hear it and compare' : 'Show how it is read'}
      yesLabel="Matched"
      onReveal={() => void player?.play('answer', prompt.sentence.text)}
      onResult={(ok) => onSettle({ correct: ok, assisted: false, seen: true, selfChecked: true })}
      answer={
        <div className="flex items-center gap-3">
          {player ? <AudioButton label="Hear it again" state={player.stateOf('answer')} onPlay={() => void player.play('answer', prompt.sentence.text)} onStop={player.stop} /> : null}
          <p className="text-lg text-ink">{rom ?? prompt.sentence.text}</p>
        </div>
      }
    >
      <TargetLine text={{ text: prompt.sentence.text }} lang={lang} size="xl" align="center" />
      <Instruction className="text-center">Read it aloud, then check yourself.</Instruction>
    </SelfCheck>
  );
}

function TraceCheck({ prompt, lang, onSettle }: AskProps) {
  const rom = romOf(prompt, lang) ?? prompt.answers.find((answer) => answer !== prompt.sentence.text);
  return (
    <>
      <div className="flex flex-col gap-4">
        <Instruction>
          Write <span className="font-semibold">{rom ? `“${rom}”` : 'this symbol'}</span> by hand, over the faint guide or from memory.
        </Instruction>
        <TraceCanvas guide={prompt.sentence.text} lang={lang} />
      </div>
      <ActivityFooter>
        <TwoWay no="Not yet" yes="Matches" onResult={(ok) => onSettle({ correct: ok, assisted: false, seen: true, selfChecked: true })} />
      </ActivityFooter>
    </>
  );
}

/** Meaning prompts: see it or hear it, think, then check — graded honestly by the learner. */
function MeaningCheck({ prompt, lang, plan, player, onLookup, onSettle, leading, problem }: AskProps) {
  const byEar = prompt.prompt === 'listen' && player !== null;
  const index = itemTokenIndex(prompt);
  const peeked = useRef(false);
  const script = prompt.item.kind === 'script' || prompt.item.kind === 'sound';
  const sentence = (
    <TargetText
      sentence={prompt.sentence}
      speakingIndex={index >= 0 ? index : null}
      lang={lang}
      size="lg"
      romanization={script ? 'off' : plan.constraints.romanization}
      tokenRomanization={(token) => (script ? 'off' : token.romanization)}
      translation="hidden"
      onLookup={(token) => {
        // Opening the item's own gloss is looking at the answer.
        if (token.itemIds.includes(prompt.itemId)) peeked.current = true;
        else onLookup(token);
      }}
      {...(prompt.sentence.variety ? { variety: prompt.sentence.variety } : {})}
    />
  );
  return (
    <SelfCheck
      leading={leading}
      onResult={(ok) => onSettle({ correct: ok, assisted: peeked.current, seen: true, selfChecked: true, ...(prompt.prompt === 'listen' && !byEar ? { prompt: 'recognize' as const, skill: 'reading' as const } : {}) })}
      answer={
        <div className="flex flex-col gap-2">
          {byEar ? sentence : null}
          <p className="text-lg font-semibold text-ink" lang="en">
            {meaningOf(prompt)}
          </p>
          {prompt.sentence.en && index >= 0 && !script ? (
            <p className="text-base text-muted" lang="en">
              {prompt.sentence.en}
            </p>
          ) : null}
        </div>
      }
    >
      {byEar && player ? (
        <div className="flex flex-col items-center gap-3 py-2">
          <AudioButton size="lg" variant="primary" label="Play" state={player.stateOf('prompt')} onPlay={() => void player.play('prompt', prompt.sentence.text)} onStop={player.stop} />
          <Instruction className="text-center">Listen. {script ? 'Which sound is it?' : 'What does it mean?'} Say it to yourself, then check.</Instruction>
          <Problem text={problem} />
        </div>
      ) : (
        <>
          {sentence}
          <Instruction>{script ? 'How is it read?' : index >= 0 ? 'What does the marked word mean?' : 'What does it mean?'} Say it to yourself, then check.</Instruction>
        </>
      )}
    </SelfCheck>
  );
}

/* ───────────────────────────── after an answer ───────────────────────────── */

function Aftermath({ prompt, lang, plan, settled, player, tokenIndex }: PieceProps & { settled: Settled; tokenIndex: number }) {
  const answer = prompt.answers[0] ?? '';
  const meaning = isMeaningPrompt(prompt.prompt);
  const tone: VerdictTone = settled.correct ? (settled.nearMiss ? 'close' : 'right') : 'wrong';
  const spoken = settled.heard !== undefined;
  const title = settled.correct
    ? settled.nearMiss
      ? 'That is it — after a second look at the spelling.'
      : spoken
        ? 'The recogniser understood you.'
        : settled.assisted
          ? 'Yes, with a hint.'
          : 'Yes.'
    : spoken
      ? 'The recogniser did not catch it this time.'
      : settled.nearMiss
        ? 'Nearly.'
        : 'Not this time.';
  return (
    <div className="flex flex-col gap-4">
      <Verdict tone={tone} title={title}>
        {!settled.correct && !meaning ? (
          <>
            It is{' '}
            <span className="tl tl-sm font-semibold" {...langAttrs(lang)}>
              {answer}
            </span>
            . It will come back soon.
          </>
        ) : settled.note ? (
          settled.note
        ) : null}
      </Verdict>
      <div className={cn('flex items-start gap-2', LANGUAGES[lang].dir === 'rtl' && 'flex-row-reverse')}>
        {player ? (
          <AudioButton
            size="sm"
            variant="ghost"
            className="mt-0.5"
            label="Play the sentence"
            state={player.stateOf('after')}
            onPlay={() => void player.play('after', prompt.sentence.text)}
            onStop={player.stop}
          />
        ) : null}
        <TargetText
          className="min-w-0 flex-1"
          sentence={prompt.sentence}
          lang={lang}
          romanization={plan.constraints.romanization}
          tokenRomanization={(token) => token.romanization}
          translation={prompt.sentence.en ? 'shown' : 'hidden'}
          // The item is marked in place; while the sentence plays, the mark follows the voice.
          speakingIndex={player?.activeKey === 'after' ? null : tokenIndex >= 0 ? tokenIndex : null}
          speakingCharIndex={player?.activeKey === 'after' ? player.charIndex : null}
          {...(prompt.sentence.variety ? { variety: prompt.sentence.variety } : {})}
        />
      </div>
    </div>
  );
}
