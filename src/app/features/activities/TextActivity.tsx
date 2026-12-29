/**
 * Story · Culture · Speed read — the input side of the stream, and the reading half of fluency.
 *
 * Audio first: each sentence can be played (and the whole text in order), with the sentence and
 * the word being spoken marked. Any word can be tapped for its meaning; a tap is a lookup and
 * is recorded as one (implicit testing). The English of a sentence appears only when asked for.
 * New words are shown with their meaning before the text. Comprehension questions follow; only
 * first attempts made without a revealed translation count as evidence.
 *
 * Culture and slang always show where the claim comes from and when it was checked.
 * A speed read is timed, has nothing new in it and produces no evidence about level.
 */
import { ArrowRight, Eye, EyeOff, Timer } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ComprehensionQuestion, LangCode, NewEvent, Sentence, StoryContent, TextToken } from '@/contracts';
import { LANGUAGES } from '@/contracts/languages';
import { record } from '@/engine';
import { AudioButton, Button, cn, ImageFigure, langAttrs, ProvenanceNote, RegisterTag, Tag, TargetText, VarietyTag } from '@/ui';
import { oneSourcePerHost } from '../../sources';
import { useLearner } from '../../state/learner';
import { useAbilities } from '../stream/capabilities';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { ChoiceList } from './shared/ChoiceList';
import { useActiveClock } from './shared/clock';
import { ActivityFooter, Instruction, isEnglish, NotNow, StepCount, TargetLine, useShowRomanization, Verdict } from './shared/layout';
import { usePlayer } from './shared/player';
import type { Player } from './shared/player';

type Phase = 'ready' | 'read' | 'questions' | 'about';

interface Answer {
  chosen: number;
  /** No sentence translation (or question translation) had been revealed when it was given. */
  clean: boolean;
}

/** Words in a text: word tokens, or characters for Chinese. */
export function countWords(lang: LangCode, sentences: readonly Sentence[]): number {
  let total = 0;
  for (const sentence of sentences) {
    for (const token of sentence.tokens) {
      if (!token.isWord) continue;
      total += lang === 'zh' ? Array.from(token.surface).length : 1;
    }
  }
  return total;
}

