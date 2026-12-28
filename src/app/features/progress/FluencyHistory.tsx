/**
 * The fluency history: the whole timeline, with a range switch, the stretches without study
 * marked on the chart, and the same story as a readable list by week or month. Dips are shown
 * as they are — nothing here smooths a setback away or presents the score as only going up.
 *
 * A thin wrapper around the design system's `FluencyChart`: it chooses which days to pass in
 * and lays a quiet marking over the days away. The marking has to mirror the chart's own
 * horizontal and vertical padding (see `buildScales` in src/ui/language/FluencyChart.tsx); the
 * constants below are those numbers.
 */
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FluencyPoint } from '@/contracts';
import { Button, cn, FluencyChart, SegmentedControl, useA11yPref } from '@/ui';
import { availableRanges, awayStretches, dayToMs, defaultRange, hasStudyInfo, periodKindFor, periodRows, RANGE_LABEL, sliceRange } from './derive';
import type { PeriodRow, RangeId } from './derive';

/* FluencyChart's layout, mirrored so the overlay lines up with its plot area. */
const CHART_PAD_LEFT = 4;
const chartPadRight = (textScale: number) => 44 * textScale;
const chartPadTop = (textScale: number) => 22 * textScale;
const chartPadBottom = (textScale: number) => 28 * textScale;
const chartHeight = (height: number, textScale: number) => Math.round(height * (0.85 + 0.15 * textScale));

const ROWS_SHOWN = 5;

export interface FluencyHistoryProps {
  history: ReadonlyArray<FluencyPoint>;
  /** Plot height in px at normal text size. */
  height?: number;
  className?: string;
}

export function FluencyHistory({ history, height = 230, className }: FluencyHistoryProps) {
  const textScale = useA11yPref('textScale');
  const ranges = useMemo(() => availableRanges(history), [history]);
  const [chosen, setChosen] = useState<RangeId | null>(null);
  const range = chosen && ranges.includes(chosen) ? chosen : defaultRange(history);
  const points = useMemo(() => sliceRange(history, range), [history, range]);
  const stretches = useMemo(() => awayStretches(points), [points]);
  const studyKnown = hasStudyInfo(points);

  const overlay = useMemo(() => {
    if (points.length < 2 || stretches.length === 0) return [];
    const t0 = dayToMs(points[0]!.day);
    const span = Math.max(1, dayToMs(points[points.length - 1]!.day) - t0);
    const half = 43_200_000; // shade from the middle of the last study day to the middle of the next
    const at = (ms: number) => Math.max(0, Math.min(1, (ms - t0) / span));
    return stretches.map((stretch) => {
      const start = at(dayToMs(points[stretch.from]!.day) - half);
      const end = at(dayToMs(points[stretch.to]!.day) + half);
      return { key: `${stretch.from}-${stretch.to}`, start, width: end - start };
    });
  }, [points, stretches]);

  const plotInset = CHART_PAD_LEFT + chartPadRight(textScale);
  const h = chartHeight(height, textScale);

  return (
    <div className={className}>
      {ranges.length > 1 ? (
        <SegmentedControl
          className="mb-3 max-w-full"
          size="sm"
          label="How far back to show"
          value={range}
          onChange={setChosen}
          options={ranges.map((id) => ({ value: id, label: RANGE_LABEL[id].short, ariaLabel: RANGE_LABEL[id].long }))}
        />
      ) : null}

      <div className="relative">
        {/* Days without study, behind the scrubber and out of the way of assistive tech (the list below says it in words). */}
        {overlay.length > 0 ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0" style={{ height: h }} data-testid="away-overlay">
            {overlay.map((band) => (
              <span
                key={band.key}
                data-away-band=""
                className="absolute border-x border-dashed border-line bg-[color-mix(in_oklab,var(--ink)_5%,transparent)]"
                style={{
                  top: chartPadTop(textScale),
                  height: h - chartPadTop(textScale) - chartPadBottom(textScale),
                  left: `calc(${CHART_PAD_LEFT}px + (100% - ${plotInset}px) * ${band.start})`,
                  width: `calc((100% - ${plotInset}px) * ${band.width})`,
                }}
              />
            ))}
          </div>
        ) : null}
        <FluencyChart history={points} height={height} table={false} />
      </div>

      {points.length >= 2 ? (
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted" aria-label="How to read the chart">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-0.5 w-5 rounded-full bg-thread" />
            your estimate
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-3 w-5 rounded-sm bg-[var(--chart-band)]" />
            the range it likely lies in
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block size-2.5 rounded-full bg-[var(--chart-peak)]" />
            highest point shown
          </li>
          {studyKnown ? (
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block h-3 w-5 border-x border-dashed border-line-strong bg-[color-mix(in_oklab,var(--ink)_5%,transparent)]" />
              days without study
            </li>
          ) : null}
        </ul>
      ) : null}

      <HistoryList points={points} />
    </div>
  );
}

