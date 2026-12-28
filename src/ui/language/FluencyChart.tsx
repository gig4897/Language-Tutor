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

/** The days to show: those inside `range` (inclusive, YYYY-MM-DD; either end may be left open). */
export function visiblePoints(history: ReadonlyArray<FluencyPoint>, range?: { from?: string; to?: string }): FluencyPoint[] {
  if (!range || (!range.from && !range.to)) return [...history];
  return history.filter((point) => (!range.from || point.day >= range.from) && (!range.to || point.day <= range.to));
}

/** Whether the history says, day by day, if there was any study (older data may not). */
export const hasStudyInfo = (history: ReadonlyArray<FluencyPoint>): boolean => history.some((point) => point.studyMs !== undefined);

export interface AwayStretch {
  /** Index of the first and last day without study, within the points passed in. */
  from: number;
  to: number;
  days: number;
}

/**
 * Runs of consecutive days without study, at least `minDays` long. A single day off is not
 * "time away" and is left unmarked: the chart is a record, not a reproach.
 */
export function awayStretches(points: ReadonlyArray<FluencyPoint>, minDays = 3): AwayStretch[] {
  if (!hasStudyInfo(points)) return [];
  const out: AwayStretch[] = [];
  let start = -1;
  const close = (end: number) => {
    if (start >= 0 && end - start + 1 >= minDays) out.push({ from: start, to: end, days: end - start + 1 });
    start = -1;
  };
  points.forEach((point, index) => {
    if ((point.studyMs ?? 0) <= 0) {
      if (start < 0) start = index;
    } else close(index - 1);
  });
  close(points.length - 1);
  return out;
}

export interface PeakInfo {
  /** The highest score so far — over the learner's whole history, not just the days shown. */
  score: number;
  /** The day it was reached, when that day is in `history`. */
  day: string | null;
  /** Index of that day within the points shown, or -1 when it lies outside them. */
  index: number;
}

/** Where the all-time peak is, relative to the days being shown. */
export function resolvePeak(history: ReadonlyArray<FluencyPoint>, shown: ReadonlyArray<FluencyPoint>, peak?: number): PeakInfo | null {
  const top = history[peakIndex(history)];
  if (!top) return peak === undefined ? null : { score: peak, day: null, index: -1 };
  // A stated peak above anything in the history was reached before the history begins.
  if (peak !== undefined && peak > top.score + 0.5) return { score: peak, day: null, index: -1 };
  return { score: top.score, day: top.day, index: shown.findIndex((point) => point.day === top.day) };
}

export interface DescribeOptions {
  /** The whole history, when `points` is only part of it — so "highest so far" stays true. */
  history?: ReadonlyArray<FluencyPoint>;
  /** `FluencySummary.peak`. */
  peak?: number;
  awayMinDays?: number;
}

/**
 * The chart in words, one fact per sentence — its text alternative. Falls are stated as
 * plainly as rises: the score declines during time away and nothing here hides that.
 */
