/**
 * Tutor audio for activities: one utterance at a time, awaitable (so a text can be played
 * sentence by sentence), with the voice index perception drills need. Failures never throw:
 * they come back as 'failed' with a plain hint to show, and the activity carries on.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LangCode } from '@/contracts';
import { useA11yPref } from '@/ui';
import type { AudioState } from '@/ui';
import { useServices } from '../../../services';

export type PlayResult = 'ended' | 'stopped' | 'failed';

export interface Player {
  /** Play `text`. Resolves when it ends, is stopped (by `stop` or a newer `play`), or fails. */
  play(key: string, text: string, options?: { voice?: number; rate?: number }): Promise<PlayResult>;
  stop(): void;
  stateOf(key: string): AudioState;
  activeKey: string | null;
  /** Character index being spoken in the active utterance, for word highlighting. */
  charIndex: number | null;
  /** A calm, specific line when audio could not be played; cleared by the next play. */
  problem: string | null;
}

export function usePlayer(lang: LangCode): Player {
  const { speech } = useServices();
  const speechRate = useA11yPref('speechRate');
  const [active, setActive] = useState<{ key: string; state: AudioState } | null>(null);
  const [charIndex, setCharIndex] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  const alive = useRef(true);

  const stop = useCallback(() => {
    const controller = current.current;
    current.current = null;
    controller?.abort();
    speech.stop();
    if (alive.current) {
      setActive(null);
      setCharIndex(null);
    }
  }, [speech]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
    };
  }, [stop]);

  const play = useCallback(
    async (key: string, text: string, options: { voice?: number; rate?: number } = {}): Promise<PlayResult> => {
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
      setActive({ key, state: 'loading' });
      setCharIndex(null);
      setProblem(null);
      let result: PlayResult = 'ended';
      try {
        await speech.speak(text, {
          lang,
          rate: speechRate * (options.rate ?? 1),
          ...(options.voice === undefined ? {} : { voice: options.voice }),
          signal: controller.signal,
          onBoundary: (index) => {
            if (controller.signal.aborted || !alive.current) return;
            setActive({ key, state: 'playing' });
            setCharIndex(index);
          },
        });
        if (controller.signal.aborted) result = 'stopped';
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (controller.signal.aborted || code === 'aborted') result = 'stopped';
        else {
          result = 'failed';
          const hint = (error as { hint?: unknown } | null)?.hint;
          if (alive.current) setProblem(typeof hint === 'string' && hint ? hint : 'The audio could not be played. The text is here to read instead.');
        }
      }
      if (current.current === controller) {
        current.current = null;
        if (alive.current) {
          setActive(null);
          setCharIndex(null);
        }
      }
      return result;
    },
    [speech, lang, speechRate],
  );

  return {
    play,
    stop,
    stateOf: (key) => (active && active.key === key ? active.state : 'idle'),
    activeKey: active?.key ?? null,
    charIndex,
    problem,
  };
}
