import { Check } from 'lucide-react';
import { LANG_CODES, LANGUAGES } from '@/contracts/languages';
import type { LangCode } from '@/contracts';
import { cn, langAttrs, Sheet } from '@/ui';

export interface LanguageSheetProps {
  open: boolean;
  onClose: () => void;
  value: LangCode | null;
  onChange: (lang: LangCode) => void;
}

/** Choose which language to learn. Progress in each language is kept separately. */
export function LanguageSheet({ open, onClose, value, onChange }: LanguageSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Which language?" description="Your progress in each language is kept separately — switch whenever you like.">
      <LanguageList value={value} onChange={onChange} />
    </Sheet>
  );
}

export function LanguageList({ value, onChange, columns = 1 }: { value: LangCode | null; onChange: (lang: LangCode) => void; columns?: 1 | 2 }) {
  return (
    <div role="radiogroup" aria-label="Language" className={cn('grid gap-2', columns === 2 && 'grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]')}>
      {LANG_CODES.map((code) => {
        const info = LANGUAGES[code];
        const selected = value === code;
        return (
          <button
            key={code}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(code)}
            className={cn(
              'relative flex min-h-16 items-center gap-3 rounded-lg border py-2.5 ps-4 pe-3 text-start transition-[background-color,border-color] duration-150 ease-soft',
              selected ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-line-strong hover:bg-sunken',
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="tl tl-sm block text-left !leading-snug font-medium" {...langAttrs(code)}>
                {info.endonym}
              </span>
              <span className="block text-sm text-muted">{columns === 2 ? info.name.replace(' Chinese', '') : info.name}</span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex size-6 shrink-0 items-center justify-center rounded-full border',
                selected ? 'border-primary bg-primary text-on-primary' : columns === 2 ? 'border-transparent text-transparent' : 'border-line-strong text-transparent',
              )}
            >
              <Check className="size-4" strokeWidth={3} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
