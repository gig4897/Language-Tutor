/**
 * The seam between the stream and the activities shown in it.
 *
 * The stream controller asks the engine for the next ActivityPlan, has the tutor realise it,
 * and mounts the renderer registered for that kind. The renderer runs the activity and calls
 * `onDone` exactly once with the events to append (always built with the engine's `record.*`
 * helpers) — the stream appends them, re-derives state and moves on. There is no "lesson
 * complete" wall: one activity flows into the next.
 */
import type { ComponentType } from 'react';
import type { ActivityContent, ActivityKind, ActivityPlan, ChatMessage, LearnerContext, LearnerState, NewEvent, TaskContent } from '@/contracts';

/** Material one activity leaves behind for a later one (feedback, retell, repeat-the-task). */
export interface ActivityCarry {
  /** A finished task: its content and transcript, for the feedback and retell activities. */
  task?: { content: TaskContent; history: ChatMessage[] };
  /** Sentences just read or heard, for a retell or shadow that follows. */
  sentences?: import('@/contracts').Sentence[];
}

export interface ActivityOutcome {
  /** Events to append, from the engine's `record.*` helpers. */
  events: NewEvent[];
  /** False if the learner left before the end. */
  completed: boolean;
  carry?: ActivityCarry;
}

export interface ActivityProps<C extends ActivityContent = ActivityContent> {
  plan: ActivityPlan;
  content: C;
  /** Learner state when the activity was planned. */
  state: LearnerState;
  context: LearnerContext;
  /** What the previous activity left behind, if this one builds on it. */
  carry?: ActivityCarry;
  /** Call exactly once. */
  onDone(outcome: ActivityOutcome): void;
}

export type ActivityRenderer<C extends ActivityContent = ActivityContent> = ComponentType<ActivityProps<C>>;

/** kind → lazily loaded renderer. Each team registers the kinds it owns. */
export type RendererRegistry = Partial<Record<ActivityKind, () => Promise<{ default: ActivityRenderer<never> }>>>;
