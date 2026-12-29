/**
 * One of the learner's own errors, worked through the way rule 7 says:
 *
 *   'prompt' — a clue first; the learner tries to repair it themselves. Only if that does not
 *              land is the correct form shown, followed by one more try.
 *   'model'  — the form is new to them: show it with a short note, then they try it.
 *
 * Terracotta, not red: this is information about a sentence, not a verdict on a person.
 */
import { ArrowRight, Check, CircleHelp, PencilLine } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { FeedbackContent, LangCode, LearnerContext, Sentence } from '@/contracts';
import { checkIntelligibility } from '@/speech';
import { AudioButton, Button, cn, langAttrs, Spinner, TargetText, TextField } from '@/ui';
import type { RomanizationMode } from '@/ui';
import type { SpeakController } from '../../hooks';
import { useServices } from '../../services';
import { ActionRow } from './shared/ActionRow';
import { Composer } from './shared/Composer';
import type { ComposerMessage } from './shared/Composer';

export type FeedbackItemContent = FeedbackContent['items'][number];

export interface RetryOutcome {
  move: 'prompt' | 'model';
  correct: boolean;
  close: boolean;
  ms: number;
  /** "Why?" or a gloss was opened before answering. */
  assisted: boolean;
  skill: 'speaking' | 'writing';
}

/** How the item ended, for the one-line summary it folds into. */
export type ItemResult = 'repaired' | 'practised' | 'seen' | 'skipped';

export interface FeedbackItemProps {
  lang: LangCode;
  item: FeedbackItemContent;
  context: LearnerContext;
  romanization: RomanizationMode;
  speak: SpeakController;
  canSpeak: boolean;
  /** A model is connected, so "Why?" can also be applied to this sentence. */
  hasModel: boolean;
  last: boolean;
  onRetry: (outcome: RetryOutcome) => void;
  onNext: (result: ItemResult) => void;
  onActivity: () => void;
}

type Stage =
  /** prompt move: clue on screen, waiting for a self-repair */
  | 'try'
  /** the correct form is on screen */
  | 'shown'
  /** the correct form is hidden again and the learner tries it */
  | 'retry'
  | 'done';

const GAP = '＿＿＿';

