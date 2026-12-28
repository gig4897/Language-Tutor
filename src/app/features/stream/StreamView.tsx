/**
 * The thread: today's finished activities folded into lines, the one in front of the learner,
 * and — between activities — a natural place to stop or keep going. No chapters, no
 * "lesson complete".
 */
import { ArrowRight, ChevronDown, CornerDownRight, Info, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { LangCode } from '@/contracts';
import { Button, buttonClasses, Chip, cn, Skeleton, Stream, StreamCard } from '@/ui';
import { VendorSpeechQuestion } from '../speech-consent/VendorSpeechQuestion';
import { ActivityHost } from './ActivityHost';
import type { LearnerAbilities } from './capabilities';
import type { StreamController, StreamSnapshot } from './controller';
import { kindBlurb, kindLabel } from './trace';
import type { TraceLine } from './trace';

const SITTINGS = [5, 10, 20] as const;

/** How many of today's finished activities stay visible as lines; older ones fold into one. */
const RECENT_LINES = 3;

export interface StreamViewProps {
  snapshot: StreamSnapshot;
  controller: StreamController;
  abilities: LearnerAbilities;
  lang: LangCode;
}

export function StreamView({ snapshot, controller, abilities, lang }: StreamViewProps) {
  const { status, trace, current, upcoming, notice } = snapshot;
  const top = useRef<HTMLDivElement>(null);
  const lastActive = useRef<string | null>(null);
  // A long day's thread folds further, so what is in front of the learner stays near the top.
  const [showEarlier, setShowEarlier] = useState(false);
  const earlier = trace.length > RECENT_LINES + 1 ? trace.slice(0, trace.length - RECENT_LINES) : [];
  const recent = earlier.length > 0 ? trace.slice(-RECENT_LINES) : trace;

  // A new activity opens at its top, not wherever the last one was scrolled to.
  useEffect(() => {
    const id = current?.plan.id ?? null;
    if (id && lastActive.current && id !== lastActive.current) top.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
    if (id) lastActive.current = id;
  }, [current?.plan.id]);

  // Pressing a button often removes it (Continue, Keep going). Focus must not fall back to the
  // top of the page: it goes to the card that is now in front of the learner.
  const region = useRef<HTMLDivElement>(null);
  const keepFocus = () => {
    window.setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      region.current?.querySelector<HTMLElement>('[data-stream-focus]')?.focus({ preventScroll: true });
    }, 60);
  };
  useEffect(keepFocus, [status, current?.plan.id]);

  const note = notice ? (
    <p role="status" className="mb-4 flex items-start gap-2 text-sm text-muted">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{notice}</span>
    </p>
  ) : null;

  return (
    <div ref={region} onClickCapture={keepFocus}>
      <Stream label="Today">
        {earlier.length > 0 ? <EarlierLine lines={earlier} open={showEarlier} onToggle={() => setShowEarlier((value) => !value)} /> : null}
        {(showEarlier ? trace : recent).map((line) =>
          line.completed ? <StreamCard key={line.id} state="done" kind={line.label} summary={line.summary} minutes={line.minutes} /> : <SetAsideLine key={line.id} line={line} />,
        )}

        {status === 'active' && current ? (
          <StreamCard key={current.plan.id} kind={kindLabel(current.plan.kind, lang)} strand={current.plan.strand} reason={current.plan.reason} minutes={current.plan.estMinutes}>
            <div ref={top} className="scroll-mt-24" />
            {note}
            {/* The first time the tutor's voice is wanted and only the browser's online voice could speak: ask once. */}
            <VendorSpeechQuestion lang={lang} kind="speak" className="mb-4" />
            <div data-stream-focus tabIndex={-1} role="group" aria-label={`${kindLabel(current.plan.kind, lang)}: ${current.plan.reason}`} className="outline-none">
              <ActivityHost key={current.plan.id} activity={current} controller={controller} />
            </div>
          </StreamCard>
        ) : null}

        {status === 'idle' || status === 'starting' || status === 'preparing' ? (
          <StreamCard state="upcoming" {...(upcoming ? { kind: kindLabel(upcoming.plan.kind, lang), reason: upcoming.plan.reason, minutes: upcoming.plan.estMinutes } : {})}>
            {note}
            <p className="mb-3 text-sm text-muted" role="status">
              {upcoming
                ? upcoming.plan.needsModel
                  ? 'Your model is writing this for you. It is checked against the words you know before you see it.'
                  : 'Getting this ready.'
                : 'Looking at where you left off.'}
            </p>
            <Skeleton lines={3} />
            {upcoming?.plan.needsModel ? (
              <div className="mt-4 flex justify-end">
                <Button size="sm" variant="tonal" onClick={controller.meanwhile}>
                  Practise something else meanwhile
                </Button>
              </div>
            ) : null}
          </StreamCard>
        ) : null}

        {status === 'between' ? <Between snapshot={snapshot} controller={controller} lang={lang} note={note} /> : null}

        {status === 'stopped' ? <Stopped trace={trace} controller={controller} /> : null}

        {status === 'blocked' ? (
          <StreamCard
            kind="Paused"
            title={snapshot.blocked?.message ?? 'Nothing could be prepared just now.'}
            actions={
              <>
                {!abilities.hasModel ? (
                  <Link to="/connect" className={buttonClasses({ variant: 'ghost' })}>
                    Connect a model
                  </Link>
                ) : null}
                <Button leading={<RotateCcw className="size-4" aria-hidden="true" />} onClick={controller.retry}>
                  Try again
                </Button>
              </>
            }
          >
            <p className="text-base text-muted">{snapshot.blocked?.hint ?? 'Your progress is safe. Trying again usually sorts it out.'}</p>
          </StreamCard>
        ) : null}

        {(status === 'between' || status === 'stopped') && abilities.ready && !abilities.hasModel ? <ModelNote /> : null}
      </Stream>
    </div>
  );
}

