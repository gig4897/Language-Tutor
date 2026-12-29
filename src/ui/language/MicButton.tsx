import { Keyboard, Mic, Square } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cn } from '../cn';
import { Spinner } from '../primitives/Spinner';

export type MicState = 'idle' | 'listening' | 'processing';

export interface MicButtonProps {
  state: MicState;
  /** Live input level 0..1 (from `ListenOptions.onLevel`) while listening. */
  level?: number;
  onStart: () => void;
  onStop: () => void;
  /** The typing fallback — always offered, one tap away. Speech never gates progress. */
  onTypeInstead: () => void;
  /** The microphone cannot be used (turned off in accessibility settings, denied, or missing). */
  unavailable?: boolean;
  /** Why, in plain words: "The microphone is off in your settings." */
  unavailableReason?: string;
  /** Shown when idle. Default "Tap to speak". */
  prompt?: string;
  /**
   * Accessible name of the button while listening. Default "Stop" — say more only if it is
   * true ("Stop and send" where nothing is reviewed first).
   */
  stopLabel?: string;
  size?: 'md' | 'lg';
  className?: string;
}

const STATUS: Record<MicState, string> = {
  idle: 'Tap to speak',
  listening: 'Listening… tap when you have finished',
  processing: 'Working out what you said…',
};

/**
 * The speaking control: idle → listening (a ring follows the voice) → processing.
 * Underneath, always, a way to type instead.
 */
export function MicButton({
  state,
  level = 0,
  onStart,
  onStop,
  onTypeInstead,
  unavailable = false,
  unavailableReason,
  prompt,
  stopLabel = 'Stop',
  size = 'lg',
  className,
}: MicButtonProps) {
  const clamped = Math.max(0, Math.min(1, level));
  const status = unavailable ? (unavailableReason ?? 'The microphone is not available here.') : state === 'idle' ? (prompt ?? STATUS.idle) : STATUS[state];
  const dimension = size === 'lg' ? 'size-20' : 'size-16';
  return (
    <div className={cn('flex flex-col items-center gap-3 text-center', className)}>
      {unavailable ? null : (
        <span className={cn('relative inline-flex items-center justify-center', dimension)}>
          {state === 'listening' ? (
            <span aria-hidden="true" className="ui-mic-ring absolute inset-0 rounded-full bg-primary-soft" style={{ '--level': clamped } as CSSProperties} />
          ) : null}
          <button
            type="button"
            aria-label={state === 'listening' ? stopLabel : state === 'processing' ? 'Working' : 'Start speaking'}
            aria-pressed={state === 'listening'}
            aria-disabled={state === 'processing' || undefined}
            data-state={state}
            onClick={() => {
              if (state === 'idle') onStart();
              else if (state === 'listening') onStop();
            }}
            className={cn(
              'relative inline-flex size-full items-center justify-center rounded-full shadow-md transition-[background-color,transform] duration-150 ease-soft active:scale-95 forced-colors:border',
              state === 'processing' ? 'bg-sunken text-muted' : 'bg-primary text-on-primary hover:bg-primary-hover',
            )}
          >
            <span aria-hidden="true" className="inline-flex">
              {state === 'processing' ? <Spinner label="" /> : state === 'listening' ? <Square className="size-6 fill-current" /> : <Mic className="size-7" />}
            </span>
          </button>
        </span>
      )}
      <p role="status" aria-live="polite" className="min-h-6 text-sm text-muted">
        {status}
      </p>
      <button
        type="button"
        onClick={onTypeInstead}
        className={cn(
          'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors duration-150',
          unavailable ? 'bg-primary text-on-primary hover:bg-primary-hover' : 'text-primary-ink hover:bg-primary-soft',
        )}
      >
        <Keyboard className="size-4" aria-hidden="true" />
        Type instead
      </button>
    </div>
  );
}
