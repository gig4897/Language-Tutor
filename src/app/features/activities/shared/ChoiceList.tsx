import { Check, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/ui';

export interface ChoiceListProps {
  /** id of the element that asks the question. */
  labelledBy?: string;
  label?: string;
  options: ReactNode[];
  /** The option the learner picked, once they have. */
  chosen: number | null;
  /** The right option. Shown only after a choice has been made. */
  answer?: number;
  onChoose: (index: number) => void;
  /** Lay the options out side by side (two large tiles) instead of stacked. */
  layout?: 'stack' | 'tiles';
  className?: string;
}

/**
 * A handful of options where the first tap is the answer. Used for meanings (comprehension
 * questions), for telling two sounds apart and for script recognition — never for recalling a
 * word (rule 4: recall prompts are typed or spoken, with no word bank).
 */
export function ChoiceList({ labelledBy, label, options, chosen, answer, onChoose, layout = 'stack', className }: ChoiceListProps) {
  const answered = chosen !== null;
  return (
    <div role="group" aria-labelledby={labelledBy} aria-label={label} className={cn(layout === 'tiles' ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-2', className)}>
      {options.map((option, index) => {
        const isChosen = chosen === index;
        const isAnswer = answered && answer === index;
        const isWrong = isChosen && answer !== undefined && answer !== index;
        return (
          <button
            key={index}
            type="button"
            aria-pressed={isChosen}
            aria-disabled={answered || undefined}
            data-result={isAnswer ? 'right' : isWrong ? 'wrong' : undefined}
            onClick={() => {
              if (!answered) onChoose(index);
            }}
            className={cn(
              'flex items-center rounded-lg border py-2.5 transition-[background-color,border-color] duration-150 ease-soft',
              layout === 'tiles' ? 'min-h-24 flex-col justify-center gap-2 px-2 text-center' : 'min-h-12 gap-3 px-4 text-start',
              isAnswer
                ? 'border-moss bg-moss-soft text-ink'
                : isWrong
                  ? 'border-terra bg-terra-soft text-ink'
                  : answered
                    ? 'border-line bg-surface text-muted'
                    : 'border-line-strong bg-surface text-ink hover:bg-sunken',
            )}
          >
            <span className="min-w-0 flex-1">{option}</span>
            {isAnswer ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-moss-ink">
                <Check className="size-4" aria-hidden="true" strokeWidth={2.5} />
                {isChosen ? 'Yes' : 'This one'}
              </span>
            ) : isWrong ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-terra-ink">
                <X className="size-4" aria-hidden="true" strokeWidth={2.5} />
                Not this one
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