/** Everything before the last few lines, as one line that opens. */
function EarlierLine({ lines, open, onToggle }: { lines: TraceLine[]; open: boolean; onToggle: () => void }) {
  const minutes = lines.reduce((sum, line) => sum + line.minutes, 0);
  return (
    <li className="stream-item" data-state="done">
      <span className="stream-node" aria-hidden="true" />
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 w-full items-center gap-2.5 rounded-lg py-1.5 text-start text-sm text-muted hover:text-ink">
        <ChevronDown className={cn('size-4 shrink-0 transition-transform duration-150', open && 'rotate-180')} aria-hidden="true" />
        <span className="shrink-0 font-semibold text-ink">Earlier today</span>
        <span className="min-w-0 flex-1 truncate">{open ? 'Showing everything' : `${lines.length} ${lines.length === 1 ? 'activity' : 'activities'}`}</span>
        <span className="shrink-0 tabular-nums">{minutes} min</span>
      </button>
    </li>
  );
}

/** A folded line for an activity that was set aside partway (the design system's line is for finished ones). */
function SetAsideLine({ line }: { line: TraceLine }) {
  return (
    <li className="stream-item" data-state="done">
      <span className="stream-node" aria-hidden="true" />
      <div className="flex min-h-11 items-baseline gap-2.5 py-3 text-sm text-muted">
        <CornerDownRight className="size-4 shrink-0 translate-y-0.5 text-subtle" aria-hidden="true" />
        <span className="shrink-0 font-semibold text-ink">{line.label}</span>
        <span className="min-w-0 flex-1">{line.summary}</span>
        <span className="shrink-0 tabular-nums">{line.minutes} min</span>
      </div>
    </li>
  );
}