/* ───────────────────────────── the readable history ───────────────────────────── */

function changeWords(change: number): string {
  if (change > 0) return `up ${change}`;
  if (change < 0) return `down ${Math.abs(change)}`;
  return 'no change';
}

function studyWords(row: PeriodRow): string {
  if (row.daysStudied === null) return '';
  if (row.daysStudied === 0) return 'no study';
  return `${row.daysStudied} ${row.daysStudied === 1 ? 'day' : 'days'}`;
}

function HistoryList({ points }: { points: ReadonlyArray<FluencyPoint> }) {
  const captionId = useId();
  const kind = periodKindFor(points.length);
  const rows = useMemo(() => periodRows(points, kind), [points, kind]);
  const [expanded, setExpanded] = useState(false);
  if (points.length < 2 || rows.length === 0) return null;
  const shown = expanded ? rows : rows.slice(0, ROWS_SHOWN);
  const studyKnown = rows[0]!.daysStudied !== null;

  return (
    <div className="mt-6">
      <h3 id={captionId} className="font-sans text-base font-semibold text-ink">
        {kind === 'week' ? 'Week by week' : 'Month by month'}
      </h3>
      <p className="mt-0.5 text-sm text-muted">The estimate at the end of each {kind}, and how it moved. Weeks away are part of the record.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-sm" aria-labelledby={captionId}>
          <thead>
            <tr className="border-b border-line text-start text-xs text-subtle">
              <th scope="col" className="py-2 pe-3 text-start font-medium">
                {kind === 'week' ? 'Week' : 'Month'}
              </th>
              <th scope="col" className="px-2 py-2 text-end font-medium">
                Estimate
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                Change
              </th>
              {studyKnown ? (
                <th scope="col" className="py-2 ps-3 text-end font-medium">
                  Studied
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.key} className="border-b border-line last:border-0">
                <th scope="row" className="py-2.5 pe-3 text-start font-normal whitespace-nowrap text-ink">
                  {row.current ? (kind === 'week' ? 'This week' : 'This month') : row.label}
                  {row.current ? <span className="sr-only"> ({row.label}), so far</span> : null}
                </th>
                <td className="px-2 py-2.5 text-end tabular-nums">
                  <span className="font-semibold text-ink">{Math.round(row.score)}</span>
                  <span className="sr-only">
                    , likely {Math.round(row.lo)} to {Math.round(row.hi)}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-start whitespace-nowrap text-muted">
                  <span className="inline-flex items-center gap-1">
                    <span aria-hidden="true" className={cn('inline-flex', row.change > 0 ? 'text-moss-ink' : 'text-muted')}>
                      {row.change > 0 ? <ArrowUpRight className="size-4" /> : row.change < 0 ? <ArrowDownRight className="size-4" /> : <Minus className="size-4" />}
                    </span>
                    {changeWords(row.change)}
                  </span>
                </td>
                {studyKnown ? <td className="py-2.5 ps-3 text-end whitespace-nowrap text-muted">{studyWords(row)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ROWS_SHOWN ? (
        <Button variant="ghost" size="sm" className="mt-2 -ms-3.5" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Show fewer' : `Show all ${rows.length} ${kind}s`}
        </Button>
      ) : null}
    </div>
  );
}
