/**
 * Small pieces every activity is laid out with. They compose the design system's tokens and
 * components; nothing here introduces a colour, a type size or a new control.
 */
import { CircleCheck, Info, PencilLine } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LangCode, Text } from '@/contracts';
import { Button, cn, hasRomanization, langAttrs, romanAttrs, useA11yPref } from '@/ui';
import { useActivitySession } from '../../stream/session';

/**
 * The action row of an activity. It sits flush with the bottom edge of the stream card the
 * activity is shown in (the same row StreamCard draws for its own `actions`), with the primary
 * action last, under the thumb.
 */
export function ActivityFooter({ children, quiet = false, className }: { children: ReactNode; quiet?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        '-mx-5 mt-6 -mb-5 flex flex-wrap items-center gap-3 border-t border-line px-5 desk:-mx-7 desk:-mb-7 desk:px-7',
        // quiet: the row holds only a way out, so it must not look like the thing to press
        quiet ? 'justify-start py-2' : 'justify-end py-4 [&>:last-child]:max-desk:flex-1 [&>:only-child]:w-full desk:[&>:only-child]:w-auto',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Two honest answers of equal weight ("Not yet" / "I had it"), side by side. */
export function TwoWay({ no, yes, onResult }: { no: string; yes: string; onResult: (ok: boolean) => void }) {
  return (
    // Side by side while there is room; one under the other at large text sizes (the basis is in rem).
    <div className="flex w-full flex-wrap gap-3 desk:w-auto">
      <Button variant="secondary" className="min-w-32 flex-1" onClick={() => onResult(false)}>
        {no}
      </Button>
      <Button variant="secondary" className="min-w-32 flex-1" onClick={() => onResult(true)}>
        {yes}
      </Button>
    </div>
  );
}

/** "Not now": sets the activity aside. What was done is recorded; nothing is lost. */
export function NotNow({ label = 'Not now' }: { label?: string }) {
  const session = useActivitySession();
  return (
    <Button variant="ghost" onClick={() => session.setAside()}>
      {label}
    </Button>
  );
}

/** Where the learner is inside one activity — quiet, and never a score. */
export function StepCount({ step, total, noun = 'Step' }: { step: number; total: number; noun?: string }) {
  if (total <= 1) return null;
  return (
    <p className="shrink-0 text-sm whitespace-nowrap text-subtle tabular-nums">
      <span className="sr-only">{noun} </span>
      {Math.min(step, total)} of {total}
    </p>
  );
}

export type VerdictTone = 'right' | 'close' | 'wrong' | 'info';

const VERDICT: Record<VerdictTone, { box: string; icon: ReactNode }> = {
  right: { box: 'bg-moss-soft text-moss-ink', icon: <CircleCheck className="size-5" /> },
  close: { box: 'bg-saffron-soft text-saffron-ink', icon: <PencilLine className="size-5" /> },
  wrong: { box: 'bg-terra-soft text-terra-ink', icon: <PencilLine className="size-5" /> },
  info: { box: 'bg-sunken text-ink', icon: <Info className="size-5 text-muted" /> },
};

/**
 * What happened to an answer. Tone is carried by the icon and the words as well as the colour;
 * a correction is terracotta and informative, never an alarm.
 */
export function Verdict({ tone, title, children, className }: { tone: VerdictTone; title: ReactNode; children?: ReactNode; className?: string }) {
  const style = VERDICT[tone];
  return (
    <div role="status" className={cn('flex items-start gap-3 rounded-lg p-4 hc:border hc:border-line-strong', style.box, className)}>
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {style.icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {children ? <div className="mt-1 text-ink">{children}</div> : null}
      </div>
    </div>
  );
}

/** A plain instruction line in the interface language. */
export function Instruction({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return (
    <p id={id} className={cn('text-base text-ink', className)}>
      {children}
    </p>
  );
}

/** A `Text` whose `text` is English already (the tutor falls back to English when the learner could not read it). */
export function isEnglish(text: Text): boolean {
  return text.text === text.en;
}

/** Whether romanisation is to be shown for this language under this policy and the learner's setting. */
export function useShowRomanization(lang: LangCode, mode: 'shown' | 'on-tap' | 'off' | undefined): boolean {
  const always = useA11yPref('alwaysRomanize');
  if (!hasRomanization(lang)) return false;
  return always || mode === 'shown';
}

export interface TargetLineProps {
  text: Pick<Text, 'text' | 'rom'>;
  lang: LangCode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Show the romanisation beneath (already decided by the caller's policy). */
  rom?: boolean;
  align?: 'start' | 'center';
  as?: 'p' | 'span' | 'div';
  className?: string;
}

/**
 * A short piece of target-language text that is not a tokenised sentence (a word, a symbol, an
 * option): right font, `lang` and `dir`, with its romanisation beneath when asked for.
 */
export function TargetLine({ text, lang, size = 'md', rom = false, align = 'start', as: Tag = 'p', className }: TargetLineProps) {
  return (
    <Tag className={cn('min-w-0', Tag === 'span' && 'inline-flex flex-col', align === 'center' && 'text-center', className)}>
      <span className={cn('tl block', `tl-${size}`, align === 'center' && 'text-center')} {...langAttrs(lang)}>
        {text.text}
      </span>
      {rom && text.rom ? (
        <span className={cn(// Never the heading font or weight, and on the same side as the line it spells out.
            'block font-sans font-normal text-muted',
            align === 'start' && langAttrs(lang).dir === 'rtl' && 'text-right', size === 'xl' || size === 'lg' ? 'text-base' : 'text-sm')} {...romanAttrs(lang)}>
          {text.rom}
        </span>
      ) : null}
    </Tag>
  );
}
