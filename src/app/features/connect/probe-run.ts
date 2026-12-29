/**
 * Running a connection test with progress and a way to stop it.
 *
 * The model hub's `test` and `probe` take an optional last argument — `{ onProgress, signal }` —
 * that the `ModelHub` contract does not declare yet. These two helpers are the one place the
 * screens reach for it, and `useProbeRun` holds what a screen needs while a test is under way:
 * which step it is on, and a `stop` that really cancels the request.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConnectionTest, ModelHub } from '@/contracts';
import type { ProbeRunOptions, ProbeStep } from '@/llm';

export type { ProbeStep };

type Draft = Parameters<ModelHub['test']>[0];
type HubWithRun = ModelHub & {
  test(draft: Draft, secret?: string, run?: ProbeRunOptions): Promise<ConnectionTest>;
  probe(id: string, run?: ProbeRunOptions): Promise<ConnectionTest>;
};

export const testConnection = (hub: ModelHub, draft: Draft, secret: string | undefined, run?: ProbeRunOptions): Promise<ConnectionTest> => (hub as HubWithRun).test(draft, secret, run);

export const probeConnection = (hub: ModelHub, id: string, run?: ProbeRunOptions): Promise<ConnectionTest> => (hub as HubWithRun).probe(id, run);

/** What the test is waiting for, in the learner's words. */
export const STEP_TEXT: Record<ProbeStep, string> = {
  models: 'Asking which models it offers…',
  reply: 'Waiting for a first short reply. A model on your own computer can take a minute to load the first time.',
  json: 'Checking that it can give well-formed answers…',
  vision: 'Checking whether it can read a picture…',
};

export const stepText = (step: ProbeStep | null): string => (step ? STEP_TEXT[step] : 'Starting the test…');

/** True for the result of a test the learner stopped (nothing to report). */
export const wasStopped = (result: ConnectionTest | null | undefined): boolean => result?.ok === false && result.error?.code === 'aborted';

export interface ProbeRun {
  /** A test is under way. */
  running: boolean;
  /** The step it is on, once it has said so. */
  step: ProbeStep | null;
  /** Run `work` with progress reporting and a signal; a second call while one runs replaces it. */
  start<T>(work: (run: ProbeRunOptions) => Promise<T>): Promise<T>;
  /** Cancel the test under way. */
  stop(): void;
}

export function useProbeRun(): ProbeRun {
  const [state, setState] = useState<{ running: boolean; step: ProbeStep | null }>({ running: false, step: null });
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controller.current?.abort(); // leaving the screen: do not keep a model busy for nobody
    };
  }, []);

  const start = useCallback(async <T,>(work: (run: ProbeRunOptions) => Promise<T>): Promise<T> => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    const current = () => alive.current && controller.current === mine;
    setState({ running: true, step: null });
    try {
      return await work({
        signal: mine.signal,
        onProgress: (step) => {
          if (current() && !mine.signal.aborted) setState({ running: true, step });
        },
      });
    } finally {
      if (current()) {
        controller.current = null;
        setState({ running: false, step: null });
      }
    }
  }, []);

  const stop = useCallback(() => controller.current?.abort(), []);

  return { running: state.running, step: state.step, start, stop };
}
