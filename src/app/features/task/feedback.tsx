/**
 * Feedback — the learner's own errors, after a task (rule 7): at most three, one at a time,
 * each a clue or a model first, a short note, and a retry. Finished ones fold into a line.
 *
 * Every retry is recorded with `record.feedbackRetry`; the activity closes with
 * `record.activityFinished`. `onDone` is called exactly once, after the last item; after each
 * retry the stream's session is given the events to keep if the learner leaves part-way.
 */
import { Check, PencilLine } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FeedbackContent, NewEvent } from '@/contracts';
import { record } from '@/engine';
import { langAttrs, useA11yPref } from '@/ui';
import { useModelConnections, useSpeak } from '../../hooks';
import { useActivitySession } from '../stream/session';
import type { ActivityProps } from '../stream/types';
import { FeedbackItem } from './FeedbackItem';
import type { ItemResult, RetryOutcome } from './FeedbackItem';
import { useActiveTime } from './shared/useActiveTime';
import { useLiveSpeechStatus } from './shared/useListen';

/** Rule 7: never more than three errors after a task, whatever the content holds. */
export const MAX_FEEDBACK_ITEMS = 3;

const COUNT_WORD = ['', 'One thing', 'Two things', 'Three things'];

export default function FeedbackActivity({ plan, content, state: learner, context, onDone }: ActivityProps<FeedbackContent>) {
  const lang = plan.lang;
  const items = content.items.slice(0, MAX_FEEDBACK_ITEMS);
  const speak = useSpeak();
  const time = useActiveTime();
  const noAudio = useA11yPref('noAudio');
  const status = useLiveSpeechStatus(lang);
  const canSpeak = !noAudio && status?.canSpeak === true;
  const { connected } = useModelConnections();
  const session = useActivitySession();
  const attrs = langAttrs(lang);

  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<ItemResult[]>([]);
  const events = useRef<NewEvent[]>([]);
  const finished = useRef(false);
  const latest = useRef({ plan, onDone });
  latest.current = { plan, onDone };

  const finish = useCallback(
    (completed: boolean) => {
      if (finished.current) return;
      finished.current = true;
      const now = latest.current;
      now.onDone({ events: [...events.current, ...record.activityFinished({ plan: now.plan, ms: time.total(), completed, now: Date.now() })], completed });
    },
    [time],
  );

  // Nothing to work on (should not happen: the tutor does not build an empty feedback): move on.
  const empty = items.length === 0;
  useEffect(() => {
    if (empty && !finished.current) {
      finished.current = true;
      latest.current.onDone({ events: [], completed: true });
    }
  }, [empty]);

  /** One line for the thread: what happened to the errors looked at so far. */
  const describe = (done: readonly ItemResult[]) => {
    const fixed = done.filter((r) => r === 'repaired').length;
    const practised = done.filter((r) => r === 'practised').length;
    const later = done.filter((r) => r === 'seen').length;
    const parts = [fixed ? `${fixed} fixed yourself` : '', practised ? `${practised} practised` : '', later ? `${later} to come back to` : ''].filter(Boolean);
    session.describe(parts.length > 0 ? parts.join(', ') : 'A closer look at what you said');
  };

  const onRetry = (item: FeedbackContent['items'][number], outcome: RetryOutcome) => {
    time.touch();
    events.current.push(
      ...record.feedbackRetry({
        state: learner,
        error: item.error,
        move: outcome.move,
        correct: outcome.correct,
        close: outcome.close,
        ms: outcome.ms,
        assisted: outcome.assisted,
        skill: outcome.skill,
        activityId: plan.id,
        now: Date.now(),
      }),
    );
    // If the learner leaves now, these retries are what is kept.
    session.checkpoint([...events.current, ...record.activityFinished({ plan, ms: time.total(), completed: false })]);
  };

  const onNext = (result: ItemResult) => {
    time.touch();
    const next = [...results, result];
    setResults(next);
    describe(next);
    if (index + 1 >= items.length) finish(next.some((r) => r !== 'skipped'));
    else setIndex(index + 1);
  };

  const current = items[index];
  if (!current) return null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="display text-xl text-ink">A closer look</h3>
          {items.length > 1 ? (
            <p className="shrink-0 text-sm text-subtle tabular-nums">
              {index + 1} of {items.length}
            </p>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-muted">{COUNT_WORD[items.length]} you said in the conversation.</p>
      </div>

      {results.length > 0 ? (
        <ol className="flex flex-col gap-1.5" aria-label="Already looked at">
          {results.map((result, i) => {
            const item = items[i];
            if (!item) return null;
            return (
              <li key={item.error.id} className="flex items-start gap-2.5 text-sm text-muted" data-testid="folded-item" data-result={result}>
                {result === 'repaired' || result === 'practised' ? (
                  <Check className="mt-1 size-4 shrink-0 text-moss-ink" strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <PencilLine className="mt-1 size-4 shrink-0 text-terra-ink" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <span className="sr-only">{result === 'repaired' ? 'Fixed by you: ' : result === 'practised' ? 'Practised: ' : result === 'skipped' ? 'Skipped: ' : 'To come back to: '}</span>
                  <span className="tl tl-sm text-ink" {...attrs}>
                    {result === 'skipped' ? item.error.said : item.error.corrected}
                  </span>
                  {result === 'skipped' ? <span className="ms-2">skipped</span> : null}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}

      <div className={results.length > 0 ? 'border-t border-line pt-5' : undefined}>
        <FeedbackItem
          key={current.error.id}
          lang={lang}
          item={current}
          context={context}
          romanization={plan.constraints.romanization}
          speak={speak}
          canSpeak={canSpeak}
          hasModel={connected}
          last={index + 1 >= items.length}
          onRetry={(outcome) => onRetry(current, outcome)}
          onNext={onNext}
          onActivity={time.touch}
        />
      </div>
    </div>
  );
}
