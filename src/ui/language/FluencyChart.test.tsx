import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { FluencyPoint } from '@/contracts';
import { sampleHistory } from '../sample/data';
import { describeFluency, FluencyChart, FluencySpark, isMeasured, monotonePath, peakIndex, rangeLabel, returnAfter, threadPaths, unmeasuredStretches } from './FluencyChart';

afterEach(cleanup);

const history = sampleHistory();
const short: FluencyPoint[] = [
  { day: '2026-12-01', score: 120, lo: 110, hi: 130 },
  { day: '2026-12-02', score: 126, lo: 117, hi: 135 },
  { day: '2026-12-03', score: 131, lo: 123, hi: 139 },
  { day: '2026-12-10', score: 129, lo: 115, hi: 143 },
];

describe('FluencyChart', () => {
  it('renders the thread, the confidence band and the CEFR guides as one labelled image', () => {
    const { container } = render(<FluencyChart history={history} />);
    const image = screen.getByRole('img');
    expect(image.getAttribute('aria-label')).toBe(describeFluency(history));
    expect(container.querySelector('path.fc-thread')?.getAttribute('d')).toMatch(/^M[\d.]+,[\d.]+C/);
    expect(image.querySelectorAll('path')).toHaveLength(3); // band + the measured thread + the carried-forward stretches
    const labels = Array.from(container.querySelectorAll('svg text')).map((el) => el.textContent);
    expect(labels).toContain('A1 100');
    expect(labels).toContain('A2 200');
    // the highest point gets its own marker (its text label is added when there is room beside the end label)
    const peak = history[peakIndex(history)]!;
    expect(image.querySelector('[data-peak]')?.getAttribute('data-peak')).toBe(String(Math.round(peak.score)));
    expect(labels).toContain(String(Math.round(history[history.length - 1]!.score)));
  });

  it('describes the score, the change, the peak and the level in plain words', () => {
    const text = describeFluency(short);
    expect(text).toContain('Fluency score 129 on 10 Dec 2026, likely between 115 and 143.');
    expect(text).toContain('up 9 from 120 on 1 Dec 2026');
    expect(text).toContain('Highest so far: 131 on 3 Dec 2026.');
    expect(text).toContain('Level A1, 29% of the way to the next level.');
    expect(describeFluency([])).toMatch(/No fluency score yet/);
    expect(describeFluency(short.slice(0, 3))).toContain('This is the highest it has been.');
  });

  it('never prints a range whose two ends are the same number', () => {
    expect(rangeLabel(9, 16)).toBe('9–16');
    expect(rangeLabel(1, 1)).toBe('1');
    expect(rangeLabel(0.6, 1.4)).toBe('1'); // the same once rounded
    expect(rangeLabel(115, 143, ' to ')).toBe('115 to 143');
    expect(rangeLabel(1200, 1200)).toBe('1,200');
    const pinned: FluencyPoint[] = [
      { day: '2026-12-01', score: 598, lo: 590, hi: 600 },
      { day: '2026-12-02', score: 600, lo: 600, hi: 600 },
    ];
    expect(describeFluency(pinned)).toContain('Fluency score 600 on 2 Dec 2026.');
    expect(describeFluency(pinned)).not.toMatch(/between 600 and 600/);
    render(<FluencyChart history={pinned} />);
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('2 Dec 2026: 600, likely 600');
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(rows[1]!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['600 (highest)', '600']);
    expect(document.body.textContent).not.toContain('600–600');
  });

  it('offers the full data as a table', () => {
    render(<FluencyChart history={short} />);
    const table = screen.getByRole('table');
    expect(within(table).getByText(/Fluency score by day/)).toBeInTheDocument();
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(short.length + 1);
    // newest first
    expect(within(rows[1]!).getByRole('rowheader').textContent).toBe('10 Dec 2026');
    expect(within(rows[1]!).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['129', '115–143']);
    expect(screen.getByText('Show as a table')).toBeInTheDocument();
  });

  it('can be explored with the keyboard: a slider that reads out each day', () => {
    render(<FluencyChart history={short} />);
    const slider = screen.getByRole('slider', { name: 'Explore the chart day by day' });
    expect(slider).toHaveAttribute('aria-valuemax', '3');
    expect(slider).toHaveAttribute('aria-valuenow', '3');
    expect(slider.getAttribute('aria-valuetext')).toBe('10 Dec 2026: 129, likely 115 to 143');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(slider).toHaveAttribute('aria-valuenow', '2');
    expect(slider.getAttribute('aria-valuetext')).toBe('3 Dec 2026: 131, likely 123 to 139');
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    expect(slider).toHaveAttribute('aria-valuenow', '0'); // clamps at the start
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider).toHaveAttribute('aria-valuenow', '3');
  });

  it('draws days without a measurement as what they are: flat, dotted, shaded — never as a fall', () => {
    const stretches = unmeasuredStretches(history);
    expect(stretches).toHaveLength(1); // single days off are not a stretch
    const gap = stretches[0]!;
    expect(gap.days).toBe(21);
    // The estimate stood exactly still for the whole stretch …
    const carried = history[gap.from - 1]!.score;
    for (let i = gap.from; i <= gap.to; i++) {
      expect(history[i]!.score).toBe(carried);
      expect(history[i]!.measured).toBe(false);
    }
    // … while the band around it widened: not having measured is a reason to be less sure, nothing more.
    const width = (i: number) => history[i]!.hi - history[i]!.lo;
    expect(width(gap.to)).toBeGreaterThan(width(gap.from - 1) * 1.5);
    // The dip is on the days the learner came back and was scored, and it recovers.
    const back = returnAfter(history, gap)!;
    expect(back.day).toBe(history[gap.to + 1]!.day);
    expect(back.change).toBeLessThan(-4);
    expect(history[gap.to + 1]!.measured).toBe(true);
    expect(Math.max(...history.slice(gap.to + 1, gap.to + 20).map((p) => p.score))).toBeGreaterThan(carried);

    const { container } = render(<FluencyChart history={history} />);
    const bands = container.querySelectorAll('[data-unmeasured-band]');
    expect(bands).toHaveLength(1);
    expect(bands[0]).toHaveAttribute('data-unmeasured-band', '21');
    // Two strokes: the measured thread, and the carried-forward parts drawn dotted and lighter.
    const carriedPath = container.querySelector('path.fc-carried')!;
    expect(carriedPath).toHaveAttribute('data-carried');
    expect(carriedPath.getAttribute('style')).toContain('stroke-dasharray');
    expect(container.querySelector('path.fc-thread')!.getAttribute('style')).not.toContain('stroke-dasharray');
    const label = screen.getByRole('img').getAttribute('aria-label')!;
    expect(label).toContain('It was not measured for 21 days');
    expect(label).toContain('stayed where your answers had left it');
    expect(label).toMatch(/Back on \d+ \w+, your answers put it \d+ lower\./);
    expect(label).not.toMatch(/time away|slipped|lost|no study/i);
    expect(screen.getByText('not measured: carried forward')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Studied' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Measured' })).toBeInTheDocument();
    expect(table.querySelectorAll('tr[data-unmeasured]')).toHaveLength(history.filter((point) => !isMeasured(point)).length);
    expect(within(table).getAllByText('carried forward')).toHaveLength(history.filter((point) => point.measured === false).length);
  });

  it('splits the thread at each change between scored and carried days, and every flat step is a straight line', () => {
    const paths = threadPaths(
      [
        [0, 50],
        [10, 40],
        [20, 40],
        [30, 40],
        [40, 30],
      ],
      [true, true, false, false, true],
    );
    expect(paths.measured.match(/M/g)).toHaveLength(2); // before the gap and after it
    expect(paths.carried.match(/M/g)).toHaveLength(1);
    expect(paths.carried.startsWith('M10,40')).toBe(true);
    // every y in the carried part is the carried value
    expect([...paths.carried.matchAll(/,(-?[\d.]+)/g)].map((match) => Number(match[1])).every((y) => y === 40)).toBe(true);
    expect(threadPaths([[0, 1]], [true])).toEqual({ measured: '', carried: '' });
  });

  it('leaves the end of the thread open while today is not measured, and reads it out', () => {
    const waiting: FluencyPoint[] = [
      { day: '2026-12-01', score: 120, lo: 110, hi: 130, studyMs: 600_000, measured: true },
      { day: '2026-12-02', score: 126, lo: 117, hi: 135, studyMs: 600_000, measured: true },
      { day: '2026-12-03', score: 126, lo: 116, hi: 136, studyMs: 0, measured: false },
      { day: '2026-12-04', score: 126, lo: 115, hi: 137, studyMs: 0, measured: false },
      { day: '2026-12-05', score: 126, lo: 114, hi: 138, studyMs: 0, measured: false },
    ];
    const { container } = render(<FluencyChart history={waiting} />);
    expect(container.querySelector('[data-end-carried]')).not.toBeNull();
    const slider = screen.getByRole('slider');
    expect(slider.getAttribute('aria-valuetext')).toBe('5 Dec 2026: 126, likely 114 to 138, no study, not measured: carried forward');
    const label = screen.getByRole('img').getAttribute('aria-label')!;
    expect(label).toContain('It was not measured for 3 days, from 3 Dec to 5 Dec, and stayed where your answers had left it.');
    expect(label).not.toContain('Back on'); // they have not come back yet
    // Older data that only says whether there was study is read the same way.
    expect(unmeasuredStretches(waiting.map(({ measured: _measured, ...point }) => point))).toEqual([{ from: 2, to: 4, days: 3 }]);
  });

  it('shows part of the history with the table in step, and keeps the all-time high true', () => {
    // The overall high is outside the days shown.
    const falling: FluencyPoint[] = [...short, { day: '2026-12-11', score: 127, lo: 113, hi: 141 }, { day: '2026-12-12', score: 125, lo: 110, hi: 140 }];
    const { container } = render(<FluencyChart history={falling} range={{ from: '2026-12-10' }} peak={131} />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3 + 1);
    expect(container.querySelector('[data-peak]')).toBeNull();
    expect(container.querySelector('[data-peak-line]')).toHaveAttribute('data-peak-line', '131');
    const label = screen.getByRole('img').getAttribute('aria-label')!;
    expect(label).toContain('That is down 4 from 129 on 10 Dec 2026.');
    expect(label).toContain('Highest so far: 131 on 3 Dec 2026.');
  });

  it('omits the table when asked', () => {
    render(<FluencyChart history={short} table={false} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a calm starting state instead of a chart for zero or one point', () => {
    const { rerender } = render(<FluencyChart history={[]} />);
    expect(screen.getByText('Your thread starts here.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    rerender(<FluencyChart history={short.slice(0, 1)} />);
    expect(screen.getByText('Your thread starts at 120.')).toBeInTheDocument();
  });

  it('finds the peak and draws a path that passes through every point without overshoot', () => {
    expect(peakIndex(short)).toBe(2);
    expect(peakIndex([])).toBe(-1);
    const d = monotonePath([
      [0, 10],
      [10, 0],
      [20, 0],
      [30, 5],
    ]);
    expect(d.startsWith('M0,10')).toBe(true);
    expect(d.endsWith('30,5')).toBe(true);
    // every y control value stays within the data's range
    const ys = [...d.matchAll(/,(-?[\d.]+)/g)].map((match) => Number(match[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(10);
    expect(monotonePath([])).toBe('');
  });

  it('draws a decorative sparkline', () => {
    const { container } = render(<FluencySpark history={short} />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(render(<FluencySpark history={[]} />).container.querySelector('svg')).toBeNull();
  });
});
