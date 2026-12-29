import { CircleCheck, Info, PencilLine, Sparkles, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '../cn';

export type ToastTone = 'info' | 'success' | 'new' | 'correction';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** One optional action. The toast stays longer when it has one. */
  action?: { label: string; onClick: () => void };
  /** ms before it leaves. 0 keeps it until dismissed. Default 5000 (8000 with an action). */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

export interface ToastApi {
  /** Show a toast; returns its id. */
  toast: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Brief, non-blocking confirmation. Falls back to a no-op outside a provider (tests, stories). */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NOOP;
}
const NOOP: ToastApi = { toast: () => 0, dismiss: () => {} };

const ICONS: Record<ToastTone, ReactNode> = {
  info: <Info className="size-5 text-primary-ink" />,
  success: <CircleCheck className="size-5 text-moss-ink" />,
  new: <Sparkles className="size-5 text-saffron-ink" />,
  correction: <PencilLine className="size-5 text-terra-ink" />,
};

const MAX_VISIBLE = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    setItems((current) => [...current.slice(-(MAX_VISIBLE - 1)), { ...options, id }]);
    return id;
  }, []);

  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--safe-bottom)+0.75rem)] z-50 flex flex-col items-center gap-2 px-4 desk:inset-x-auto desk:end-6 desk:bottom-6 desk:items-end"
      >
        <div role="status" aria-live="polite" className="flex w-full max-w-sm flex-col gap-2">
          {items.map((item) => (
            <ToastCard key={item.id} item={item} onDismiss={() => dismiss(item.id)} />
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const duration = item.duration ?? (item.action ? 8000 : 5000);

  useEffect(() => {
    if (paused || duration === 0) return;
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
  }, [paused, duration, onDismiss]);

  return (
    <div
      className={cn('ui-toast pointer-events-auto flex items-start gap-3 rounded-lg border border-line bg-raised p-3.5 ps-4 text-ink shadow-lg hc:border-line-strong')}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {ICONS[item.tone ?? 'info']}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{item.title}</p>
        {item.description ? <p className="mt-0.5 text-sm text-muted">{item.description}</p> : null}
        {item.action ? (
          <button
            type="button"
            className="tap-area mt-1.5 rounded-sm text-sm font-semibold text-primary-ink underline decoration-1 underline-offset-4"
            onClick={() => {
              item.action?.onClick();
              onDismiss();
            }}
          >
            {item.action.label}
          </button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="tap-area -m-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-sunken hover:text-ink"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