const clockText = (ms: number) => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export default function TextActivity({ plan, content, state, onDone }: ActivityProps<StoryContent>) {
  const lang = plan.lang;
  const info = LANGUAGES[lang];
  const abilities = useAbilities(lang);
  const audio = abilities.canListen;
  const session = useActivitySession();
  const clock = useActiveClock();
  const player = usePlayer(lang);
  const showRom = useShowRomanization(lang, plan.constraints.romanization);
  // The lexicon lets the engine read "understood without a lookup" as evidence about words it does not track.
  const { lexicon } = useLearner();

  const speed = content.kind === 'speedread';
  const { sentences, questions } = content;
  // Without a model a culture note is read in English and only its key terms are in the target language.
  const termsOnly = Boolean(content.culture) && sentences.length > 0 && sentences.every((s) => content.culture?.keyTerms.some((term) => term.text === s.text));
  const fromModel = content.verification?.source === 'model';
  // With no model a reading is a few of the word list's own example sentences: say so.
  const fromWordList = content.verification?.source === 'pack' && content.kind === 'story';
  const hasAbout = Boolean(content.slang) || (Boolean(content.culture) && !termsOnly);

  const [phase, setPhase] = useState<Phase>(speed ? 'ready' : 'read');
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [readMs, setReadMs] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  const lookedUp = useRef(new Set<string>());
  const heard = useRef(new Set<number>());
  const reached = useRef(-1);
  const revealed = useRef(false);
  const readStart = useRef(0);
  const finished = useRef(false);
  const bump = useCallback(() => setProgress((n) => n + 1), []);

  const touch = (index: number) => {
    if (index > reached.current) reached.current = index;
  };

  /* ───────────── recording ───────────── */

  // A planned word that the text does not contain was not met (rule 3: context first), so it is
  // not recorded as introduced: a micro-text has room for only some of what was planned. Chunks
  // and grammar are left to the engine, since they do not show up as single tokens.
  const planAsRead = useMemo(() => {
    const inText = new Set(sentences.flatMap((sentence) => sentence.tokens.flatMap((token) => token.itemIds)));
    const kept = plan.newItemIds.filter((id) => !id.startsWith('lex:') || inText.has(id));
    return kept.length === plan.newItemIds.length ? plan : { ...plan, newItemIds: kept };
  }, [plan, sentences]);

  const build = useCallback(
    (completed: boolean): NewEvent[] => {
      const all = completed || phase === 'questions' || phase === 'about';
      const met = all ? sentences : sentences.slice(0, reached.current + 1);
      const first = answers
        .map((answer, index) => ({ answer, question: questions[index] }))
        .filter((entry): entry is { answer: Answer; question: ComprehensionQuestion } => Boolean(entry.question) && entry.answer.clean);
      return record.storyFinished({
        plan: planAsRead,
        state,
        sentences: met,
        lookedUp: [...lookedUp.current],
        answers: first.map(({ answer, question }) => ({ skill: question.skill, b: question.b, correct: answer.chosen === question.answerIndex })),
        mode: audio && heard.current.size * 2 >= sentences.length && sentences.length > 0 ? 'listen' : 'read',
        ms: clock.elapsed(),
        completed,
        coverage: content.coverage,
        ...(lexicon.length > 0 ? { lexicon } : {}),
        now: Date.now(),
      });
    },
    [answers, audio, clock, content.coverage, lexicon, phase, planAsRead, questions, sentences, state],
  );

  // After every step: what would be recorded if the learner left now.
  useEffect(() => {
    if (finished.current) return;
    if (progress === 0 && answers.length === 0 && phase !== 'questions' && phase !== 'about') return;
    session.checkpoint(build(false));
  }, [answers, build, phase, progress, session]);

  const words = useMemo(() => countWords(lang, sentences), [lang, sentences]);
  const wpm = readMs && readMs > 0 ? Math.round(words / (readMs / 60_000)) : null;

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    player.stop();
    if (speed && wpm) session.describe(`${wpm} ${lang === 'zh' ? 'characters' : 'words'} a minute`);
    onDone({ events: build(true), completed: true, carry: { sentences } });
  };

  /* ───────────── reading ───────────── */

  const playFrom = async (start: number) => {
    for (let index = start; index < sentences.length; index++) {
      const sentence = sentences[index];
      if (!sentence) break;
      touch(index);
      const result = await player.play(`s${index}`, sentence.text);
      if (result !== 'ended') break;
      heard.current.add(index);
      clock.touch();
      bump();
    }
  };

  const playOne = async (index: number) => {
    const sentence = sentences[index];
    if (!sentence) return;
    touch(index);
    const result = await player.play(`s${index}`, sentence.text);
    if (result === 'ended') {
      heard.current.add(index);
      clock.touch();
      bump();
    }
  };

  const onLookup = (index: number, token: TextToken) => {
    touch(index);
    // Every tap is reported: it marks the word as not known yet and queues it for practice.
    const id = token.itemIds[0];
    if (id && !lookedUp.current.has(id)) {
      lookedUp.current.add(id);
      bump();
    }
  };

  // The speed-read clock, shown while reading.
  useEffect(() => {
    if (!speed || phase !== 'read') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [speed, phase]);

  const afterReading = () => {
    player.stop();
    if (speed) setReadMs(Math.max(1000, Date.now() - readStart.current));
    reached.current = sentences.length - 1;
    if (questions.length > 0) setPhase('questions');
    else if (hasAbout) setPhase('about');
    else if (speed) setPhase('about');
    else finish();
  };

  const currentQuestion = questions[questionIndex];
  const currentAnswer = answers[questionIndex];

  const afterQuestion = () => {
    if (!currentAnswer) return;
    if (questionIndex < questions.length - 1) setQuestionIndex(questionIndex + 1);
    else if (hasAbout) setPhase('about');
    else finish();
  };

  /* ───────────── pieces ───────────── */

  const title = isEnglish(content.title) ? (
    <h3 className="text-xl text-ink">{content.title.text}</h3>
  ) : (
    <h3>
      <TargetLine text={content.title} lang={lang} size="lg" rom={showRom} as="span" className="w-full" />
    </h3>
  );

  const textVisible = !speed || phase !== 'ready';

  return (
    <div>
      {content.image ? <ImageFigure image={content.image} aspect="16/9" priority className="mb-5" /> : null}

      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* The basis is in rem: at large text sizes the title keeps the width and Listen goes beneath it. */}
        <div className="min-w-0 flex-1 basis-48">
          {title}
          {content.slang ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <RegisterTag register={content.slang.register} />
              {content.slang.example.variety ? <VarietyTag variety={content.slang.example.variety} /> : null}
            </div>
          ) : null}
        </div>
        {audio && textVisible && !speed && sentences.length > 1 ? (
          <AudioButton
            text="Listen"
            label="Listen to the whole text"
            state={player.activeKey?.startsWith('s') ? (player.stateOf(player.activeKey) === 'loading' ? 'loading' : 'playing') : 'idle'}
            onPlay={() => void playFrom(0)}
            onStop={player.stop}
          />
        ) : null}
      </div>

      {termsOnly && content.culture ? (
        <p className="mt-3 text-base text-ink" lang="en">
          {content.culture.en}
        </p>
      ) : null}

      {speed && phase === 'ready' ? (
        <div className="mt-4 flex flex-col gap-2">
          <Instruction>Read this at a comfortable speed. There is nothing new in it — the point is ease.</Instruction>
          <p className="text-sm text-muted">The clock starts when you do, and only you see it.</p>
        </div>
      ) : null}

      {!speed && content.newItems.length > 0 ? <NewItems items={content.newItems} lang={lang} showRom={showRom} player={audio ? player : null} /> : null}

      {textVisible ? (
        <>
          {speed && phase === 'read' ? (
            <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted tabular-nums" aria-hidden="true">
              <Timer className="size-4" />
              {clockText((now || Date.now()) - readStart.current)}
            </p>
          ) : null}
          <ol className="mt-4 flex flex-col gap-1" aria-label={termsOnly ? 'Key words' : 'The text'}>
            {sentences.map((sentence, index) => {
              const key = `s${index}`;
              const active = player.activeKey === key;
              return (
                <li
                  key={key}
                  data-active={active || undefined}
                  className={cn('-mx-2 flex items-start gap-1.5 rounded-lg px-2 py-2 transition-colors duration-150', info.dir === 'rtl' && 'flex-row-reverse', active && 'bg-sunken')}
                >
                  {audio && !speed ? (
                    <AudioButton size="sm" variant="ghost" className="mt-0.5 shrink-0" label="Play this sentence" state={player.stateOf(key)} onPlay={() => void playOne(index)} onStop={player.stop} />
                  ) : null}
                  <TargetText
                    className="min-w-0 flex-1"
                    sentence={sentence}
                    lang={lang}
                    romanization={plan.constraints.romanization}
                    tokenRomanization={(token) => token.romanization}
                    translation={speed && phase === 'read' ? 'hidden' : 'reveal'}
                    onRevealTranslation={() => {
                      revealed.current = true;
                      touch(index);
                    }}
                    onLookup={(token) => onLookup(index, token)}
                    {...(audio ? { onSpeakToken: (token: TextToken) => void player.play(`w${index}-${token.surface}`, token.surface) } : {})}
                    speakingCharIndex={active ? player.charIndex : null}
                    {...(sentence.variety ? { variety: sentence.variety } : {})}
                  />
                </li>
              );
            })}
          </ol>
        </>
      ) : null}

      {player.problem ? (
        <p role="status" className="mt-3 text-sm text-muted">
          {player.problem}
        </p>
      ) : null}

      {content.provenance ? <ProvenanceNote className="mt-4" asOf={content.provenance.asOf} sources={oneSourcePerHost(content.provenance.sources)} /> : null}

      {fromModel && textVisible ? (
        <p className="mt-3 text-xs text-subtle">
          Written for you by {abilities.modelLabel ?? 'your model'} and checked word by word against what you know{content.culture || content.slang ? '; the facts come from the sourced note' : ''}. A
          model can still get things wrong.
        </p>
      ) : null}

      {fromWordList && textVisible ? (
        <p className="mt-3 text-xs text-subtle" data-testid="from-word-list">
          Example sentences from the word list, chosen for the words you are learning.
        </p>
      ) : null}

      {phase === 'questions' && currentQuestion ? (
        <section className="mt-6 border-t border-line pt-5" aria-label="Questions">
          {speed && wpm ? <SpeedResult words={words} ms={readMs ?? 0} wpm={wpm} lang={lang} className="mb-5" /> : null}
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="eyebrow">{speed ? 'One quick check' : 'Did you follow?'}</p>
            <StepCount step={questionIndex + 1} total={questions.length} noun="Question" />
          </div>
          <Question
            key={questionIndex}
            question={currentQuestion}
            lang={lang}
            showRom={showRom}
            player={audio ? player : null}
            answer={currentAnswer ?? null}
            onAnswer={(chosen, assisted) => {
              setAnswers((list) => (list.length > questionIndex ? list : [...list, { chosen, clean: !assisted && !revealed.current && !speed }]));
            }}
          />
        </section>
      ) : null}

      {phase === 'about' ? (
        <section className="mt-6 border-t border-line pt-5" aria-label={speed ? 'How it went' : 'About this'}>
          {speed && wpm ? <SpeedResult words={words} ms={readMs ?? 0} wpm={wpm} lang={lang} /> : null}
          {content.slang ? <SlangNote slang={content.slang} /> : null}
          {content.culture && !termsOnly ? (
            <>
              <p className="eyebrow mb-2">What this is about</p>
              <p className="text-base text-ink" lang="en">
                {content.culture.en}
              </p>
            </>
          ) : null}
        </section>
      ) : null}

      <ActivityFooter>
        {phase === 'ready' ? (
          <>
            <NotNow />
            <Button
              onClick={() => {
                readStart.current = Date.now();
                setNow(Date.now());
                setPhase('read');
                bump();
              }}
            >
              Start reading
            </Button>
          </>
        ) : phase === 'read' ? (
          <>
            <NotNow />
            <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={afterReading}>
              {speed ? 'I have finished' : questions.length > 0 ? 'On to the questions' : 'Continue'}
            </Button>
          </>
        ) : phase === 'questions' ? (
          <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} disabled={!currentAnswer} onClick={afterQuestion}>
            {questionIndex < questions.length - 1 ? 'Next question' : 'Continue'}
          </Button>
        ) : (
          <Button trailing={<ArrowRight className="size-5" aria-hidden="true" />} onClick={finish}>
            Continue
          </Button>
        )}
      </ActivityFooter>
    </div>
  );
}

