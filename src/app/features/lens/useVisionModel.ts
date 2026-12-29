import { useCallback, useEffect, useRef, useState } from 'react';
import { useServices } from '../../services';
import { probeConnection } from '../connect/probe-run';

/**
 * checking: not known yet · none: no model connected · blind: a model that was asked and cannot
 * take images · unsure: the check for images got no answer, so it is not known · ready.
 */
export type VisionStatus = 'checking' | 'none' | 'blind' | 'unsure' | 'ready';

export interface VisionModel {
  status: VisionStatus;
  /** e.g. "gemma3:4b on localhost". */
  label: string | null;
  /** The connection is being tested again (after `retest`). */
  testing: boolean;
  /** Test the connection again, to settle an `unsure`. The hub stores the answer; the status follows. */
  retest(): void;
  /** Stop a test under way. */
  stopTest(): void;
}

/** Whether the connected model can look at a picture — known before the learner takes one. */
export function useVisionModel(): VisionModel {
  const { models } = useServices();
  const [model, setModel] = useState<{ status: VisionStatus; label: string | null; connectionId: string | null }>({ status: 'checking', label: null, connectionId: null });
  const [testing, setTesting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const read = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let live = true;
    read.current = async () => {
      try {
        const active = await models.active();
        if (!live) return;
        if (!active) {
          setModel({ status: 'none', label: null, connectionId: null });
          return;
        }
        const { vision, uncertain } = active.capabilities;
        // A check that got no answer is not a "no": say that it is not known, and offer to test again.
        const status: VisionStatus = vision ? 'ready' : uncertain?.includes('vision') ? 'unsure' : 'blind';
        setModel({ status, label: active.label, connectionId: active.connectionId });
      } catch {
        if (live) setModel({ status: 'none', label: null, connectionId: null });
      }
    };
    void read.current();
    const unsubscribe = models.subscribe(() => void read.current());
    return () => {
      live = false;
      unsubscribe();
      controller.current?.abort();
    };
  }, [models]);

  const connectionId = model.connectionId;
  const retest = useCallback(() => {
    if (!connectionId || controller.current) return;
    const mine = new AbortController();
    controller.current = mine;
    setTesting(true);
    void probeConnection(models, connectionId, { signal: mine.signal })
      .catch(() => undefined)
      .then(() => read.current())
      .finally(() => {
        if (controller.current === mine) controller.current = null;
        setTesting(false);
      });
  }, [models, connectionId]);

  const stopTest = useCallback(() => controller.current?.abort(), []);

  return { status: model.status, label: model.label, testing, retest, stopTest };
}
