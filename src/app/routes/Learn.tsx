/**
 * /learn — the continuous stream. The learner opens the app and picks up the thread: one
 * activity at a time, chosen by the engine, realised by the tutor, with finished ones folded
 * into a line and a natural place to stop after each. No chapters, no "lesson complete".
 */
import { ArrowRight, ChevronRight, RotateCcw } from 'lucide-react';
import { Link, Navigate } from 'react-router';
import type { LearnerState } from '@/contracts';
import { Button, buttonClasses, Card, cn, EmptyState, FluencySpark, LevelBadge, Skeleton, StrandBalance, Stream, StreamCard } from '@/ui';
import { StreamView, useStream } from '../features/stream';
import type { LearnerAbilities } from '../features/stream';
import { useActiveLang, useOnline } from '../hooks';
import { Page } from '../shell/Page';

export default function Learn() {
  const { hasChosen, info } = useActiveLang();
  const { snapshot, controller, abilities, learner, lang } = useStream();
  const online = useOnline();

  // No language chosen yet: the welcome is where that happens.
  if (!hasChosen) return <Navigate to="/welcome" replace />;

  if (learner.error) {
    return (
      <Page title="Learn" hideTitle>
        <EmptyState
          title={online ? `${info.name} could not be loaded` : `${info.name} is not on this device yet`}
          action={
            <Button leading={<RotateCcw className="size-4" aria-hidden="true" />} onClick={learner.retry}>
              Try again
            </Button>
          }
        >
          {online
            ? 'The words and lessons for this language did not arrive. Your progress is safe on this device.'
            : 'You are offline, and this language has not been opened here before, so its words and lessons are not saved yet. Once it has loaded one time it works without a connection.'}
        </EmptyState>
      </Page>
    );
  }

  const state = learner.ready && learner.lang === lang ? learner.state : null;
  const firstTime = snapshot.firstTime && snapshot.trace.length === 0;

  return (
    <Page title="Learn" hideTitle aside={<LearnAside state={state} abilities={abilities} />} asideOnPhone="hidden">
      <ScoreChip state={state} />

      <h2 className="display mb-4 text-2xl text-ink desk:mb-2 desk:text-4xl">{firstTime ? `Your first ${info.name}` : 'Pick up the thread'}</h2>
      {/* Phones go straight to the activity; the line is for a first visit and for wide screens. */}
      <p className={cn('mb-4 text-base text-muted desk:mb-7', firstTime ? '-mt-2 desk:mt-0' : 'hidden desk:block')}>
        {firstTime ? 'A few minutes at a time is enough. Stop whenever you need to.' : 'One thing at a time, chosen for where you are right now.'}
      </p>

      {state ? (
        <StreamView snapshot={snapshot} controller={controller} abilities={abilities} lang={lang} />
      ) : (
        <Stream label="Today">
          <StreamCard state="upcoming">
            <p className="mb-3 text-sm text-muted" role="status">
              Opening {info.name}.
            </p>
            <Skeleton lines={3} />
          </StreamCard>
        </Stream>
      )}
    </Page>
  );
}

/** Phones: the score in one quiet line that leads to Progress, so the activity starts near the top. */
function ScoreChip({ state }: { state: LearnerState | null }) {
  if (!state) return <div className="mb-5 h-14 rounded-xl border border-line bg-surface desk:hidden" aria-hidden="true" />;
  const { fluency } = state;
  const score = Math.round(fluency.score);
  return (
    <Link
      to="/progress"
      aria-label={`Fluency ${score}, level ${fluency.cefr}. See your progress`}
      className="mb-5 flex min-h-14 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 desk:hidden"
    >
      <span className="numeral text-3xl text-ink">{score}</span>
      <LevelBadge level={fluency.cefr} size="sm" />
      {fluency.history.length > 1 ? <FluencySpark history={fluency.history} width={96} height={30} className="ms-auto min-w-0 !shrink" /> : <span className="ms-auto text-sm text-muted">Fluency</span>}
      <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
    </Link>
  );
}

function LearnAside({ state, abilities }: { state: LearnerState | null; abilities: LearnerAbilities }) {
  if (!state) {
    return (
      <Card padding="sm" className="desk:p-5">
        <Skeleton lines={3} />
      </Card>
    );
  }
  const { fluency, week, strands } = state;
  const remaining = Math.max(0, week.goalDays - week.daysThisWeek);
  const studied = Object.values(strands.ms).some((ms) => ms > 0);
  return (
    <div className="flex flex-col gap-4">
      <Card as="section" aria-label="Your fluency" padding="sm" className="desk:p-5">
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">Fluency</p>
            <p className="mt-1 flex items-baseline gap-2.5">
              <span className="numeral text-4xl text-ink">{Math.round(fluency.score)}</span>
              <LevelBadge level={fluency.cefr} size="sm" />
            </p>
          </div>
          {fluency.history.length > 1 ? <FluencySpark history={fluency.history} width={92} height={40} /> : null}
        </div>
        <Link to="/progress" className="tap-area mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink hover:underline">
          {fluency.history.length > 1 ? 'See how it has moved' : 'How the score works'} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Card>

      <Card as="section" aria-label="This week" padding="sm" className="desk:p-5">
        <p className="eyebrow">This week</p>
        <p className="mt-1.5 text-ink">
          <span className="font-semibold">
            {week.daysThisWeek} {week.daysThisWeek === 1 ? 'day' : 'days'}
          </span>{' '}
          so far. <span className="text-muted">{remaining > 0 ? `${remaining} more reaches the ${week.goalDays} you aimed for.` : 'That is what you aimed for.'}</span>
        </p>
        {studied ? (
          <div className="mt-5 border-t border-line pt-4">
            <p className="eyebrow mb-3">Balance</p>
            <StrandBalance balance={strands} variant="compact" />
          </div>
        ) : null}
      </Card>

      {abilities.ready && !abilities.hasModel ? (
        <Card as="section" aria-label="Model" padding="sm" className="desk:p-5">
          <p className="eyebrow">No model connected</p>
          <p className="mt-1.5 text-sm text-muted">Reviews, sounds, script and reading practice run from the app itself. A model of your own adds stories, conversations and feedback.</p>
          <Link to="/connect" className={cn(buttonClasses({ size: 'sm', variant: 'tonal' }), 'mt-3')}>
            Connect a model
          </Link>
        </Card>
      ) : null}
    </div>
  );
}