/* ───────────────────────────── new words ───────────────────────────── */

function NewItems({ items, lang, showRom, player }: { items: StoryContent['newItems']; lang: LangCode; showRom: boolean; player: Player | null }) {
  return (
    <section className="mt-4" aria-label="New in this text">
      <p className="eyebrow mb-2 flex items-center gap-2">
        <Tag tone="new">new</Tag>
        <span>Met here for the first time</span>
      </p>
      <ul className="grid gap-2 desk:grid-cols-2">
        {items.map((item) => {
          const key = `n-${item.itemId}`;
          return (
            <li key={item.itemId} className="flex items-center gap-3 rounded-lg bg-saffron-soft p-3">
              {item.image ? (
                <ImageFigure image={item.image} aspect="1/1" hideCaption className="w-20 shrink-0" />
              ) : item.emoji ? (
                <span aria-hidden="true" className="shrink-0 text-3xl">
                  {item.emoji}
                </span>
              ) : null}
              <div className="min-w-0 flex-1">
                <TargetLine text={item.text} lang={lang} size="sm" rom={showRom || Boolean(item.text.rom)} className="font-medium" />
                <p className="text-sm text-ink" lang="en">
                  {item.text.en}
                </p>
              </div>
              {player ? (
                <AudioButton size="sm" variant="ghost" label={`Hear ${item.text.text}`} state={player.stateOf(key)} onPlay={() => void player.play(key, item.text.text)} onStop={player.stop} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ───────────────────────────── questions ───────────────────────────── */

interface QuestionProps {
  question: ComprehensionQuestion;
  lang: LangCode;
  showRom: boolean;
  player: Player | null;
  answer: Answer | null;
  onAnswer: (chosen: number, assisted: boolean) => void;
}

function Question({ question, lang, showRom, player, answer, onAnswer }: QuestionProps) {
  const id = useId();
  const [meaning, setMeaning] = useState(false);
  const assisted = useRef(false);
  const q = question.question;
  const english = isEnglish(q);
  // "What does this sentence say? “…”" — an English question that quotes a sentence of the text.
  const quoted = !english && q.en.includes(q.text);
  const byEar = quoted && question.skill === 'listening' && player !== null;
  const answered = answer !== null;
  const right = answered && answer.chosen === question.answerIndex;

  let prompt;
  if (english) {
    prompt = <Instruction id={id}>{q.text}</Instruction>;
  } else if (quoted) {
    const at = q.en.indexOf(q.text);
    const before = q.en
      .slice(0, at)
      .replace(/[“"]\s*$/, '')
      .trim();
    prompt = (
      <div id={id}>
        <Instruction>{byEar ? 'Listen. What does the sentence say?' : before || 'What does this sentence say?'}</Instruction>
        {byEar && player ? (
          <div className="mt-3 flex items-center gap-3">
            <AudioButton text="Play the sentence" state={player.stateOf('q')} onPlay={() => void player.play('q', q.text)} onStop={player.stop} />
          </div>
        ) : null}
        {!byEar || answered ? <TargetLine className="mt-2" text={q} lang={lang} size="md" rom={showRom} /> : null}
      </div>
    );
  } else {
    prompt = (
      <div id={id}>
        <TargetLine text={q} lang={lang} size="md" rom={showRom} />
        {meaning ? (
          <p className="mt-1 text-base text-muted" lang="en">
            {q.en}
          </p>
        ) : null}
        <button
          type="button"
          className="tap-area mt-1 inline-flex min-h-7 items-center gap-1.5 rounded-full text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-ink"
          aria-expanded={meaning}
          onClick={() => {
            if (!answered) assisted.current = true;
            setMeaning((value) => !value);
          }}
        >
          {meaning ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          {meaning ? 'Hide meaning' : 'Show meaning'}
        </button>
      </div>
    );
  }

  return (
    <div>
      {prompt}
      <ChoiceList
        className="mt-4"
        labelledBy={id}
        options={question.options.map((option, index) =>
          isEnglish(option) ? (
            <span lang="en">{option.text}</span>
          ) : (
            <span key={index}>
              <span className="tl tl-sm block" {...langAttrs(lang)}>
                {option.text}
              </span>
              {answered ? (
                <span className="block text-sm text-muted" lang="en">
                  {option.en}
                </span>
              ) : null}
            </span>
          ),
        )}
        chosen={answer?.chosen ?? null}
        answer={question.answerIndex}
        onChoose={(index) => onAnswer(index, assisted.current)}
      />
      {answered ? <Verdict className="mt-4" tone={right ? 'right' : 'wrong'} title={right ? 'That is what it says.' : 'Not quite — the answer is marked above.'} /> : null}
    </div>
  );
}

/* ───────────────────────────── notes ───────────────────────────── */

function SpeedResult({ words, ms, wpm, lang, className }: { words: number; ms: number; wpm: number; lang: LangCode; className?: string }) {
  const unit = lang === 'zh' ? 'characters' : 'words';
  return (
    <div className={cn('rounded-lg bg-sunken p-4', className)} role="status">
      <p className="text-ink">
        <span className="numeral text-2xl">{wpm}</span> <span className="text-muted">{unit} a minute</span>
      </p>
      <p className="mt-1 text-sm text-muted">
        {words} {unit} in {clockText(ms)}. Ease with what you know is what this builds; your speed is not part of your score.
      </p>
    </div>
  );
}

function SlangNote({ slang }: { slang: NonNullable<StoryContent['slang']> }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="eyebrow">What it means</p>
      <p className="text-base text-ink" lang="en">
        {slang.meaning}
        {slang.literal ? <span className="text-muted"> — literally “{slang.literal}”</span> : null}
      </p>
      <p className="text-base text-ink" lang="en">
        {slang.usage}
      </p>
      {slang.origin ? (
        <p className="text-sm text-muted" lang="en">
          Where it comes from: {slang.origin}
        </p>
      ) : null}
      {slang.offensiveness >= 2 ? (
        <Verdict tone="info" title="Understand it; do not use it">
          This one is rude in polite company, so it is here for recognising, not for saying.
        </Verdict>
      ) : null}
    </div>
  );
}
