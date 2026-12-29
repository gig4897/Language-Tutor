import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Register } from '@/contracts';
import { cn } from '../cn';

export type TagTone = 'neutral' | 'primary' | 'new' | 'known' | 'correction' | 'outline';

const TAG_TONES: Record<TagTone, string> = {
  neutral: 'bg-sunken text-muted',
  primary: 'bg-primary-soft text-primary-ink',
  new: 'bg-saffron-soft text-saffron-ink',
  known: 'bg-moss-soft text-moss-ink',
  correction: 'bg-terra-soft text-terra-ink',
  outline: 'border border-line-strong text-muted',
};

export interface TagProps {
  tone?: TagTone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Extra context for assistive tech, e.g. "Register". Read before the label. */
  srPrefix?: string;
}

/** A small, static label. Not interactive. */
export function Tag({ tone = 'neutral', icon, children, className, srPrefix }: TagProps) {
  return (
    <span className={cn('inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap hc:border hc:border-line-strong forced-colors:border', TAG_TONES[tone], className)}>
      {icon ? <span aria-hidden="true" className="-ms-0.5 inline-flex">{icon}</span> : null}
      {srPrefix ? <span className="sr-only">{srPrefix}: </span> : null}
      {children}
    </span>
  );
}

/** Every register label, most formal first — for legends and galleries. */
export const REGISTER_ORDER = ['formal', 'neutral', 'informal', 'colloquial', 'slang', 'internet', 'vulgar'] as const satisfies ReadonlyArray<Register>;

const REGISTER_LABEL: Record<Register, string> = {
  formal: 'formal',
  neutral: 'neutral',
  informal: 'informal',
  colloquial: 'colloquial',
  slang: 'slang',
  internet: 'internet',
  vulgar: 'vulgar',
};
const REGISTER_TONE: Record<Register, TagTone> = {
  formal: 'outline',
  neutral: 'neutral',
  informal: 'primary',
  colloquial: 'primary',
  slang: 'new',
  internet: 'new',
  vulgar: 'correction',
};

/** How formal a word or phrase is. Shown next to anything that is not plain neutral speech. */
export function RegisterTag({ register, className }: { register: Register; className?: string }) {
  return (
    <Tag tone={REGISTER_TONE[register]} srPrefix="Register" className={className}>
      {REGISTER_LABEL[register]}
    </Tag>
  );
}

const VARIETY_LABEL: Record<string, string> = {
  msa: 'Standard Arabic',
  egy: 'Egyptian',
  'es-ES': 'Spain',
  'es-MX': 'Mexico',
  'pt-PT': 'Portugal',
  'pt-BR': 'Brazil',
  'fr-CA': 'Québec',
  'bn-IN': 'West Bengal',
  'bn-BD': 'Bangladesh',
};

/** Human label for a variety code from the content packs ("egy" → "Egyptian"). */
export function varietyLabel(variety: string): string {
  return VARIETY_LABEL[variety] ?? variety.charAt(0).toLocaleUpperCase() + variety.slice(1);
}

/** Which variety of the language an item belongs to — required on every Arabic item. */
export function VarietyTag({ variety, className }: { variety: string; className?: string }) {
  return (
    <Tag tone="outline" srPrefix="Variety" className={className}>
      {varietyLabel(variety)}
    </Tag>
  );
}

export type FitnessVerdict = 'good' | 'marginal' | 'poor';

const FITNESS: Record<FitnessVerdict, { tone: TagTone; label: string }> = {
  good: { tone: 'known', label: 'Good for' },
  marginal: { tone: 'new', label: 'Expect mistakes in' },
  poor: { tone: 'correction', label: 'Not recommended for' },
};

/**
 * How well the connected model did on a language's qualification check
 * (`ModelConnection.fitness[lang].verdict`): "Good for Spanish", "Expect mistakes in Bengali".
 */
export function FitnessTag({ verdict, language, className }: { verdict: FitnessVerdict; language: string; className?: string }) {
  const { tone, label } = FITNESS[verdict];
  return (
    <Tag tone={tone} className={className}>
      {label} {language}
    </Tag>
  );
}

export interface ChipProps {
  children: ReactNode;
  /** Toggle chips: pass `selected` and `onClick`. */
  selected?: boolean;
  onClick?: () => void;
  /** Removable chips: shows a ✕ that calls this. */
  onRemove?: () => void;
  removeLabel?: string;
  icon?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** An interactive pill: a filter you can toggle, or an entry you can remove. */
export function Chip({ children, selected, onClick, onRemove, removeLabel, icon, disabled = false, className }: ChipProps) {
  const toggle = selected !== undefined;
  const shell = cn(
    'inline-flex min-h-9 items-center gap-1.5 rounded-full border text-sm font-medium transition-[background-color,border-color,color] duration-150 ease-soft',
    // Unavailable: quiet and still readable, as on Button.
    disabled ? 'border-transparent bg-sunken text-subtle' : selected ? 'border-primary bg-primary-soft text-primary-ink' : 'border-line-strong bg-transparent text-ink',
    className,
  );
  const body = (
    <>
      {toggle && selected ? <Check className="-ms-0.5 size-4" aria-hidden="true" strokeWidth={2.5} /> : icon ? <span aria-hidden="true" className="-ms-0.5 inline-flex">{icon}</span> : null}
      <span>{children}</span>
    </>
  );
  if (onRemove) {
    return (
      <span className={cn(shell, 'ps-3.5 pe-1')}>
        {body}
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? 'Remove'}
          aria-disabled={disabled || undefined}
          className="tap-area inline-flex size-7 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </span>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        aria-pressed={toggle ? selected : undefined}
        aria-disabled={disabled || undefined}
        onClick={() => {
          if (!disabled) onClick();
        }}
        className={cn(shell, 'tap-area px-3.5', !selected && !disabled && 'hover:bg-sunken')}
      >
        {body}
      </button>
    );
  }
  return <span className={cn(shell, 'px-3.5')}>{body}</span>;
}