export function describeFluency(points: ReadonlyArray<FluencyPoint>, options: DescribeOptions = {}): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return 'No fluency score yet. The line appears after your first few days of study.';
  const round = Math.round;
  const { cefr, progress } = scoreToCefr(last.score);
  const parts = [`Fluency score ${round(last.score)} on ${formatDay(last.day, true)}, likely between ${round(last.lo)} and ${round(last.hi)}.`];
  if (points.length > 1) {
    const change = round(last.score) - round(first.score);
    const direction = change > 0 ? `up ${change} from` : change < 0 ? `down ${Math.abs(change)} from` : 'unchanged from';
    parts.push(`That is ${direction} ${round(first.score)} on ${formatDay(first.day, true)}.`);
    const peak = resolvePeak(options.history ?? points, points, options.peak);
    if (peak) {
      if (peak.index === points.length - 1) parts.push('This is the highest it has been.');
      else parts.push(`Highest so far: ${round(peak.score)}${peak.day ? ` on ${formatDay(peak.day, true)}` : ''}.`);
    }
    const stretches = awayStretches(points, options.awayMinDays);
    if (stretches.length > 0) {
      const longest = stretches.reduce((a, b) => (b.days > a.days ? b : a));
      const total = stretches.reduce((sum, stretch) => sum + stretch.days, 0);
      const from = points[longest.from]!;
      const to = points[longest.to]!;
      parts.push(
        stretches.length === 1
          ? `There was no study for ${longest.days} days, from ${formatDay(from.day)} to ${formatDay(to.day)}.`
          : `There were ${stretches.length} stretches without study, ${total} days in all; the longest was ${longest.days} days, from ${formatDay(from.day)} to ${formatDay(to.day)}.`,
      );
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

/** "25 min", "1 h 10 min", "under a minute". */
export function studyLabel(ms: number): string {
  if (ms <= 0) return 'no study';
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest === 0 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60)} h ${rest} min`;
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

function buildScales(history: ReadonlyArray<FluencyPoint>, width: number, height: number, textScale: number, reference?: number): Scales {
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
  // Keep the nearest level line in view on either side when it is close: the score can move
  // towards the next level or back towards the last one, and both are worth seeing.
  const levelAbove = Math.ceil((hi + 1) / 100) * 100;
  if (levelAbove <= 600 && levelAbove - yMax <= 50) yMax = Math.max(yMax, levelAbove + (levelAbove < 600 ? 10 : 0));
  const levelBelow = Math.floor((lo - 1) / 100) * 100;
  if (levelBelow >= 100 && yMin - levelBelow <= 50) yMin = Math.min(yMin, levelBelow - 10);
  // The all-time high, when it is not far above what is shown.
  if (reference !== undefined && reference > yMax - 4 && reference - yMax <= 60) yMax = Math.min(600, Math.ceil((reference + 8) / 25) * 25);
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
  /**
   * `FluencySummary.history` — one point per day, oldest first, days away included. Pass the
   * WHOLE history and use `range` to choose what is shown, so the chart can still say where
   * the all-time high is.
   */
  history: ReadonlyArray<FluencyPoint>;
  /** The days to show (inclusive, YYYY-MM-DD). Either end may be left open. Default: everything. */
  range?: { from?: string; to?: string };
  /** The highest score so far (`FluencySummary.peak`). Defaults to the highest point in `history`. */
  peak?: number;
  /** Plot height in px at normal text size. */
  height?: number;
  /** Offer the "Show as a table" disclosure under the chart. Default true. */
  table?: boolean;
  /** Show the key under the chart (estimate, likely range, highest so far, days without study). Default true. */
  legend?: boolean;
  /** How many days in a row without study count as time away and are shaded. Default 3. */
  awayMinDays?: number;
  className?: string;
}

/**
 * The hero visual: the learner's fluency estimate as one continuous thread — rises, plateaus
 * and falls alike — with a soft band for how sure we are, shading over stretches without
 * study, a marker at the all-time high and a guide at each CEFR level (every 100).
 *
 * The score declines during time away, so nothing here assumes "only up": the scale keeps the
 * level below in view as readily as the one above, the summary states falls as plainly as
 * rises, and there is no motion that celebrates an increase.
 *
 * Accessible three ways: a text summary on the image, a keyboard/touch scrubber that reads out
 * each day, and the same days as a table.
 */
export function FluencyChart({ history, range, peak, height = 220, table = true, legend = true, awayMinDays = 3, className }: FluencyChartProps) {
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

  const from = range?.from;
  const to = range?.to;
  const shown = useMemo(() => visiblePoints(history, { from, to }), [history, from, to]);
  // A different set of days: whatever was being pointed at no longer applies.
  useEffect(() => setActive(null), [shown]);

  const summary = useMemo(() => describeFluency(shown, { history, peak, awayMinDays }), [shown, history, peak, awayMinDays]);
  const h = Math.round(height * (0.85 + 0.15 * textScale));

  const model = useMemo(() => {
    if (shown.length < 2) return null;
    const top = resolvePeak(history, shown, peak);
    const scales = buildScales(shown, width, h, textScale, top && top.index < 0 ? top.score : undefined);
    const pts = shown.map((p) => ({ x: scales.x(dayToMs(p.day)), y: scales.y(p.score), lo: scales.y(p.lo), hi: scales.y(p.hi) }));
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
    // Month names only where they clear the dates at either end (narrow screens, large text).
    const labelWidth = (label: string) => label.length * 6.2 * textScale;
    const all = timeTicks(shown).map((tick) => ({ ...tick, x: scales.x(tick.ms) }));
    const clearLeft = all[0]!.x + labelWidth(all[0]!.label) + 8;
    const clearRight = all[all.length - 1]!.x - labelWidth(all[all.length - 1]!.label) - 8;
    const ticks = all.filter((tick) => tick.edge || (tick.x - labelWidth(tick.label) / 2 > clearLeft && tick.x + labelWidth(tick.label) / 2 < clearRight));
    // Stretches without study, from the middle of the last study day to the middle of the next.
    const half = 43_200_000;
    const plotLeft = scales.pad.left;
    const plotRight = scales.width - scales.pad.right;
    const away = awayStretches(shown, awayMinDays).map((stretch) => {
      const x0 = Math.max(plotLeft, scales.x(dayToMs(shown[stretch.from]!.day) - half));
      const x1 = Math.min(plotRight, scales.x(dayToMs(shown[stretch.to]!.day) + half));
      return { key: `${stretch.from}-${stretch.to}`, x: x0, width: Math.max(1, x1 - x0), days: stretch.days };
    });
    return { scales, pts, line, band, guides, hasMajor, ticks, top, away };
  }, [history, shown, peak, width, h, textScale, awayMinDays]);

  if (shown.length === 0 || !model) {
    const only = shown[0];
    return (
      <div className={cn('rounded-lg bg-sunken px-5 py-8 text-center', className)}>
        <svg width="120" height="36" viewBox="0 0 120 36" fill="none" aria-hidden="true" className="mx-auto mb-3">
          <path d="M4 22c20 0 22-8 40-8s20 10 36 6" stroke="var(--line-strong)" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 7" />
          <circle cx="8" cy="22" r="5" fill="var(--chart-thread)" stroke="var(--sunken)" strokeWidth="2" />
        </svg>
        <p className="font-medium text-ink">{only ? `Your thread starts at ${Math.round(only.score)}.` : 'Your thread starts here.'}</p>
        <p className="mt-1 text-sm text-muted">
          The line appears after a few days. It moves on what you show you can do — up with new evidence, down a little during time away. Never on time spent.
        </p>
      </div>
    );
  }

  const { scales, pts, line, band, guides, hasMajor, ticks, top, away } = model;
  const last = pts.length - 1;
  const lastPt = pts[last]!;
  const lastPoint = shown[last]!;
  const peakPt = top && top.index >= 0 ? pts[top.index] : undefined;
  const peakIsLast = top?.index === last;
  const plotRight = scales.width - scales.pad.right;
  const plotBottom = scales.height - scales.pad.bottom;
  const plotTop = scales.pad.top - 6;
  // The all-time high lies outside the days shown: a reference line, if it is within the scale.
  const peakLineY = top && top.index < 0 && top.score <= scales.yMax && top.score >= scales.yMin ? scales.y(top.score) : null;
  const showPeakLabel = Boolean(peakPt) && !peakIsLast && lastPt.x - peakPt!.x > 64 * textScale;
  const labelStyle: CSSProperties = { fontSize: '0.6875rem', fill: 'var(--ink-muted)' };
  const halo: CSSProperties = { paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 4, strokeLinejoin: 'round' };
  const studyKnown = hasStudyInfo(shown);

  const activePoint = active !== null ? shown[active] : undefined;
  const activePt = active !== null ? pts[active] : undefined;
  const pointText = (index: number) => {
    const p = shown[index];
    if (!p) return '';
    const study = p.studyMs === undefined ? '' : p.studyMs > 0 ? `, studied ${studyLabel(p.studyMs)}` : ', no study';
    return `${formatDay(p.day, true)}: ${Math.round(p.score)}, likely ${Math.round(p.lo)} to ${Math.round(p.hi)}${study}`;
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
        <svg width={scales.width} height={scales.height} viewBox={`0 0 ${scales.width} ${scales.height}`} role="img" aria-label={summary} className="ui-fade-in block overflow-visible">
          {/* Stretches without study: a quiet shade behind everything. */}
          {away.length > 0 ? (
            <g data-testid="away-overlay">
              {away.map((stretch) => (
                <rect key={stretch.key} data-away-band={stretch.days} x={stretch.x} y={plotTop} width={stretch.width} height={plotBottom - plotTop} rx={2} style={{ fill: 'var(--chart-away)' }} />
              ))}
            </g>
          ) : null}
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
          {/* the all-time high, when it was reached before the days shown */}
          {peakLineY !== null && top ? (
            <g data-peak-line={Math.round(top.score)}>
              <line x1={scales.pad.left} x2={plotRight} y1={peakLineY} y2={peakLineY} style={{ stroke: 'var(--ink-muted)', strokeWidth: 1.5, strokeDasharray: '6 4', opacity: 0.7 }} />
              <text x={plotRight} y={peakLineY - 5} textAnchor="end" style={{ ...labelStyle, ...halo }}>
                Highest so far {Math.round(top.score)}
              </text>
            </g>
          ) : null}
          {/* how sure we are */}
          <path d={band} style={{ fill: 'var(--chart-band)' }} />
          {/* the thread */}
          <path d={line} className="fc-thread" style={{ fill: 'none', stroke: 'var(--chart-thread)', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          {/* the all-time high, when it is among the days shown */}
          {peakPt && top && !peakIsLast ? (
            <g data-peak={Math.round(top.score)}>
              <circle cx={peakPt.x} cy={peakPt.y} r={5} style={{ fill: 'var(--chart-peak)', stroke: 'var(--surface)', strokeWidth: 2 }} />
              {showPeakLabel ? (
                <text x={Math.max(scales.pad.left + 34, Math.min(peakPt.x, plotRight - 34))} y={peakPt.y - 12} textAnchor="middle" style={{ ...labelStyle, ...halo }}>
                  Highest {Math.round(top.score)}
                </text>
              ) : null}
            </g>
          ) : null}
          {/* where the thread has got to */}
          <g>
            {peakIsLast ? <circle cx={lastPt.x} cy={lastPt.y} r={9.5} style={{ fill: 'none', stroke: 'var(--chart-peak)', strokeWidth: 2 }} /> : null}
            <circle cx={lastPt.x} cy={lastPt.y} r={5.5} style={{ fill: 'var(--chart-thread)', stroke: 'var(--surface)', strokeWidth: 2 }} />
            <text x={lastPt.x + (peakIsLast ? 15 : 11)} y={lastPt.y + 4} style={{ fontSize: '0.8125rem', fontWeight: 700, fill: 'var(--ink)', ...halo }}>
              {Math.round(lastPoint.score)}
            </text>
          </g>
          {/* scrubber */}
          {activePt ? (
            <g aria-hidden="true">
              <line x1={activePt.x} x2={activePt.x} y1={plotTop} y2={plotBottom} style={{ stroke: 'var(--line-strong)', strokeWidth: 1 }} />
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
            style={{ left: tooltipLeft, top: activePt.y - 92 >= -10 ? activePt.y - (activePoint.studyMs === undefined ? 78 : 94) : activePt.y + 14 }}
          >
            <div className="text-base leading-tight font-bold text-ink">{Math.round(activePoint.score)}</div>
            <div className="text-xs text-muted">
              likely {Math.round(activePoint.lo)}–{Math.round(activePoint.hi)}
            </div>
            <div className="text-xs text-subtle">{formatDay(activePoint.day)}</div>
            {activePoint.studyMs !== undefined ? <div className="text-xs text-subtle">{studyLabel(activePoint.studyMs)}</div> : null}
          </div>
        ) : null}
      </div>

      {legend ? (
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted" aria-label="How to read the chart">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-0.5 w-5 rounded-full bg-thread" />
            your estimate
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-3 w-5 rounded-sm bg-[var(--chart-band)]" />
            the range it likely lies in
          </li>
          {top && (top.index >= 0 || peakLineY !== null) ? (
            <li className="inline-flex items-center gap-1.5">
              {top.index >= 0 ? (
                <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-[var(--chart-peak)]" />
              ) : (
                <span aria-hidden="true" className="inline-block w-5 border-t-[1.5px] border-dashed border-muted" />
              )}
              highest so far
            </li>
          ) : null}
          {away.length > 0 ? (
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block h-3 w-5 rounded-sm border border-line bg-[var(--chart-away)]" />
              days without study
            </li>
          ) : null}
        </ul>
      ) : null}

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
              <caption id={tableId}>
                Fluency score by day, {formatDay(shown[0]!.day, true)} to {formatDay(lastPoint.day, true)}, newest first, with the range it is likely to lie in{studyKnown ? ' and whether there was any study' : ''}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Score</th>
                  <th scope="col">Likely range</th>
                  {studyKnown ? <th scope="col">Studied</th> : null}
                </tr>
              </thead>
              <tbody>
                {[...shown].reverse().map((point) => (
                  <tr key={point.day} data-away={studyKnown && (point.studyMs ?? 0) <= 0 ? '' : undefined}>
                    <th scope="row" className="!font-normal !text-ink">
                      {formatDay(point.day, true)}
                    </th>
                    <td>
                      {Math.round(point.score)}
                      {top && top.day === point.day ? <span className="text-muted"> (highest)</span> : null}
                    </td>
                    <td>
                      {Math.round(point.lo)}–{Math.round(point.hi)}
                    </td>
                    {studyKnown ? <td className={(point.studyMs ?? 0) <= 0 ? 'text-muted' : undefined}>{studyLabel(point.studyMs ?? 0)}</td> : null}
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
