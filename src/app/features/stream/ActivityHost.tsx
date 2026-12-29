/**
 * Mounts the renderer for the activity in front of the learner.
 *
 * It gives the renderer its session (checkpoints, the one-line result, "Not now"), makes sure
 * `onDone` reaches the stream only once, counts active time for renderers that report none,
 * and keeps the stream moving when a kind has no renderer yet or a renderer breaks.
 */
import { Component, lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import type { ComponentType, LazyExoticComponent, ReactNode } from 'react';
import type { ActivityKind } from '@/contracts';
import { Button, Skeleton } from '@/ui';
import type { ActiveActivity, StreamController } from './controller';
import { registry } from './registry';
import { ActivitySessionContext } from './session';
import type { ActivitySession } from './session';
import { kindLabel } from './trace';
import type { ActivityOutcome, ActivityProps } from './types';

type Renderer = ComponentType<ActivityProps<never>>;

const lazies = new Map<ActivityKind, LazyExoticComponent<Renderer>>();

function rendererFor(kind: ActivityKind): LazyExoticComponent<Renderer> | null {
  const loader = registry[kind];
  if (!loader) return null;
  let component = lazies.get(kind);
  if (!component) {
    component = lazy(loader as () => Promise<{ default: Renderer }>);
    lazies.set(kind, component);
  }
  return component;
}

/** How often active time is reported for renderers that keep no draft of their own. */
const TICK_MS = 15_000;

export function ActivityHost({ activity, controller }: { activity: ActiveActivity; controller: StreamController }) {
  const { plan, content } = activity;
  const done = useRef(false);
  const Renderer = content ? rendererFor(plan.kind) : null;

  const session = useMemo<ActivitySession>(
    () => ({
      checkpoint: (events) => {
        if (!done.current) controller.checkpoint(events);
      },
      describe: (summary) => {
        if (!done.current) controller.describe(summary);
      },
      setAside: () => {
        if (done.current) return;
        done.current = true;
        void controller.leave('skip');
      },
    }),
    [controller],
  );

  const onDone = (outcome: ActivityOutcome) => {
    if (done.current) return;
    done.current = true;
    controller.finish(outcome);
  };

  // Visible time, in steps: enough to count the minutes of a renderer that reports nothing.
  useEffect(() => {
    let active = 0;
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden' || done.current) return;
      active += TICK_MS;
      controller.tick(active);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [controller]);

  const setAside = (
    <Button variant="secondary" onClick={session.setAside}>
      Carry on with something else
    </Button>
  );

  if (!Renderer) {
    return (
      <div>
        <p className="text-base text-ink">{kindLabel(plan.kind, plan.lang)} is on its way — this kind of activity is not in the app yet.</p>
        <p className="mt-1 text-sm text-muted">Nothing is lost. The stream carries on with what it can do today.</p>
        <div className="mt-5 flex justify-end">{setAside}</div>
      </div>
    );
  }

  return (
    <ActivitySessionContext.Provider value={session}>
      <Boundary
        fallback={
          <div role="alert">
            <p className="text-base text-ink">This activity ran into a problem and could not go on.</p>
            <p className="mt-1 text-sm text-muted">What you had done so far is kept.</p>
            <div className="mt-5 flex justify-end">{setAside}</div>
          </div>
        }
      >
        <Suspense fallback={<Skeleton lines={4} />}>
          <Renderer plan={plan} content={content as never} state={activity.state} context={activity.context} {...(activity.carry ? { carry: activity.carry } : {})} onDone={onDone} />
        </Suspense>
      </Boundary>
    </ActivitySessionContext.Provider>
  );
}

class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    if (import.meta.env?.DEV) console.error(error);
  }

  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
