import { cn } from '../cn';

export interface ThreadMarkProps {
  /** rem */
  size?: number;
  /** Draw the mark on its teal tile (app icon style) or as a bare line in the current colour. */
  tile?: boolean;
  className?: string;
  title?: string;
}

/** The path shared by the in-app mark and the generated icons (64 × 64 box). */
export const THREAD_PATH = 'M11 43c7.5 0 8.5-17 16.5-17s6.5 12 13.5 12 8-18 14-20';

/** The mark: one continuous thread, rising, with a saffron point where it has got to. */
export function ThreadMark({ size = 2, tile = true, className, title }: ThreadMarkProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={`${size}rem`}
      height={`${size}rem`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn('shrink-0', className)}
      fill="none"
    >
      {tile ? <rect width="64" height="64" rx="16" fill="var(--brand-tile, #0e5f56)" /> : null}
      <path d={THREAD_PATH} stroke={tile ? '#fbf7f0' : 'currentColor'} strokeWidth="4.25" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="55" cy="18" r="4.5" fill={tile ? '#f0b55e' : 'var(--saffron)'} />
    </svg>
  );
}
