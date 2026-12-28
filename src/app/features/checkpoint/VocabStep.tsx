/**
 * Yes/no vocabulary: one word at a time, "do you know what it means?". Some of the words are
 * invented — the learner is told so, but not which — and that is what makes the count honest.
 * Built for speed: two equal buttons under the thumb, or the arrow / Y / N keys.
 */
import { Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CheckpointContent, LangCode } from '@/contracts';
import { Button, langAttrs, romanAttrs } from '@/ui';
import type { VocabAnswer } from './scoring';
import { StepHeader } from './StepHeader';

export interface VocabStepProps {
  lang: LangCode;
  words: CheckpointContent['vocab'];
  /** Show romanisation under the word (only when every word, real or invented, has one). */
  showRom: boolean;
  onActivity: () => void;
  /** Called after every answer (and every undo) with the answers so far. */
  onProgress?: (answers: VocabAnswer[]) => void;
  onDone: (answers: VocabAnswer[]) => void;
  /** Leave the checkpoint here, keeping the answers so far. */
  onStop: (answers: VocabAnswer[]) => void;
}

export function VocabStep({ lang, words, showRom, onActivity, onProgress, onDone, onStop }: VocabStepProps) {
  const [answers, setAnswers] = useState<VocabAnswer[]>([]);
  const index = answers.length;
  const word = words[index];
  const attrs = langAttrs(lang);
  // Keys must act on the word that is on screen now, not the one from the last render.
  const latest = useRef({ answers, word });
  latest.current = { answers, word };

  const answer = (yes: boolean) => {
    const { answers: sofar, word: shown } = latest.current;
    if (!shown) return;
    onActivity();
    const next = [...sofar, { text: shown.text, real: shown.real, yes, ...(shown.rank !== undefined ? { rank: shown.rank } : {}), ...(shown.itemId ? { itemId: shown.itemId } : {}) }];
    latest.current = { answers: next, word: words[next.length] };
    setAnswers(next);
    onProgress?.(next);
    if (next.length >= words.length) onDone(next);
  };

  const undo = () => {
    onActivity();
    const next = latest.current.answers.slice(0, -1);
    latest.current = { answers: next, word: words[next.length] };
    setAnswers(next);
    onProgress?.(next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if (key === 'arrowright' || key === 'y') {
        event.preventDefault();
        answer(true);
      } else if (key === 'arrowleft' || key === 'n') {
        event.preventDefault();
        answer(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `answer` reads the latest state through a ref
  }, []);

  if (!word) return null;

  return (
    <div className="flex flex-col gap-5" data-testid="vocab-step">
      <StepHeader label="Words" index={index} total={words.length} />
      <p className="text-base text-muted">Do you know what this word means?</p>

      <div className="flex min-h-36 flex-col items-center justify-center gap-1 rounded-lg bg-sunken px-4 py-6" aria-live="polite" aria-atomic="true">
        <p className="tl tl-xl text-center" {...attrs} data-testid="vocab-word">
          {word.text}
        </p>
        {showRom && word.rom ? (
          <p className="text-base text-muted" {...romanAttrs(lang)}>
            {word.rom}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" size="lg" onClick={() => answer(false)}>
          No
        </Button>
        <Button variant="secondary" size="lg" onClick={() => answer(true)}>
          Yes
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {index > 0 ? (
          <Button variant="ghost" size="sm" leading={<Undo2 className="size-4" />} onClick={undo}>
            Undo
          </Button>
        ) : null}
        <p className="hidden text-xs text-subtle desk:block">Keys: ← or N for no · → or Y for yes</p>
        <Button variant="ghost" size="sm" className="ms-auto" onClick={() => onStop(latest.current.answers)}>
          Stop here
        </Button>
      </div>
    </div>
  );
}
