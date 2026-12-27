import { UserRound } from 'lucide-react';
import { cn } from '../cn';

export interface AvatarProps {
  name?: string | null;
  email?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZES = { sm: 'size-8 text-xs', md: 'size-10 text-sm', lg: 'size-14 text-lg' } as const;

export function initialsOf(name?: string | null, email?: string | null): string {
  const source = (name ?? '').trim() || (email ?? '').split('@')[0] || '';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = Array.from(parts[0] ?? '')[0] ?? '';
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1] ?? '')[0] ?? '') : '';
  return (first + last).toLocaleUpperCase();
}

/** Initials when signed in; a quiet person outline when not. Decorative — name the control around it. */
export function Avatar({ name, email, size = 'md', className }: AvatarProps) {
  const initials = initialsOf(name, email);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold',
        initials ? 'bg-primary-soft text-primary-ink' : 'bg-sunken text-muted',
        SIZES[size],
        className,
      )}
    >
      {initials || <UserRound className="size-[55%]" strokeWidth={1.75} />}
    </span>
  );
}
