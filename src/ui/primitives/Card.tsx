import type { ElementType, HTMLAttributes, Ref } from 'react';
import { cn } from '../cn';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** surface: a sheet of paper on the page · sunken: a quiet well · outline: no fill · raised: floats. */
  variant?: 'surface' | 'sunken' | 'outline' | 'raised';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  /** Element to render: section, article, li, div … */
  as?: ElementType;
  ref?: Ref<HTMLElement>;
}

const VARIANTS = {
  surface: 'bg-surface border border-line shadow-sm',
  sunken: 'bg-sunken',
  outline: 'border border-line',
  raised: 'bg-raised border border-line shadow-md',
} as const;
const PADDING = { none: '', sm: 'p-4', md: 'p-5 desk:p-6', lg: 'p-6 desk:p-8' } as const;

export function Card({ variant = 'surface', padding = 'md', as, className, ref, ...rest }: CardProps) {
  const Component: ElementType = as ?? 'div';
  return <Component ref={ref} className={cn('rounded-xl', VARIANTS[variant], PADDING[padding], className)} {...rest} />;
}
