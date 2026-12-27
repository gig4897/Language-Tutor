import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { scoreToCefr } from '@/contracts/difficulty';
import type { FluencyPoint } from '@/contracts';
import { useA11yPref } from '../a11y/store';
import { cn } from '../cn';

/* ───────────────────────────── helpers (exported for tests) ───────────────────────────── */

export function dayToMs(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

const DAY_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const DAY_YEAR_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const MONTH_FMT = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });

export function formatDay(day: string, withYear = false): string {
  return (withYear ? DAY_YEAR_FMT : DAY_FMT).format(new Date(dayToMs(day)));
}

/** Smooth path through the points that never overshoots them (monotone cubic interpolation). */
export function monotonePath(points: ReadonlyArray<readonly [number, number]>): string {
  const n = points.length;
  const first = points[0];
  if (!first) return '';
  const f = (v: number) => (Math.round(v * 100) / 100).toString();
  if (n === 1) return `M${f(first[0])},${f(first[1])}`;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const w = xs[i + 1]! - xs[i]!;
    dx.push(w);
    slope.push(w === 0 ? 0 : (ys[i + 1]! - ys[i]!) / w);
  }
  const tangent: number[] = new Array<number>(n).fill(0);
  tangent[0] = slope[0]!;
  tangent[n - 1] = slope[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    const s0 = slope[i - 1]!;
    const s1 = slope[i]!;
    if (s0 * s1 <= 0) {
      tangent[i] = 0;
    } else {
      const w1 = 2 * dx[i]! + dx[i - 1]!;
      const w2 = dx[i]! + 2 * dx[i - 1]!;
      tangent[i] = (w1 + w2) / (w1 / s0 + w2 / s1);
    }
  }
  let d = `M${f(xs[0]!)},${f(ys[0]!)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i]! / 3;
    d += `C${f(xs[i]! + h)},${f(ys[i]! + tangent[i]! * h)} ${f(xs[i + 1]! - h)},${f(ys[i + 1]! - tangent[i + 1]! * h)} ${f(xs[i + 1]!)},${f(ys[i + 1]!)}`;
  }
  return d;
}

/** Index of the highest point (the earliest one if there is a tie). */
export function peakIndex(history: ReadonlyArray<FluencyPoint>): number {
  let best = -1;
  let bestScore = -Infinity;
  history.forEach((point, i) => {
    if (point.score > bestScore) {
      bestScore = point.score;
      best = i;
    }
  });
  return best;
}

/** One-sentence-per-fact description of the chart, used as its text alternative. */
export function describeFluency(history: ReadonlyArray<FluencyPoint>): string {
  const first = history[0];
  const last = history[history.length - 1];
  if (!first || !last) return 'No fluency score yet. The line appears after your first few days of study.';
  const round = Math.round;
  const { cefr, progress } = scoreToCefr(last.score);
  const parts = [`Fluency score ${round(last.score)} on ${formatDay(last.day, true)}, likely between ${round(last.lo)} and ${round(last.hi)}.`];
  if (history.length > 1) {
    const change = round(last.score) - round(first.score);
    const direction = change > 0 ? `up ${change} from` : change < 0 ? `down ${Math.abs(change)} from` : 'unchanged from';
    parts.push(`That is ${direction} ${round(first.score)} on ${formatDay(first.day, true)}.`);
    const peak = history[peakIndex(history)];
    if (peak) {
      parts.push(peak === last ? 'This is the highest it has been.' : `Highest so far: ${round(peak.score)} on ${formatDay(peak.day, true)}.`);
    }
  }
  parts.push(
    cefr === 'pre-A1'
      ? `Working towards A1, ${round(progress * 100)}% of the way there.`
      : cefr === 'C2'
        ? 'Level C2.'
        : `Level ${cefr}, ${round(progress * 100)}% of the way to the next level.`,
  );
  return parts.join(' ');
}

const CEFR_AT: Record<number, string> = { 100: 'A1', 200: 'A2', 300: 'B1', 400: 'B2', 500: 'C1', 600: 'C2' };

interface Scales {
  width: number;
  height: number;
  pad: { top: number; right: number; bottom: number; left: number };
  x: (ms: number) => number;
  y: (score: number) => number;
  yMin: number;
  yMax: number;
}

function buildScales(history: ReadonlyArray<FluencyPoint>, width: number, height: number, textScale: number): Scales {
  const pad = { top: 22 * textScale, right: 44 * textScale, bottom: 28 * textScale, left: 4 };
  const t0 = dayToMs(history[0]!.day);
  const t1 = dayToMs(history[history.length - 1]!.day);
  const lo = Math.min(...history.map((p) => p.lo));
  const hi = Math.max(...history.map((p) => p.hi));
  let yMin = Math.max(0, Math.floor((lo - 6) / 25) * 25);
  let yMax = Math.min(600, Math.ceil((hi + 6) / 25) * 25);
  if (yMax - yMin < 75) {
    const mid = (yMax + yMin) / 2;
    yMin = Math.max(0, Math.floor((mid - 38) / 25) * 25);
    yMax = Math.min(600, yMin + 75);
  }
  // Keep the next level's line in view when it is close: it is what the thread is rising towards.
  const nextLevel = Math.ceil((hi + 1) / 100) * 100;
  if (nextLevel <= 600 && nextLevel - yMax <= 50) yMax = Math.max(yMax, nextLevel + (nextLevel < 600 ? 10 : 0));
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);
  const span = Math.max(1, t1 - t0);
  return {
    width,
    height,
    pad,
    yMin,
    yMax,
    x: (ms) => pad.left + ((ms - t0) / span) * plotW,
    y: (score) => pad.top + (1 - (score - yMin) / (yMax - yMin)) * plotH,
  };
}

/** Time-axis labels: always the first and last day, plus month starts that are not too close to either. */
function timeTicks(history: ReadonlyArray<FluencyPoint>): Array<{ ms: number; label: string; edge?: 'start' | 'end' }> {
  const t0 = dayToMs(history[0]!.day);
  const t1 = dayToMs(history[history.length - 1]!.day);
  const span = Math.max(1, t1 - t0);
  const ticks: Array<{ ms: number; label: string; edge?: 'start' | 'end' }> = [{ ms: t0, label: DAY_FMT.format(new Date(t0)), edge: 'start' }];
  const months: number[] = [];
  const start = new Date(t0);
  let cursor = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1);
  while (cursor < t1) {
    months.push(cursor);
    const c = new Date(cursor);
    cursor = Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1);
  }
  const every = Math.max(1, Math.ceil(months.length / 5));
  months.forEach((ms, i) => {
    const at = (ms - t0) / span;
    if (i % every === 0 && at > 0.16 && at < 0.84) ticks.push({ ms, label: MONTH_FMT.format(new Date(ms)) });
  });
  ticks.push({ ms: t1, label: DAY_FMT.format(new Date(t1)), edge: 'end' });
  return ticks;
}

/* ───────────────────────────── the chart ───────────────────────────── */

export interface FluencyChartProps {
  /** `FluencySummary.history` — one smoothed point per day, oldest first. */
  history: ReadonlyArray<FluencyPoint>;
  /** Plot height in px at normal text size. */
  height?: number;
  /** Offer the "Show as a table" disclosure under the chart. Default true. */
  table?: boolean;
  className?: string;
}

/**
 * The hero visual: the learner's fluency score as one rising thread, with a soft band for how
 * sure we are, a marker at the highest point, and a guide at each CEFR level (every 100).
 *
 * Accessible three ways: a text summary on the image, a keyboard/touch scrubber that reads out
 * each day, and the full data as a table.
 */
export function FluencyChart({ history, height = 220, table = true, className }: FluencyChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  const [active, setActive] = useState<number | null>(null);
  const textScale = useA11yPref('textScale');
  const tableId = useId();

  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = element.getBoundingClientRect().width;
      if (w > 0) setWidth(Math.round(w));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const summary = useMemo(() => describeFluency(history), [history]);
  const h = Math.round(height * (0.85 + 0.15 * textScale));

  const model = useMemo(() => {
    if (history.length < 2) return null;
    const scales = buildScales(history, width, h, textScale);
    const pts = history.map((p) => ({ x: scales.x(dayToMs(p.day)), y: scales.y(p.score), lo: scales.y(p.lo), hi: scales.y(p.hi) }));
    const line = monotonePath(pts.map((p) => [p.x, p.y] as const));
    const upper = monotonePath(pts.map((p) => [p.x, p.hi] as const));
    const lower = monotonePath([...pts].reverse().map((p) => [p.x, p.lo] as const));
    const band = `${upper}L${lower.slice(1)}Z`;
    const guides: Array<{ value: number; y: number; major: boolean }> = [];
    for (let v = Math.ceil(scales.yMin / 50) * 50; v <= scales.yMax; v += 50) {
      if (v === 0) continue;
      guides.push({ value: v, y: scales.y(v), major: v % 100 === 0 });
    }
    const hasMajor = guides.some((g) => g.major);
    const ticks = timeTicks(history).map((tick) => ({ ...tick, x: scales.x(tick.ms) }));
    const peak = peakIndex(history);
    return { scales, pts, line, band, guides, hasMajor, ticks, peak };
  }, [history, width, h, textScale]);

  if (history.length === 0 || !model) {
    const only = history[0];
    return (
      <div className={cn('rounded-lg bg-sunken px-5 py-8 text-center', className)}>
        <svg width="120" height="36" viewBox="0 0 120 36" fill="none" aria-hidden="true" className="mx-auto mb-3">
          <path d="M4 28c20 0 22-14 40-14s20 8 36 4" stroke="var(--line-strong)" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 7" />
          <circle cx="8" cy="28" r="5" fill="var(--chart-thread)" stroke="var(--sunken)" strokeWidth="2" />
        </svg>
        <p className="font-medium text-ink">{only ? `Your thread starts at ${Math.round(only.score)}.` : 'Your thread starts here.'}</p>
        <p className="mt-1 text-sm text-muted">The line appears after a few days of study. It moves only on what you show you can do — never on time spent.</p>
      </div>
    );
  }

  const { scales, pts, line, band, guides, hasMajor, ticks, peak } = model;
  const last = pts.length - 1;
  const lastPt = pts[last]!;
  const lastPoint = history[last]!;
  const peakPt = pts[peak]!;
  const peakPoint = history[peak]!;
  const peakIsLast = peak === last;
  const showPeakLabel = !peakIsLast && lastPt.x - peakPt.x > 64 * textScale;
  const plotRight = scales.width - scales.pad.right;
  const plotBottom = scales.height - scales.pad.bottom;
  const labelStyle: CSSProperties = { fontSize: '0.6875rem', fill: 'var(--ink-muted)' };
  const halo: CSSProperties = { paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 4, strokeLinejoin: 'round' };

  const activePoint = active !== null ? history[active] : undefined;
  const activePt = active !== null ? pts[active] : undefined;
  const pointText = (index: number) => {
    const p = history[index];
    return p ? `${formatDay(p.day, true)}: ${Math.round(p.score)}, likely ${Math.round(p.lo)} to ${Math.round(p.hi)}` : '';
  };

  const nearest = (clientX: number, target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const px = clientX - rect.left;
    let best = 0;
    let bestDistance = Infinity;
    pts.forEach((p, i) => {
      const distance = Math.abs(p.x - px);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    });
    return best;
  };
  const onPointer = (event: PointerEvent<HTMLDivElement>) => setActive(nearest(event.clientX, event.currentTarget));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = active ?? last;
    let next = current;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0, current - 1);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(last, current + 1);
    else if (event.key === 'PageDown') next = Math.max(0, current - 7);
    else if (event.key === 'PageUp') next = Math.min(last, current + 7);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else if (event.key === 'Escape') {
      setActive(null);
      return;
    } else return;
    event.preventDefault();
    setActive(next);
  };

  const tooltipLeft = activePt ? Math.max(4, Math.min(activePt.x - 60, scales.width - 124)) : 0;

  return (
    <div className={className}>
      <div ref={wrapRef} className="relative w-full select-none" style={{ height: h }}>
        <svg width={scales.width} height={scales.height} viewBox={`0 0 ${scales.width} ${scales.height}`} role="img" aria-label={summary} className="block overflow-visible">
          {/* CEFR guides: a hairline at every level boundary (each 100), a fainter one at the halves. */}
          {guides.map((g) => (
            <g key={g.value}>
              <line x1={scales.pad.left} x2={plotRight} y1={g.y} y2={g.y} style={{ stroke: 'var(--chart-grid)', strokeWidth: 1, opacity: g.major ? 1 : 0.55 }} />
              {g.major || !hasMajor ? (
                <text x={scales.pad.left + 2} y={g.y - 5} style={{ ...labelStyle, ...halo }}>
                  {CEFR_AT[g.value] ? <tspan style={{ fontWeight: 700, fill: 'var(--ink)' }}>{CEFR_AT[g.value]} </tspan> : null}
                  <tspan>{g.value}</tspan>
                </text>
              ) : null}
            </g>
          ))}
          {/* time axis */}
          <line x1={scales.pad.left} x2={plotRight} y1={plotBottom} y2={plotBottom} style={{ stroke: 'var(--line-strong)', strokeWidth: 1, opacity: 0.6 }} />
          {ticks.map((tick) => (
            <g key={tick.ms}>
              <line x1={tick.x} x2={tick.x} y1={plotBottom} y2={plotBottom + 4} style={{ stroke: 'var(--line-strong)', strokeWidth: 1, opacity: 0.6 }} />
              <text x={tick.x} y={plotBottom + 18 * textScale} textAnchor={tick.edge === 'start' ? 'start' : tick.edge === 'end' ? 'end' : 'middle'} style={labelStyle}>
                {tick.label}
              </text>
            </g>
          ))}
          {/* how sure we are */}
          <path d={band} className="fc-fade" style={{ fill: 'var(--chart-band)' }} />
          {/* the thread */}
          <path d={line} pathLength={1} className="fc-thread" style={{ fill: 'none', stroke: 'var(--chart-thread)', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          {/* highest point */}
          {!peakIsLast ? (
            <g className="fc-fade" data-peak={Math.round(peakPoint.score)}>
              <circle cx={peakPt.x} cy={peakPt.y} r={5} style={{ fill: 'var(--chart-peak)', stroke: 'var(--surface)', strokeWidth: 2 }} />
              {showPeakLabel ? (
                <text x={Math.max(scales.pad.left + 30, Math.min(peakPt.x, plotRight - 30))} y={peakPt.y - 12} textAnchor="middle" style={{ ...labelStyle, ...halo }}>
                  Peak {Math.round(peakPoint.score)}
                </text>
              ) : null}
            </g>
          ) : null}
          {/* where the thread has got to */}
          <g className="fc-fade">
            {peakIsLast ? <circle cx={lastPt.x} cy={lastPt.y} r={9.5} style={{ fill: 'none', stroke: 'var(--chart-peak)', strokeWidth: 2 }} /> : null}
            <circle cx={lastPt.x} cy={lastPt.y} r={5.5} style={{ fill: 'var(--chart-thread)', stroke: 'var(--surface)', strokeWidth: 2 }} />
            <text x={lastPt.x + (peakIsLast ? 15 : 11)} y={lastPt.y + 4} style={{ fontSize: '0.8125rem', fontWeight: 700, fill: 'var(--ink)', ...halo }}>
              {Math.round(lastPoint.score)}
            </text>
          </g>
          {/* scrubber */}
          {activePt ? (
            <g aria-hidden="true">
              <line x1={activePt.x} x2={activePt.x} y1={scales.pad.top - 6} y2={plotBottom} style={{ stroke: 'var(--line-strong)', strokeWidth: 1 }} />
              <circle cx={activePt.x} cy={activePt.y} r={5} style={{ fill: 'var(--surface)', stroke: 'var(--chart-thread)', strokeWidth: 2.5 }} />
            </g>
          ) : null}
        </svg>

        <div
          role="slider"
          tabIndex={0}
          aria-label="Explore the chart day by day"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={active ?? last}
          aria-valuetext={pointText(active ?? last)}
          className="absolute inset-0 cursor-crosshair rounded-md"
          style={{ touchAction: 'pan-y' }}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch') setActive(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
        />

        {activePoint && activePt ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 w-30 rounded-md border border-line bg-raised px-2.5 py-1.5 text-center shadow-md"
            style={{ left: tooltipLeft, top: activePt.y - 78 >= -10 ? activePt.y - 78 : activePt.y + 14 }}
          >
            <div className="text-base leading-tight font-bold text-ink">{Math.round(activePoint.score)}</div>
            <div className="text-xs text-muted">
              likely {Math.round(activePoint.lo)}–{Math.round(activePoint.hi)}
            </div>
            <div className="text-xs text-subtle">{formatDay(activePoint.day)}</div>
          </div>
        ) : null}
      </div>

      {table ? (
        <details className="group mt-1">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-full text-sm font-medium text-primary-ink hover:underline [&::-webkit-details-marker]:hidden">
            <svg viewBox="0 0 16 16" className="size-3.5 transition-transform duration-150 group-open:rotate-90" aria-hidden="true">
              <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="group-open:hidden">Show as a table</span>
            <span className="hidden group-open:inline">Hide the table</span>
          </summary>
          <div role="region" aria-labelledby={tableId} tabIndex={0} className="max-h-64 overflow-auto rounded-md">
            <table className="fc-table">
              <caption id={tableId}>Fluency score by day, with the range it is likely to lie in.</caption>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Score</th>
                  <th scope="col">Likely range</th>
                </tr>
              </thead>
              <tbody>
                {[...history].reverse().map((point) => (
                  <tr key={point.day}>
                    <th scope="row" className="!font-normal !text-ink">
                      {formatDay(point.day, true)}
                    </th>
                    <td>{Math.round(point.score)}</td>
                    <td>
                      {Math.round(point.lo)}–{Math.round(point.hi)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </div>
  );
}

export interface FluencySparkProps {
  history: ReadonlyArray<FluencyPoint>;
  width?: number;
  height?: number;
  className?: string;
}

/** The thread in miniature, for summaries. Decorative: put the number beside it in text. */
export function FluencySpark({ history, width = 120, height = 36, className }: FluencySparkProps) {
  if (history.length < 2) return null;
  const t0 = dayToMs(history[0]!.day);
  const t1 = dayToMs(history[history.length - 1]!.day);
  const lo = Math.min(...history.map((p) => p.score));
  const hi = Math.max(...history.map((p) => p.score));
  const pad = 5;
  const pts = history.map(
    (p) => [pad + ((dayToMs(p.day) - t0) / Math.max(1, t1 - t0)) * (width - pad * 2), pad + (1 - (p.score - lo) / Math.max(1, hi - lo)) * (height - pad * 2)] as const,
  );
  const end = pts[pts.length - 1]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className={cn('shrink-0 overflow-visible', className)}>
      <path d={monotonePath(pts)} style={{ fill: 'none', stroke: 'var(--chart-thread)', strokeWidth: 2, strokeLinecap: 'round' }} />
      <circle cx={end[0]} cy={end[1]} r={3.5} style={{ fill: 'var(--chart-thread)', stroke: 'var(--surface)', strokeWidth: 1.5 }} />
    </svg>
  );
}