function Between({ snapshot, controller, lang, note }: { snapshot: StreamSnapshot; controller: StreamController; lang: LangCode; note: ReactNode }) {
  const { upcoming, timeUp, sittingMinutes, minutesLeft, trace } = snapshot;
  const plan = upcoming?.plan;
  const keepGoing = (
    <Button variant={timeUp ? 'ghost' : 'primary'} trailing={timeUp ? undefined : <ArrowRight className="size-5" aria-hidden="true" />} onClick={controller.keepGoing}>
      {trace.length === 0 ? 'Start' : 'Keep going'}
    </Button>
  );
  const stop = (
    <Button variant={timeUp ? 'primary' : 'ghost'} onClick={controller.stop}>
      Stop here
    </Button>
  );
  return (
    <StreamCard
      {...(plan ? { kind: `Next · ${kindLabel(plan.kind, lang)}`, strand: plan.strand, reason: plan.reason, minutes: plan.estMinutes } : { kind: 'Next' })}
      actions={
        timeUp ? (
          <>
            {keepGoing}
            {stop}
          </>
        ) : (
          <>
            {stop}
            {keepGoing}
          </>
        )
      }
    >
      <span data-stream-focus tabIndex={-1} className="sr-only">
        {plan ? `Next: ${kindLabel(plan.kind, lang)}. ${plan.reason}` : 'Next'}
      </span>
      {note}
      {timeUp ? <p className="mb-3 text-base font-medium text-ink">That is the {sittingMinutes} minutes you set aside. A good place to stop.</p> : null}
      {plan ? <p className="text-base text-muted">{kindBlurb(plan.kind, lang)}</p> : <Skeleton lines={2} />}
      {plan && !upcoming?.ready ? (
        <p className="mt-2 text-sm text-subtle" role="status">
          {plan.needsModel ? 'Your model is still writing it — it will be ready in a moment.' : 'Getting it ready.'}
        </p>
      ) : null}
      {timeUp ? null : (
        <div className="mt-5" role="group" aria-label="Time for this sitting">
          <p className="mb-2 text-sm text-muted">
            {sittingMinutes === null ? 'Short on time? Say how long you have.' : `About ${minutesLeft ?? sittingMinutes} min left of the ${sittingMinutes} you set.`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {SITTINGS.map((minutes) => (
              <Chip key={minutes} selected={sittingMinutes === minutes} onClick={() => controller.setSitting(sittingMinutes === minutes ? null : minutes)}>
                {minutes} min
              </Chip>
            ))}
          </div>
        </div>
      )}
    </StreamCard>
  );
}

function Stopped({ trace, controller }: { trace: TraceLine[]; controller: StreamController }) {
  const minutes = trace.reduce((sum, line) => sum + line.minutes, 0);
  const count = trace.length;
  return (
    <StreamCard
      kind="Until next time"
      title="A good place to stop."
      actions={
        <Button variant="secondary" onClick={controller.keepGoing}>
          Pick up the thread
        </Button>
      }
    >
      <p className="text-base text-muted">
        {count > 0 ? `Today: ${count} ${count === 1 ? 'activity' : 'activities'}, about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}. ` : ''}
        What you practised comes back when it is due, whenever you return.
      </p>
      <Link to="/progress" className="tap-area mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary-ink hover:underline">
        See your progress <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </StreamCard>
  );
}

const NOTE_KEY = 'continuo.stream.modelnote.v1';
const NOTE_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

function noteHidden(): boolean {
  try {
    const at = Number(globalThis.localStorage?.getItem(NOTE_KEY));
    return Number.isFinite(at) && at > 0 && Date.now() - at < NOTE_SNOOZE_MS;
  } catch {
    return false;
  }
}

/**
 * Said once, plainly, at a pause — and it stays away for a fortnight after "Not now". Phones
 * only: on wide screens the same thing is said, once, in the column beside the stream.
 */
function ModelNote() {
  const [hidden, setHidden] = useState(noteHidden);
  if (hidden) return null;
  return (
    <li className="stream-item desk:hidden" data-state="upcoming">
      <span className="stream-node" aria-hidden="true" />
      <div className="rounded-xl border border-dashed border-line-strong p-5">
        <p className="eyebrow text-ink">With a model of your own</p>
        <p className="mt-3 text-base text-muted">
          Stories written for the words you know, conversations with a goal, and feedback on what you say all need a model you connect. Reviews, sounds, script and reading practice carry on without
          one.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link to="/connect" className={buttonClasses({ size: 'sm', variant: 'tonal' })}>
            Connect a model
          </Link>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              try {
                globalThis.localStorage?.setItem(NOTE_KEY, String(Date.now()));
              } catch {
                // hidden for this visit only
              }
              setHidden(true);
            }}
          >
            Not now
          </Button>
        </div>
      </div>
    </li>
  );
}
