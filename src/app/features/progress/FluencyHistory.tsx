/**
 * The fluency history: the whole timeline with a range switch, and the same story as a readable
 * list by week or month. Dips are shown as they are — nothing here smooths a setback out or
 * presents the score as only going up — and they are shown for what they are: the estimate
 * moves only when the learner is scored, so a week without study reads "not measured", never
 * "down", and a fall is said to come from their answers.
 *
 * The chart itself (design system) draws unmeasured days flat and dotted, keeps the all-time
 * high marked whatever range is shown, and draws its own key; this wrapper only chooses the range.
 */
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { FluencyPoint } from '@/contracts';
import { Button, cn, FluencyChart, rangeLabel, SegmentedControl } from '@/ui';
import { availableRanges, defaultRange, periodKindFor, periodRows, RANGE_LABEL, sliceRange } from './derive';
import type { PeriodRow, RangeId } from './derive';

const ROWS_SHOWN = 5;

export interface FluencyHistoryProps {
  history: ReadonlyArray<FluencyPoint>;
  /** The highest score so far (`FluencySummary.peak`), so the marker stays true in a short range. */
  peak?: number;
  /** Plot height in px at normal text size. */
  height?: number;
  className?: string;
}

export function FluencyHistory({ history, peak, height = 230, className }: FluencyHistoryProps) {
  const ranges = useMemo(() => availableRanges(history), [history]);
  const [chosen, setChosen] = useState<RangeId | null>(null);
  const range = chosen && ranges.includes(chosen) ? chosen : defaultRange(history);
  const points = useMemo(() => sliceRange(history, range), [history, range]);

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

      <FluencyChart history={history} range={range === 'all' ? undefined : { from: points[0]?.day }} peak={peak} height={height} table={false} />

      <HistoryList points={points} />
    </div>
  );
}

/* ───────────────────────────── the readable history ───────────────────────────── */

/** A period in which the learner was never scored has no change to report: it was not measured. */
const unmeasured = (row: PeriodRow): boolean => row.daysMeasured === 0;

function changeWords(row: PeriodRow): string {
  if (unmeasured(row)) return 'not measured';
  if (row.change > 0) return `up ${row.change}`;
  if (row.change < 0) return `down ${Math.abs(row.change)}`;
  return 'no change';
}

/** A long week ("30 Nov – 6 Dec") may wrap on a narrow screen, but only between its two dates. */
const keepDates = (label: string): string => label.replace(/(\d) (?=\p{L})/gu, '$1\u00a0').replace(/–(?=\d)/g, '–\u2060').replace(' –', '\u00a0–');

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
      <p className="mt-0.5 text-sm text-muted">
        The estimate at the end of each {kind}, and how it moved. It moves only when you are scored: a {kind} without study is not measured, and a fall comes from your answers.
      </p>
      <div className="mt-3 overflow-x-auto rounded-md" role="region" aria-labelledby={captionId} tabIndex={0}>
        <table className="w-full border-collapse text-sm" aria-labelledby={captionId}>
          <thead>
            <tr className="border-b border-line text-start text-xs text-subtle">
              <th scope="col" className="py-2 pe-2 text-start font-medium">
                {kind === 'week' ? 'Week' : 'Month'}
              </th>
              <th scope="col" className="px-1.5 py-2 text-end font-medium">
                Estimate
              </th>
              <th scope="col" className="px-1.5 py-2 text-start sm:px-3 font-medium">
                Change
              </th>
              {studyKnown ? (
                <th scope="col" className="py-2 ps-1.5 text-end font-medium">
                  Studied
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.key} className="border-b border-line last:border-0">
                <th scope="row" className="py-2.5 pe-2 text-start font-normal text-ink">
                  {row.current ? (kind === 'week' ? 'This week' : 'This month') : keepDates(row.label)}
                  {row.current ? <span className="sr-only"> ({row.label}), so far</span> : null}
                </th>
                <td className="px-1.5 py-2.5 text-end tabular-nums">
                  <span className="font-semibold text-ink">{Math.round(row.score)}</span>
                  <span className="sr-only">
                    , likely {rangeLabel(row.lo, row.hi, ' to ')}
                  </span>
                </td>
                <td className="px-1.5 py-2.5 text-start sm:px-3 whitespace-nowrap text-muted" data-unmeasured={unmeasured(row) ? '' : undefined}>
                  <span className="inline-flex items-center gap-1">
                    <span aria-hidden="true" className={cn('inline-flex shrink-0', row.change > 0 && !unmeasured(row) ? 'text-moss-ink' : 'text-muted')}>
                      {unmeasured(row) || row.change === 0 ? <Minus className="size-4" /> : row.change > 0 ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                    </span>
                    {changeWords(row)}
                  </span>
                  {row.change < 0 && !unmeasured(row) ? <span className="block ps-5 text-xs text-subtle">from your answers</span> : null}
                </td>
                {studyKnown ? <td className="py-2.5 ps-1.5 text-end whitespace-nowrap text-muted">{studyWords(row)}</td> : null}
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
