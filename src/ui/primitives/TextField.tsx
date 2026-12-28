import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, Ref, TextareaHTMLAttributes } from 'react';
import { cn } from '../cn';

interface FieldCommon {
  label: string;
  /** Keep the label for screen readers only (e.g. a search box with a visible icon). */
  hideLabel?: boolean;
  /** Help shown under the field. */
  hint?: ReactNode;
  /** A plain-language problem and how to fix it. Replaces the hint. */
  error?: ReactNode;
  /** Icon inside the field, before the text. */
  leading?: ReactNode;
  /** A control inside the field, after the text (clear, reveal, send). */
  trailing?: ReactNode;
  /** Larger text for typing in the target language. */
  size?: 'md' | 'lg';
  wrapperClassName?: string;
}

export type TextFieldProps = FieldCommon &
  (
    | ({ multiline?: false; ref?: Ref<HTMLInputElement> } & Omit<InputHTMLAttributes<HTMLInputElement>, 'size'>)
    | ({ multiline: true; ref?: Ref<HTMLTextAreaElement> } & TextareaHTMLAttributes<HTMLTextAreaElement>)
  );

/**
 * A labelled text input. For target-language input pass `lang` and `dir="auto"` so the
 * keyboard, spell-checker and text direction follow what the learner types.
 */
export function TextField(props: TextFieldProps) {
  const { label, hideLabel, hint, error, leading, trailing, size = 'md', wrapperClassName, className, id: idProp, ...rest } = props;
  const autoId = useId();
  const id = idProp ?? autoId;
  const hintId = `${id}-hint`;
  const describedBy = error || hint ? hintId : undefined;
  const fieldClass = cn(
    'block w-full min-w-0 bg-transparent text-ink text-ellipsis placeholder:text-subtle focus:outline-none',
    size === 'lg' ? 'text-xl placeholder:text-base' : 'text-base',
    className,
  );
  return (
    <div className={wrapperClassName}>
      <label htmlFor={id} className={cn('mb-1.5 block text-sm font-medium text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <div
        className={cn(
          'flex items-center gap-2 rounded-md border bg-raised px-3.5 transition-[border-color,box-shadow] duration-150',
          'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus',
          error ? 'border-terra' : 'border-line-strong',
          rest.multiline ? 'py-2.5' : size === 'lg' ? 'min-h-14' : 'min-h-12',
        )}
      >
        {leading ? <span aria-hidden="true" className="inline-flex shrink-0 text-subtle">{leading}</span> : null}
        {rest.multiline ? (
          (() => {
            const { multiline: _m, ref, ...textareaProps } = rest;
            return <textarea ref={ref} id={id} rows={3} aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={cn(fieldClass, 'resize-y')} {...textareaProps} />;
          })()
        ) : (
          (() => {
            const { multiline: _m, ref, ...inputProps } = rest;
            return <input ref={ref} id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={cn(fieldClass, 'h-full py-2')} {...inputProps} />;
          })()
        )}
        {trailing ? <span className="inline-flex shrink-0 items-center">{trailing}</span> : null}
      </div>
      {error ? (
        <p id={hintId} className="mt-1.5 text-sm text-terra-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1.5 text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
