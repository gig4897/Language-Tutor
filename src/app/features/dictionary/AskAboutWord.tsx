import { BookCheck, MessageCircleQuestion, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { GrammarPoint, LangCode } from '@/contracts';
import { Banner, Button, Chip, Tag, TextField } from '@/ui';
import { useServices } from '../../services';
import { useLearner } from '../../state/learner';
import type { WordView } from '../words/model';

const SUGGESTIONS = ['How is it used?', 'Is it formal or casual?', 'What is it easily confused with?'];

interface Answer {
  question: string;
  answer: string;
  grounded: boolean;
  /** Titles of the vetted grammar notes the answer rests on. */
  notes: string[];
}

function problemOf(error: unknown): { message: string; hint?: string } {
  if (error && typeof error === 'object' && (error as { name?: string }).name === 'ModelError') {
    const { message, hint } = error as { message: string; hint?: string };
    return { message, hint };
  }
  return { message: 'The question could not be answered just now.', hint: 'Check your connection and ask again.' };
}

/**
 * "Ask about this word" — a quiet extra for learners with a model connected. The tutor answers
 * from the vetted grammar notes when one applies (and says so); anything else is labelled as an
 * AI answer that may be wrong.
 */
export function AskAboutWord({ view, lang, modelLabel }: { view: WordView; lang: LangCode; modelLabel: string | null }) {
  const { tutor, engine, content } = useServices();
  const { state, profile, lexicon } = useLearner();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [problem, setProblem] = useState<{ message: string; hint?: string } | null>(null);
  const request = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const ready = state !== null;

  // A different word: start clean.
  useEffect(() => {
    request.current++;
    setOpen(false);
    setQuestion('');
    setBusy(false);
    setAnswer(null);
    setProblem(null);
  }, [view.itemId]);

  const ask = async (text: string) => {
    const asked = text.trim();
    if (!asked || !state || busy) return;
    const id = ++request.current;
    setBusy(true);
    setProblem(null);
    try {
      const context = engine.learnerContext(state, profile, lexicon);
      const result = await tutor.explain({ lang, sentence: view.headword, question: `About “${view.headword}”: ${asked}`, context });
      if (id !== request.current) return;
      let notes: string[] = [];
      if (result.grammarIds.length > 0) {
        const grammar: GrammarPoint[] = await content.grammar(lang).catch(() => []);
        notes = result.grammarIds.map((gid) => grammar.find((point) => point.id === gid)?.title).filter((title): title is string => Boolean(title));
      }
      if (id !== request.current) return;
      setAnswer({ question: asked, answer: result.answer, grounded: result.grounded, notes });
      setQuestion('');
    } catch (error) {
      if (id === request.current) setProblem(problemOf(error));
    } finally {
      if (id === request.current) setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        leading={<MessageCircleQuestion className="size-4" />}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >
        Ask about this word
      </Button>
    );
  }

  return (
    <section aria-label="Ask about this word">
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void ask(question);
        }}
        className="flex items-end gap-2"
      >
        <TextField
          ref={inputRef}
          label="Ask about this word"
          placeholder="What do you want to know?"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          wrapperClassName="min-w-0 flex-1"
          enterKeyHint="send"
          autoComplete="off"
        />
        <Button type="submit" variant="tonal" loading={busy} disabled={!question.trim() || !ready} className="mb-0.5">
          Ask
        </Button>
      </form>
      {answer || busy ? null : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <Chip key={suggestion} disabled={!ready} onClick={() => void ask(suggestion)}>
              {suggestion}
            </Chip>
          ))}
        </div>
      )}
      <div role="status" aria-live="polite">
        {busy ? <p className="mt-3 text-sm text-muted">Asking {modelLabel ?? 'your model'}…</p> : null}
        {problem ? (
          <Banner tone="correction" className="mt-3" title={problem.message}>
            {problem.hint}
          </Banner>
        ) : null}
        {answer && !busy ? (
          <div className="mt-3 rounded-lg border border-line p-4">
            <p className="text-sm text-muted">{answer.question}</p>
            <p className="mt-1.5 text-base text-ink">{answer.answer}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
              {answer.grounded ? (
                <>
                  <Tag tone="known" icon={<BookCheck className="size-3.5" />}>
                    From the vetted notes
                  </Tag>
                  {answer.notes.length > 0 ? <span className="text-xs text-subtle">{answer.notes.join(' · ')}</span> : null}
                </>
              ) : (
                <>
                  <Tag tone="new" icon={<Sparkles className="size-3.5" />}>
                    AI answer
                  </Tag>
                  <span className="text-xs text-subtle">Not from the vetted notes — it may be wrong.</span>
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
