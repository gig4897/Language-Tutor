/**
 * A short, adaptive yes/no vocabulary probe that places a learner who already knows some of
 * the language. It is not a test: there is nothing to get wrong, it can be stopped at any
 * point, and the estimate it gives is corrected by real evidence as soon as learning starts.
 *
 * Which word comes next is the engine's decision (`nextProbeRank`); this component finds a
 * real word near that frequency rank and asks "do you know it?".
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { nextProbeRank, params } from '@/engine';
import type { ProbeAnswer } from '@/engine';
import type { LangCode, LexEntry } from '@/contracts';
import { AudioButton, Button, EmptyState, langAttrs, romanAttrs, Spinner, useA11yPref } from '@/ui';
import { useSpeak, useSpeechStatus } from '../../hooks';
import { useServices } from '../../services';

const CONTENT_POS = new Set(['noun', 'verb', 'adj', 'adv']);
/** This many "not yet" answers in a row from the start means: near the beginning. */
const EARLY_STOP = 4;

/** Words that are no way to greet a new learner, however frequent they are. */
const UNSUITABLE = new Set(['vulgar', 'slang', 'contraction']);

/**
 * A real word at or near a frequency rank that has not been asked yet, preferring content
 * words and leaving out slang and vulgar ones.
 */
export function wordNearRank(lexicon: LexEntry[], rank: number, asked: ReadonlySet<string>): LexEntry | null {
  let best: LexEntry | null = null;
  let bestCost = Infinity;
  for (const entry of lexicon) {
    if (asked.has(entry.id) || entry.tags?.some((tag) => UNSUITABLE.has(tag))) continue;
    const distance = Math.abs(entry.rank - rank);
    // A function word costs as much as being a fifth of the rank further away.
    const cost = distance + (CONTENT_POS.has(entry.pos) ? 0 : Math.max(3, rank * 0.2));
    if (cost < bestCost) {
      best = entry;
      bestCost = cost;
    }
  }
  return best;
}

export interface PlacementProbeProps {
  lang: LangCode;
  /** The self-report the staircase starts from. */
  selfReport: string;
  /** Called once, with what was answered (possibly nothing, if stopped straight away). */
  onDone: (result: { answers: ProbeAnswer[]; nearBeginning: boolean }) => void;
}

export function PlacementProbe({ lang, selfReport, onDone }: PlacementProbeProps) {
  const { content } = useServices();
  const speak = useSpeak();
  const speech = useSpeechStatus(lang);
  const noAudio = useA11yPref('noAudio');
  const [lexicon, setLexicon] = useState<LexEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [answers, setAnswers] = useState<ProbeAnswer[]>([]);
  const asked = useRef(new Set<string>());
  const finished = useRef(false);
  const wordRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let live = true;
    setLexicon(null);
    setFailed(false);
    content
      .lexicon(lang)
      .then((entries) => {
        if (live) setLexicon(entries);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [content, lang]);

  const finish = (given: ProbeAnswer[], nearBeginning = false) => {
    if (finished.current) return;
    finished.current = true;
    speak.stop();
    onDone({ answers: given, nearBeginning });
  };

  const target = useMemo(() => nextProbeRank(selfReport, answers), [selfReport, answers]);
  const word = useMemo(() => (lexicon && target !== null ? wordNearRank(lexicon, target, asked.current) : null), [lexicon, target]);
  const total = params.PLACEMENT_PROBE_ITEMS;

  // The staircase has run out (or the word list has): hand back what was answered.
  useEffect(() => {
    if (lexicon && (target === null || word === null)) finish(answers);
    // `finish` is stable in effect: it only acts once.
  }, [lexicon, target, word, answers]);

  useEffect(() => {
    wordRef.current?.focus({ preventScroll: true });
  }, [word?.id]);

  if (failed) {
    return (
      <EmptyState
        title="The word list could not be loaded"
        action={
          <Button variant="secondary" onClick={() => finish([])}>
            Skip the placement
          </Button>
        }
      >
        You may be offline. You can skip this: the app starts gently and finds your level as you go.
      </EmptyState>
    );
  }
  if (!lexicon || !word) {
    return (
      <div className="flex min-h-48 items-center justify-center text-primary">
        <Spinner size="lg" label="Getting a few words ready" />
      </div>
    );
  }

  const answer = (known: boolean) => {
    asked.current.add(word.id);
    const next = [...answers, { rank: word.rank, known }];
    // Nothing known among the first few, easiest words: no need to keep asking.
    if (next.length >= EARLY_STOP && next.every((item) => !item.known)) {
      finish(next, true);
      return;
    }
    setAnswers(next);
  };

  const audioKey = `probe:${word.id}`;
  const canHear = !noAudio && speech?.canSpeak !== false;

  return (
    <div>
      <p className="text-sm text-muted" role="status">
        Word {answers.length + 1} of at most {total}
      </p>
      <div className="mt-3 flex min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-line bg-surface px-5 py-8 text-center shadow-sm">
        <p ref={wordRef} tabIndex={-1} className="tl tl-xl text-ink focus:outline-none" {...langAttrs(lang)}>
          {word.lemma}
        </p>
        {word.rom ? (
          <p className="text-base text-muted" {...romanAttrs(lang)}>
            {word.rom}
          </p>
        ) : null}
        {canHear ? (
          <AudioButton className="mt-2" size="sm" state={speak.stateOf(audioKey)} onPlay={() => speak.speak(word.lemma, lang, audioKey)} onStop={speak.stop} label={`Hear “${word.lemma}”`} />
        ) : null}
      </div>
      <p className="mt-4 text-center text-muted">Do you know what it means?</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={() => answer(false)}>
          Not yet
        </Button>
        <Button variant="secondary" size="lg" onClick={() => answer(true)}>
          I know it
        </Button>
      </div>
      <div className="mt-5 text-center">
        <Button variant="ghost" onClick={() => finish(answers)}>
          {answers.length === 0 ? 'Skip this' : 'That’s enough — place me'}
        </Button>
      </div>
    </div>
  );
}
