/**
 * A place to write a symbol by hand over a faint guide. There is no stroke recognition: the
 * learner compares their own writing with the guide and says whether it matches.
 *
 * Drawing needs a pointer; the self-assessment that follows does not, so a learner on a
 * keyboard or a screen reader can write on paper (or skip) and still move on.
 */
import { Eraser } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { LangCode } from '@/contracts';
import { Button, cn, langAttrs } from '@/ui';

export interface TraceCanvasProps {
  /** The symbol to write, drawn faintly behind the canvas. */
  guide: string;
  lang: LangCode;
  /** Called the first time ink goes down. */
  onInk?: () => void;
  className?: string;
}

export function TraceCanvas({ guide, lang, onInk, className }: TraceCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ id: number; x: number; y: number } | null>(null);
  const [inked, setInked] = useState(false);
  const [showGuide, setShowGuide] = useState(true);

  // Match the backing store to the element's size and the screen's pixel density.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const fit = () => {
      const rect = element.getBoundingClientRect();
      const ratio = Math.min(3, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(rect.width * ratio));
      const height = Math.max(1, Math.round(rect.height * ratio));
      if (element.width === width && element.height === height) return;
      element.width = width;
      element.height = height;
      setInked(false);
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, []);

  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * element.width, y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * element.height };
  };

  const stroke = (element: HTMLCanvasElement, from: { x: number; y: number }, to: { x: number; y: number }) => {
    const context = element.getContext('2d');
    if (!context) return;
    context.strokeStyle = getComputedStyle(element).color;
    context.lineWidth = Math.max(3, element.width / 44);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const at = point(event);
    drawing.current = { id: event.pointerId, ...at };
    stroke(event.currentTarget, at, { x: at.x + 0.01, y: at.y + 0.01 });
    if (!inked) {
      setInked(true);
      onInk?.();
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const last = drawing.current;
    if (!last || last.id !== event.pointerId) return;
    const at = point(event);
    stroke(event.currentTarget, last, at);
    drawing.current = { id: last.id, ...at };
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (drawing.current?.id === event.pointerId) drawing.current = null;
  };

  const clear = () => {
    const element = canvas.current;
    element?.getContext('2d')?.clearRect(0, 0, element.width, element.height);
    setInked(false);
  };

  return (
    <div className={cn('flex flex-col items-center gap-3', className)}>
      <div className="relative aspect-square w-full max-w-64 overflow-hidden rounded-xl border border-line-strong bg-raised">
        {/* centre lines, like a practice sheet */}
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
        <span aria-hidden="true" className="absolute inset-y-0 start-1/2 border-s border-dashed border-line" />
        {showGuide ? (
          <span
            aria-hidden="true"
            className="tl pointer-events-none absolute inset-0 flex items-center justify-center text-subtle opacity-30 select-none"
            style={{ fontSize: '9rem', lineHeight: 1 }}
            {...langAttrs(lang)}
          >
            {guide}
          </span>
        ) : null}
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Writing area. Trace the symbol with your finger, a pen or the mouse${inked ? '. You have written something' : ''}.`}
          className="absolute inset-0 size-full cursor-crosshair touch-none text-ink"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button size="sm" variant="ghost" leading={<Eraser className="size-4" aria-hidden="true" />} onClick={clear} disabled={!inked}>
          Clear
        </Button>
        <Button size="sm" variant="ghost" aria-pressed={!showGuide} onClick={() => setShowGuide((value) => !value)}>
          {showGuide ? 'Hide the guide' : 'Show the guide'}
        </Button>
      </div>
    </div>
  );
}
