import { useEffect, useState } from 'react';
import { useServices } from '../../services';

/** checking: not known yet · none: no model connected · blind: a model that cannot take images · ready. */
export type VisionStatus = 'checking' | 'none' | 'blind' | 'ready';

export interface VisionModel {
  status: VisionStatus;
  /** e.g. "gemma3:4b on localhost". */
  label: string | null;
}

/** Whether the connected model can look at a picture — known before the learner takes one. */
export function useVisionModel(): VisionModel {
  const { models } = useServices();
  const [model, setModel] = useState<VisionModel>({ status: 'checking', label: null });

  useEffect(() => {
    let live = true;
    const read = async () => {
      try {
        const active = await models.active();
        if (!live) return;
        if (!active) setModel({ status: 'none', label: null });
        else setModel({ status: active.capabilities.vision ? 'ready' : 'blind', label: active.label });
      } catch {
        if (live) setModel({ status: 'none', label: null });
      }
    };
    void read();
    const unsubscribe = models.subscribe(() => void read());
    return () => {
      live = false;
      unsubscribe();
    };
  }, [models]);

  return model;
}