/** At most two sentences of a note (the pack and the tutor already aim for this; here it is guaranteed). */
export function twoSentences(note: string): string {
  const parts = note.trim().match(/[^.!?…]+(?:[.!?…]+["”’)]*|$)/g) ?? [];
  return parts.slice(0, 2).join('').trim();
}

/** The clue without its "You said: “…”." lead-in, which the screen shows in its own block. */
export function clueBody(clue: string, said: string): string {
  const lead = `You said: “${said}”.`;
  return (clue.startsWith(lead) ? clue.slice(lead.length) : clue).trim();
}

/** The corrected sentence with its changed part blanked out. */
function withGap(sentence: Sentence, gapIndex: number): Sentence {
  const tokens = sentence.tokens.map((token, i) => (i === gapIndex ? { ...token, surface: GAP, isWord: false, itemIds: [], gloss: undefined, rom: undefined } : token));
  return { ...sentence, text: tokens.map((token) => token.surface).join(''), rom: undefined, tokens };
}

export function FeedbackItem({ lang, item, context, romanization, speak, canSpeak, hasModel, last, onRetry, onNext, onActivity }: FeedbackItemProps) {
  const { tools, tutor } = useServices();
  const { error, retry } = item;
  const attrs = langAttrs(lang);
  const headingId = useId();
  const [stage, setStage] = useState<Stage>(item.move === 'prompt' ? 'try' : 'shown');
  const [result, setResult] = useState<ItemResult>('seen');
  /** What the last check found, for the line of feedback under the answer. */
  const [verdict, setVerdict] = useState<{ correct: boolean; close: boolean; given: string } | null>(null);
  const [gap, setGap] = useState('');
  const [why, setWhy] = useState(false);
  const [applied, setApplied] = useState<{ state: 'idle' | 'loading' | 'done' | 'none'; answer?: string }>({ state: 'idle' });
  const startedAt = useRef(Date.now());
  const helped = useRef(false);
  const audioKey = `feedback-${error.id}`;

  const cloze = retry.prompt === 'cloze' && retry.gapTokenIndex !== undefined;
  const gapped = useMemo(() => (cloze && retry.gapTokenIndex !== undefined ? withGap(retry.sentence, retry.gapTokenIndex) : null), [cloze, retry]);
  const note = twoSentences(error.note);
  const clue = clueBody(item.clue, error.said);

  const check = (given: string, spoken: boolean): { correct: boolean; close: boolean } => {
    if (spoken) {
      const heard = checkIntelligibility(tools, lang, retry.answers[0] ?? error.corrected, given);
      return { correct: heard.understood, close: !heard.understood && heard.match >= 0.6 };
    }
    const compared = tools.compare(lang, retry.answers, given);
    return { correct: compared.correct, close: !compared.correct && compared.close };
  };

  const answer = (given: string, via: 'spoke' | 'typed') => {
    onActivity();
    const checked = check(given, via === 'spoke');
    const move = stage === 'try' ? 'prompt' : 'model';
    onRetry({ move, ...checked, ms: Date.now() - startedAt.current, assisted: helped.current, skill: via === 'spoke' ? 'speaking' : 'writing' });
    setVerdict({ ...checked, given });
    startedAt.current = Date.now();
    helped.current = false;
    if (stage === 'try' && !checked.correct) {
      // The self-repair did not land: now, and only now, the correct form is shown.
      setStage('shown');
      return;
    }
    setResult(checked.correct ? (move === 'prompt' ? 'repaired' : 'practised') : 'seen');
    setStage('done');
  };

  const showMe = () => {
    onActivity();
    onRetry({ move: 'prompt', correct: false, close: false, ms: Date.now() - startedAt.current, assisted: helped.current, skill: retry.skill === 'speaking' ? 'speaking' : 'writing' });
    setVerdict(null);
    startedAt.current = Date.now();
    setStage('shown');
  };

  const submitGap = (event: FormEvent) => {
    event.preventDefault();
    if (gap.trim()) answer(gap.trim(), 'typed');
  };

  const applyToSentence = () => {
    setApplied({ state: 'loading' });
    tutor.explain({ lang, sentence: error.corrected, question: `Why “${error.corrected}” and not “${error.said}”?`, context }).then(
      (out) => setApplied(out.grounded && out.answer.trim() ? { state: 'done', answer: out.answer.trim() } : { state: 'none' }),
      () => setApplied({ state: 'none' }),
    );
  };

  const corrected = (
    <div className="flex items-start gap-1.5">
      {canSpeak ? (
        <AudioButton size="sm" variant="ghost" className="mt-0.5 -ms-2" label="Hear the corrected sentence" state={speak.stateOf(audioKey)} onPlay={() => speak.speak(error.corrected, lang, audioKey)} onStop={speak.stop} />
      ) : null}
      <TargetText
        className="min-w-0 flex-1"
        sentence={retry.sentence}
        lang={lang}
        size="md"
        romanization={romanization}
        tokenRomanization={(token) => token.romanization}
        translation={retry.sentence.en ? 'reveal' : 'hidden'}
        onLookup={() => {
          helped.current = true;
        }}
        speakingCharIndex={speak.activeKey === audioKey ? speak.charIndex : null}
      />
    </div>
  );

  const canAskWhy = item.grammar !== undefined && (stage === 'shown' || stage === 'done');
  const skip = (
    <Button variant="ghost" size="sm" onClick={() => onNext('skipped')}>
      Skip this one
    </Button>
  );

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4" data-testid="feedback-item" data-move={item.move} data-stage={stage}>
      <h4 id={headingId} className="sr-only">
        {item.move === 'prompt' ? 'Something to repair' : 'Something new'}
      </h4>

      <div className="rounded-lg bg-terra-soft px-4 py-3 hc:border hc:border-line-strong">
        <p className="eyebrow flex items-center gap-1.5 text-terra-ink">
          <PencilLine className="size-3.5" aria-hidden="true" />
          You said
        </p>
        <p className="tl tl-sm mt-1" {...attrs}>
          {error.said}
        </p>
      </div>

      {stage === 'try' ? (
        <>
          <p className="text-base text-ink" data-testid="clue">
            {clue}
          </p>
          <Composer lang={lang} prefer={retry.prompt === 'speak' ? 'speak' : 'type'} label="Your corrected sentence" placeholder="Say it again, corrected" onActivity={onActivity} onListenStart={speak.stop} onSend={(message: ComposerMessage) => answer(message.text, message.via)} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={showMe}>
              Show me
            </Button>
            {skip}
          </div>
        </>
      ) : null}

      {stage === 'shown' ? (
        <>
          {verdict ? (
            <div role="status">
              <p className="text-base text-ink">{verdict.close ? 'Very close. Compare yours with the version below.' : 'Not quite. Compare yours with the version below.'}</p>
              <p className="tl tl-sm mt-1 text-muted" {...attrs} data-testid="your-version">
                {verdict.given}
              </p>
            </div>
          ) : null}
          <div data-testid="model-answer">
            <p className="eyebrow mb-1">{item.move === 'model' ? 'A natural way to say it' : 'One way to say it'}</p>
            {corrected}
            {note ? <p className="mt-2 text-base text-muted">{note}</p> : null}
          </div>
        </>
      ) : null}

      {stage === 'retry' ? (
        gapped ? (
          <form onSubmit={submitGap} className="flex flex-col gap-3">
            <p className="text-base text-ink">Fill in what is missing.</p>
            <TargetText sentence={gapped} lang={lang} size="md" romanization="off" interactive={false} />
            <TextField
              label="The missing part"
              hideLabel
              size="lg"
              value={gap}
              onChange={(event) => {
                setGap(event.target.value);
                onActivity();
              }}
              placeholder="The missing part"
              lang={attrs.lang}
              dir="auto"
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              enterKeyHint="done"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {skip}
              <Button type="submit" disabled={!gap.trim()}>
                Check
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="text-base text-ink">Now say the whole thing, corrected.</p>
            <Composer lang={lang} prefer={retry.prompt === 'speak' ? 'speak' : 'type'} label="Your corrected sentence" placeholder="Say it again, corrected" autoFocus onActivity={onActivity} onListenStart={speak.stop} onSend={(message: ComposerMessage) => answer(message.text, message.via)} />
            <div className="flex justify-end">{skip}</div>
          </>
        )
      ) : null}

      {stage === 'done' ? (
        <>
          <div role="status" className={cn('flex items-start gap-2.5 text-base', verdict?.correct ? 'text-moss-ink' : 'text-ink')} data-testid="verdict">
            {verdict?.correct ? <Check className="mt-0.5 size-5 shrink-0" strokeWidth={2.5} aria-hidden="true" /> : <PencilLine className="mt-0.5 size-5 shrink-0 text-terra-ink" aria-hidden="true" />}
            <span>
              {verdict?.correct
                ? result === 'repaired'
                  ? 'You fixed it yourself.'
                  : 'That is it.'
                : verdict
                  ? `${verdict.close ? 'Very close' : 'Not quite'} — here it is once more. It will come back in your reviews.`
                  : 'Here it is. It will come back in your reviews.'}
            </span>
          </div>
          <div data-testid="model-answer">
            {corrected}
            {note ? <p className="mt-2 text-base text-muted">{note}</p> : null}
          </div>
        </>
      ) : null}

      {why && item.grammar && canAskWhy ? (
        <div className="rounded-lg border border-line p-4 hc:border-line-strong" data-testid="why">
          <p className="eyebrow">{item.grammar.title}</p>
          <p className="mt-1 text-base text-ink">{item.grammar.summary}</p>
          {item.grammar.examples[0] ? (
            <p className="mt-2 text-sm text-muted">
              <span className="tl tl-sm text-ink" {...attrs}>
                {item.grammar.examples[0].text}
              </span>{' '}
              — {item.grammar.examples[0].en}
            </p>
          ) : null}
          <p className="mt-3 text-xs text-subtle">From the grammar notes that come with the app.</p>
          {hasModel ? (
            <div className="mt-3 border-t border-line pt-3">
              {applied.state === 'idle' ? (
                <Button variant="ghost" size="sm" onClick={applyToSentence}>
                  How does that apply here?
                </Button>
              ) : applied.state === 'loading' ? (
                <p className="flex items-center gap-2 text-sm text-muted" role="status">
                  <Spinner size="sm" label="" /> Applying the note to your sentence…
                </p>
              ) : applied.state === 'done' ? (
                <div data-testid="why-applied">
                  <p className="text-base text-ink">{applied.answer}</p>
                  <p className="mt-2 text-xs text-subtle">Your AI model applied the note above to your sentence. It can get this wrong.</p>
                </div>
              ) : (
                <p className="text-sm text-muted">There is nothing more to add for this sentence.</p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {stage === 'shown' ? (
        <ActionRow>
          {skip}
          {canAskWhy ? <WhyButton open={why} onToggle={() => setWhy((value) => !value)} /> : null}
          <Button
            trailing={<ArrowRight className="size-5" />}
            onClick={() => {
              onActivity();
              speak.stop();
              setVerdict(null);
              setWhy(false);
              startedAt.current = Date.now();
              setStage('retry');
            }}
          >
            Now you try
          </Button>
        </ActionRow>
      ) : null}

      {stage === 'done' ? (
        <ActionRow>
          {canAskWhy ? <WhyButton open={why} onToggle={() => setWhy((value) => !value)} /> : null}
          <Button
            trailing={<ArrowRight className="size-5" />}
            onClick={() => {
              speak.stop();
              onNext(result);
            }}
          >
            {last ? 'Continue' : 'Next'}
          </Button>
        </ActionRow>
      ) : null}
    </section>
  );
}

function WhyButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button variant="ghost" leading={<CircleHelp className="size-4" />} aria-expanded={open} onClick={onToggle}>
      Why?
    </Button>
  );
}
