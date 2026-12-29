/**
 * After the conversation: did the goal get done, one specific thing that went well, and a word
 * that corrections come next. Competence information only — no points, no grades (rule 12).
 */
import { ArrowRight, CircleCheck, CircleDashed, PencilLine, RefreshCw, Sparkle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { TaskDebrief, TaskScenario } from '@/contracts';
import { Button, Spinner } from '@/ui';
import type { JudgedSteps } from './conversation';
import { isWholeGoal, StepMark } from './GoalTracker';
import { ActionRow } from './shared/ActionRow';
import { useSlow } from './shared/useSlow';
import type { Failure } from './shared/failure';

/** How long the review may take before the learner is offered a way to carry on without it. */
export const SLOW_DEBRIEF_MS = 15_000;

export interface DebriefProps {
  scenario: TaskScenario;
  /** Where each step stands, with the look back taken into account (`judgedSteps`). */
  criteriaMet: readonly boolean[];
  /** Whether the look back changed what was ticked along the way: said once, here. */
  revised?: JudgedSteps['revised'];
  /** undefined while the conversation is being looked over. */
  debrief: TaskDebrief | undefined;
  failure: Failure | null;
  /** Name of the connected model, so the learner knows who wrote the review. */
  modelLabel: string | null;
  /** The learner had no turns: there is nothing to look back on. */
  empty: boolean;
  onRetry: () => void;
  onContinue: () => void;
}

const REVISED_NOTE: Record<Exclude<JudgedSteps['revised'], 'none'>, string> = {
  completed: 'Looking back over the whole conversation, every step was done. That look back is the one that counts.',
  withdrawn: 'Looking back over the whole conversation, the goal was not fully reached. That look back is the one that counts.',
};

export function Debrief({ scenario, criteriaMet, revised = 'none', debrief, failure, modelLabel, empty, onRetry, onContinue }: DebriefProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = debrief !== undefined || failure !== null || empty;
  const slow = useSlow(!ready, SLOW_DEBRIEF_MS);
  useEffect(() => {
    if (ready) heading.current?.focus({ preventScroll: false });
  }, [ready]);

  if (!ready) {
    return (
      <div className="flex flex-col gap-3 border-t border-line pt-5">
        <p className="flex items-center gap-3 text-muted" role="status">
          <Spinner label="" size="sm" />
          <span>{slow ? 'Still looking back over the conversation. A slower model can need a minute or two.' : 'Looking back over the conversation…'}</span>
        </p>
        {slow ? (
          <Button variant="ghost" size="sm" className="self-start" onClick={onContinue}>
            Carry on without it
          </Button>
        ) : null}
      </div>
    );
  }

  if (!debrief) {
    return (
      <section className="flex flex-col gap-4 border-t border-line pt-5" aria-label="How it went">
        <h3 ref={heading} tabIndex={-1} className="display text-xl text-ink focus:outline-none">
          {empty ? 'Stopped before it began' : (failure?.title ?? 'The conversation could not be looked over')}
        </h3>
        <p className="text-muted">{empty ? 'Nothing was said, so there is nothing to look back on.' : `${failure?.message ?? ''} What you said is saved either way.`}</p>
        <ActionRow>
          {!empty ? (
            <Button variant="secondary" leading={<RefreshCw className="size-4" />} onClick={onRetry}>
              Try again
            </Button>
          ) : null}
          <Button trailing={<ArrowRight className="size-5" />} onClick={onContinue}>
            Continue
          </Button>
        </ActionRow>
      </section>
    );
  }

  const count = debrief.errors.length;
  // With no usable grade and no errors found, the model did not actually look the conversation
  // over (it was unreachable, or returned nothing usable): do not say that it did.
  const reviewed = debrief.confidence > 0 || count > 0;
  const steps = scenario.successCriteria;
  const met = criteriaMet;
  // A goal that is one thing to do: there are no steps to have done some of, and a list of one
  // that repeats the goal (which is still on screen above) says nothing.
  const oneStep = steps.length === 1;
  const listed = !isWholeGoal(scenario.goal, steps);
  return (
    <section className="flex flex-col gap-5 border-t border-line pt-5" aria-label="How it went">
      <div className="flex items-start gap-3">
        {debrief.goalMet ? <CircleCheck className="mt-1 size-6 shrink-0 text-moss-ink" aria-hidden="true" /> : <CircleDashed className="mt-1 size-6 shrink-0 text-muted" aria-hidden="true" />}
        <div className="min-w-0">
          <h3 ref={heading} tabIndex={-1} className="display text-xl text-ink focus:outline-none">
            {debrief.goalMet ? 'You got it done' : 'Not all the way there this time'}
          </h3>
          <p className="mt-1 text-base text-muted">{debrief.goalMet ? scenario.canDo : oneStep ? 'What you managed to say still counts.' : 'The steps you did still count.'}</p>
          {revised !== 'none' ? (
            <p className="mt-1 text-sm text-muted" data-testid="judgement-note">
              {revised === 'completed' && oneStep ? 'Looking back over the whole conversation, the goal was reached. That look back is the one that counts.' : REVISED_NOTE[revised]}
            </p>
          ) : null}
        </div>
      </div>

      {!debrief.goalMet && steps.length > 0 && listed && revised !== 'withdrawn' ? (
        <ul className="flex flex-col gap-1.5 ps-9">
          {steps.map((step, i) => (
            <li key={step} className="flex items-start gap-2.5 text-sm">
              <StepMark met={met[i] === true} className="mt-px" />
              <span className={met[i] ? 'text-ink' : 'text-muted'}>
                {step}
                <span className="sr-only">{met[i] ? ' — done' : ' — not yet'}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex items-start gap-3 rounded-lg bg-moss-soft p-4 hc:border hc:border-line-strong" data-testid="went-well">
        <Sparkle className="mt-0.5 size-5 shrink-0 text-moss-ink" aria-hidden="true" />
        <div className="min-w-0">
          <p className="eyebrow text-moss-ink">What went well</p>
          <p className="mt-1 text-base text-ink">{debrief.wentWell}</p>
        </div>
      </div>

      <div className="flex items-start gap-3" data-testid="corrections-next">
        <PencilLine className="mt-0.5 size-5 shrink-0 text-terra-ink" aria-hidden="true" />
        <p className="text-base text-ink">
          {count === 0
            ? reviewed
              ? 'Nothing to correct came up this time.'
              : 'Your model did not get to look this over, so there are no corrections this time.'
            : count === 1
              ? 'Next, a closer look at one thing you said.'
              : `Next, a closer look at ${count === 2 ? 'two' : 'three'} things you said.`}
          {count > 0 ? <span className="block text-sm text-muted">You were not interrupted for them, so now is the time.</span> : null}
        </p>
      </div>

      <ActionRow note={reviewed ? <span className="text-xs text-subtle">Looked over by {modelLabel ?? 'your AI model'}. It can miss things or get them wrong.</span> : undefined}>
        <Button trailing={<ArrowRight className="size-5" />} onClick={onContinue}>
          Continue
        </Button>
      </ActionRow>
    </section>
  );
}
