import { Square, Volume2 } from 'lucide-react';
import type { Ref } from 'react';
import { cn } from '../cn';
import { Spinner } from '../primitives/Spinner';

export type AudioState = 'idle' | 'loading' | 'playing';

export interface AudioButtonProps {
  state?: AudioState;
  onPlay: () => void;
  /** Called when pressed while playing or loading. */
  onStop?: () => void;
  /** Accessible name when idle, e.g. "Play the sentence". */
  label?: string;
  /** Visible text beside the icon (turns the round button into a pill). */
  text?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'tonal' | 'ghost' | 'primary';
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

const SIZES = { sm: 'size-9 tap-area', md: 'size-11', lg: 'size-14' } as const;
const ICON = { sm: 'size-4', md: 'size-5', lg: 'size-6' } as const;
const VARIANTS = {
  tonal: 'bg-primary-soft text-primary-ink hover:bg-[color-mix(in_oklab,var(--primary-soft),var(--primary)_14%)]',
  ghost: 'text-primary-ink hover:bg-primary-soft',
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
} as const;

/**
 * Play / stop for tutor audio. Presentational: wire `state`, `onPlay` and `onStop` to the
 * speech service (see `useSpeak` in src/app/hooks.ts).
 */
export function AudioButton({
  state = 'idle',
  onPlay,
  onStop,
  label = 'Play audio',
  text,
  size = 'md',
  variant = 'tonal',
  disabled = false,
  className,
  ref,
}: AudioButtonProps) {
  const active = state !== 'idle';
  const name = state === 'playing' ? 'Stop audio' : state === 'loading' ? 'Loading audio — press to cancel' : label;
  return (
    <button
      ref={ref}
      type="button"
      aria-label={text && !active ? undefined : name}
      aria-disabled={disabled || undefined}
      aria-busy={state === 'loading' || undefined}
      data-state={state}
      onClick={() => {
        if (disabled) return;
        if (active) onStop?.();
        else onPlay();
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold transition-[background-color,color,transform] duration-150 ease-soft',
        'active:scale-95 aria-disabled:opacity-55 aria-disabled:active:scale-100 forced-colors:border',
        text ? cn('min-h-11 px-4 text-sm', size === 'sm' && 'min-h-9 px-3 tap-area') : SIZES[size],
        VARIANTS[variant],
        className,
      )}
    >
      <span aria-hidden="true" className={cn('inline-flex items-center justify-center', ICON[size])}>
        {state === 'loading' ? (
          <Spinner size="sm" label="" />
        ) : state === 'playing' ? (
          <span className="relative inline-flex size-full items-center justify-center">
            <span className="ui-audio-bars absolute inset-0 flex items-center justify-center gap-[3px] motion-off:hidden">
              <span />
              <span />
              <span />
            </span>
            <Square className="hidden size-[70%] fill-current motion-off:block" />
          </span>
        ) : (
          <Volume2 className="size-full" />
        )}
      </span>
      {text ? <span>{active ? (state === 'playing' ? 'Stop' : 'Loading…') : text}</span> : null}
    </button>
  );
}
