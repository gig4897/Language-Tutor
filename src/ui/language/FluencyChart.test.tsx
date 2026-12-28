import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { FluencyPoint } from '@/contracts';
import { sampleHistory } from '../sample/data';
import { awayStretches, describeFluency, FluencyChart, FluencySpark, monotonePath, peakIndex } from './FluencyChart';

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
    expect(image.querySelectorAll('path')).toHaveLength(2); // band + thread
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

  it('shades time away, says it in the summary, and marks those days in the table', () => {
    const stretches = awayStretches(history);
    expect(stretches).toHaveLength(1); // single days off are not time away
    const { container } = render(<FluencyChart history={history} />);
    const bands = container.querySelectorAll('[data-away-band]');
    expect(bands).toHaveLength(1);
    expect(bands[0]).toHaveAttribute('data-away-band', '21');
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('There was no study for 21 days');
    // the estimate slipped while away, and the chart shows it
    expect(history[stretches[0]!.to]!.score).toBeLessThan(history[stretches[0]!.from - 1]!.score - 10);
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Studied' })).toBeInTheDocument();
    expect(table.querySelectorAll('tr[data-away]')).toHaveLength(history.filter((point) => point.studyMs === 0).length);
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
