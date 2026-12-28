import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '@/engine';
import type { FluencyPoint, LearnerState, LearnEvent } from '@/contracts';
import { APP_ONLY, engineReporting, fakeLexicon, makeServices, OWN_SERVER, renderScreen, resetDevice } from '../settings/testing';
import { buildSampleLog } from './fixtures';
import { ProgressScreen } from './ProgressScreen';

const DAY = 86_400_000;

/** 100 days: a rise, three weeks away with a dip, a recovery, and 16 days away at the end. */
function setbackHistory(): FluencyPoint[] {
  const start = Math.floor(Date.now() / DAY) * DAY - 99 * DAY;
  return Array.from({ length: 100 }, (_, i) => {
    const away = (i >= 40 && i < 61) || i >= 84;
    const score = i < 40 ? 100 + i * 1.2 : i < 61 ? 148 - (i - 39) * 0.8 : i < 84 ? 131 + (i - 60) * 1.5 : 165.5 - (i - 83) * 0.9;
    return { day: new Date(start + i * DAY).toISOString().slice(0, 10), score, lo: score - (away ? 22 : 12), hi: score + (away ? 22 : 12), studyMs: away ? 0 : 1_500_000 };
  });
}

function withSetbacks(base: LearnerState): LearnerState {
  const history = setbackHistory();
  const last = history.at(-1)!;
  return {
    ...base,
    fluency: { ...base.fluency, history, score: last.score, lo: last.lo, hi: last.hi, peak: 165.5, cefr: 'A1', levelProgress: 0.51, awayLoss: 14.4, lastStudiedAt: Date.now() - 16 * DAY, atLastStudy: 165.5 },
  };
}

function setup(options: { state?: (base: LearnerState) => LearnerState; server?: typeof OWN_SERVER; services?: Parameters<typeof makeServices>[0] } = {}) {
  const services = makeServices({ engine: engineReporting(options.state ?? ((base) => base)), server: options.server ?? APP_ONLY, ...options.services });
  return renderScreen(<ProgressScreen />, { services, path: '/progress' });
}

beforeEach(() => resetDevice('fr'));
afterEach(cleanup);

describe('progress — a brand-new learner', () => {
  it('explains what will appear, with nothing that looks like a score', async () => {
    renderScreen(<ProgressScreen />, { services: makeServices({ engine: createEngine({ timeZone: 'UTC' }), content: { ...makeServices().content, lexicon: async () => fakeLexicon('fr', 200) } }), path: '/progress' });
    expect(await screen.findByRole('heading', { level: 2, name: 'Your French starts here' })).toBeInTheDocument();
    expect(screen.getByText(/There is nothing to show yet, and that is as it should be/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'What will appear here' })).toBeInTheDocument();
    for (const promised of ['Your fluency score, day by day', 'The four skills', 'Words you know', 'What you can do']) expect(screen.getByText(promised)).toBeInTheDocument();
    expect(screen.getByText(/never on time spent or days in a row/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Start learning/ })).toHaveAttribute('href', '/learn');
    expect(screen.queryByText('Fluency score')).not.toBeInTheDocument();
  });
});

describe('progress — a learner with history', () => {
  it('shows the score with its likely range, the way to the next level and what moves it', async () => {
    setup();
    expect(await screen.findByRole('heading', { level: 2, name: 'Fluency score' })).toBeInTheDocument();
    const hero = screen.getByRole('region', { name: 'Fluency score' });
    expect(hero.querySelector('.numeral')).toHaveTextContent('180');
    expect(within(hero).getByText(/likely 171–189/)).toBeInTheDocument();
    expect(within(hero).getByText(/80% of the way to A2/)).toBeInTheDocument();
    expect(within(hero).getByText(/It moves on what you show you can do — up with new evidence, down a little during time away\. Never on time spent\./)).toBeInTheDocument();
    expect(within(hero).getByRole('img', { name: /Fluency score 180/ })).toBeInTheDocument();
    // words: solid evidence, and the estimated total as a range
    const numbers = screen.getByRole('region', { name: 'In numbers' });
    expect(within(numbers).getByText('412')).toBeInTheDocument();
    expect(within(numbers).getAllByText(/Probably about 640 in all \(520–780\)/).length).toBeGreaterThan(0);
    // hours to the next level as a range from the learner's own pace, and the FSI yardstick as honest context
    expect(within(numbers).getByText('Study hours to A2')).toBeInTheDocument();
    expect(screen.getByText(/750 class hours/)).toBeInTheDocument();
    expect(screen.getByText(/a yardstick, not a promise/)).toBeInTheDocument();
    expect(screen.getByText(/it does not move the score/)).toBeInTheDocument();
  });

  it('says “not enough data yet” rather than inventing hours to the next level', async () => {
    setup({ state: (base) => ({ ...base, fluency: { ...base.fluency, hoursToNext: null } }) });
    expect((await screen.findAllByText(/not enough data yet/i)).length).toBeGreaterThan(0);
  });

  it('shows setbacks: the dip, the weeks away and what has slipped — in neutral words', async () => {
    setup({ state: withSetbacks });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    expect(within(hero).getByText('About 14 points have slipped during 2 weeks away. That is normal, and it comes back faster than it was first learned.')).toBeInTheDocument();
    expect(within(hero).getByText(/Highest so far: 166/)).toBeInTheDocument();
    // days without study are marked on the chart
    expect(within(hero).getByTestId('away-overlay').querySelectorAll('[data-away-band]').length).toBeGreaterThanOrEqual(1);
    expect(within(hero).getByText('days without study')).toBeInTheDocument();
    // and the same story is readable as a list, week by week, with the weeks away as rows
    const table = within(hero).getByRole('table', { name: 'Week by week' });
    fireEvent.click(within(hero).getByRole('button', { name: /Show all \d+ weeks/ }));
    const rows = within(table).getAllByRole('row').slice(1);
    const text = rows.map((row) => row.textContent ?? '');
    expect(text.some((row) => /down \d+/.test(row) && /no study/.test(row))).toBe(true);
    expect(text.some((row) => /up \d+/.test(row) && /\d days?/.test(row))).toBe(true);
    expect(text[0]).toMatch(/^This week/);
    expect(document.body.textContent).not.toMatch(/streak|lost your|falling behind|don’t give up/i);
  });

  it('switches the range, and the list follows the chart', async () => {
    setup({ state: withSetbacks });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    const ranges = within(hero).getByRole('radiogroup', { name: 'How far back to show' });
    expect(within(ranges).getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['1 mo', '3 mo', 'All']);
    expect(within(ranges).getByRole('radio', { name: 'The last 3 months' })).toBeChecked();
    const count = () => within(hero).getByRole('button', { name: /Show all \d+ weeks/ }).textContent;
    const before = count();
    fireEvent.click(within(ranges).getByRole('radio', { name: 'The last month' }));
    expect(within(hero).queryByRole('button', { name: /Show all \d+ weeks/ })?.textContent).not.toBe(before);
    expect(within(within(hero).getByRole('table')).getAllByRole('row').length).toBeLessThanOrEqual(6);
  });

  it('falls back gracefully when the engine reports neither study per day nor a loss', async () => {
    // Older data: no studyMs on any day (and the sample reports no awayLoss).
    setup({ state: (base) => ({ ...base, fluency: { ...base.fluency, history: base.fluency.history.map(({ studyMs: _studyMs, ...point }) => point) } }) });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    expect(within(hero).queryByTestId('away-overlay')).not.toBeInTheDocument();
    expect(within(hero).queryByText('days without study')).not.toBeInTheDocument();
    expect(within(hero).queryByText(/slipped/)).not.toBeInTheDocument();
    expect(within(within(hero).getByRole('table')).queryByRole('columnheader', { name: 'Studied' })).not.toBeInTheDocument();
  });

  it('marks a skill that is estimated from its sibling', async () => {
    setup({
      state: (base) => ({
        ...base,
        abilities: { ...base.abilities, listening: { theta: 0, sigma: 1, n: 0, updatedAt: 0 } },
        fluency: { ...base.fluency, bySkill: { ...base.fluency.bySkill, listening: { theta: 1.84, sigma: 0.3, n: 0, updatedAt: 0 } } },
      }),
    });
    const skills = await screen.findByRole('region', { name: 'By skill' });
    expect(within(skills).getByText('from reading')).toBeInTheDocument();
    expect(within(skills).getByText(/has little evidence of its own yet, so it is estimated from its neighbour/)).toBeInTheDocument();
    expect(within(skills).getAllByRole('listitem')).toHaveLength(4);
  });

  it('counts what a task lets you do once, however many variations of it were played', async () => {
    const sample = makeServices();
    setup({
      state: (base) => ({
        ...base,
        // The same task reached three times (as written and in two variations), and another once.
        canDo: [
          { taskId: 'task:fr:order-coffee', achievedAt: Date.UTC(2026, 10, 20) },
          { taskId: 'task:fr:buy-ticket', achievedAt: Date.UTC(2026, 10, 10) },
          { taskId: 'task:fr:order-coffee', achievedAt: Date.UTC(2026, 10, 3) },
          { taskId: 'task:fr:order-coffee', achievedAt: Date.UTC(2026, 11, 2) },
        ],
        seenVariations: { 'task:fr:order-coffee#': 1, 'task:fr:order-coffee#in-a-hurry': 2, 'task:fr:order-coffee#no-croissants': 3, 'task:fr:buy-ticket#': 4 },
      }),
      services: {
        content: {
          ...sample.content,
          tasks: async () =>
            [
              { id: 'task:fr:order-coffee', canDo: 'I can order a coffee and pay for it.' },
              { id: 'task:fr:buy-ticket', canDo: 'I can buy a train ticket.' },
            ] as never,
        },
      },
    });
    const canDo = await screen.findByRole('region', { name: 'What you can do' });
    await within(canDo).findByText('I can buy a train ticket.');
    const lines = within(canDo).getAllByRole('listitem').map((item) => item.textContent ?? '');
    // Two things, newest first by when each was FIRST reached.
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('I can buy a train ticket.');
    expect(lines[1]).toContain('I can order a coffee and pay for it.');
    expect(within(canDo).getAllByText('I can order a coffee and pay for it.')).toHaveLength(1);
  });

  it('lists can-do milestones from the tasks, the week against a forgiving goal, and the balance with its targets', async () => {
    const sample = makeServices();
    setup({
      state: (base) => ({
        ...base,
        canDo: [
          { taskId: 'task:fr:order-coffee', achievedAt: Date.UTC(2026, 10, 3) },
          { taskId: 'task:fr:buy-ticket', achievedAt: Date.UTC(2026, 11, 1) },
        ],
        week: { daysThisWeek: 2, goalDays: 5, days: [] },
        strands: { ...base.strands, target: { input: 0.2, output: 0.2, language: 0.4, fluency: 0.2 } },
      }),
      services: {
        content: {
          ...sample.content,
          tasks: async () =>
            [
              { id: 'task:fr:order-coffee', canDo: 'I can order a coffee and pay for it.' },
              { id: 'task:fr:buy-ticket', canDo: 'I can buy a train ticket.' },
            ] as never,
        },
      },
    });
    const canDo = await screen.findByRole('region', { name: 'What you can do' });
    await within(canDo).findByText('I can buy a train ticket.');
    expect(within(canDo).getAllByRole('listitem').map((item) => item.textContent)).toEqual([expect.stringContaining('I can buy a train ticket.'), expect.stringContaining('I can order a coffee and pay for it.')]);

    const week = screen.getByRole('region', { name: 'This week' });
    expect(within(week).getByText('2 of 5 days.')).toBeInTheDocument();
    expect(within(week).getByText(/nothing is lost: it simply starts again on Monday/)).toBeInTheDocument();

    const balance = screen.getByRole('region', { name: 'Balance over the last 7 days' });
    expect(within(balance).getByText(/For now the aim is tilted: input 20%, output 20%, study 40%, fluency 20%/)).toBeInTheDocument();
  });

  it('changes the weekly aim through the engine’s record helper', async () => {
    const { services } = setup();
    const week = await screen.findByRole('region', { name: 'This week' });
    fireEvent.click(within(week).getByRole('button', { name: 'Change the aim' }));
    fireEvent.click(within(week).getByRole('radio', { name: '3 days a week' }));
    await waitFor(async () => {
      const events = (await services.events.all(null)) as LearnEvent[];
      expect(events.some((event) => event.type === 'profile.set' && event.key === 'weeklyGoalDays' && event.value === 3)).toBe(true);
    });
  });

  it('shows words from the lens and lookups', async () => {
    const { services } = setup();
    await screen.findByRole('region', { name: 'Your words' });
    expect(screen.getByText(/Anything you look up in the dictionary or catch with the camera is kept here/)).toBeInTheDocument();
    await services.events.append([
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:tasse|noun', source: 'lens-object', snapshot: { text: 'tasse', en: 'cup' } },
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:quai|noun', source: 'lookup', snapshot: { text: 'quai', en: 'platform' } },
    ]);
    const words = screen.getByRole('region', { name: 'Your words' });
    expect(await within(words).findByText('tasse')).toBeInTheDocument();
    expect(within(words).getByText('cup')).toBeInTheDocument();
    expect(within(words).getByText('quai')).toHaveAttribute('lang', 'fr-FR');
  });

  it('explains how the score is worked out, in plain words', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'How is this worked out?' }));
    const sheet = await screen.findByRole('dialog', { name: 'How the score is worked out' });
    expect(within(sheet).getByText(/listening and speaking for 30% each and reading and writing for 20% each/)).toBeInTheDocument();
    expect(within(sheet).getByText(/Time spent, days in a row, or how many activities you finish/)).toBeInTheDocument();
    expect(within(sheet).getByText(/the estimate declines during a break/)).toBeInTheDocument();
  });
});

describe('progress — keeping a copy', () => {
  it('own-server hosting, signed out, with progress worth keeping: a gentle invitation to sign in', async () => {
    setup({ server: OWN_SERVER });
    expect(await screen.findByText('Keep this in step across your devices')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in or create an account' }));
    expect(await screen.findByRole('dialog', { name: 'Create an account' })).toBeInTheDocument();
  });

  it('own-server hosting, signed in: no invitation', async () => {
    const services = makeServices({ engine: engineReporting((base) => base), server: OWN_SERVER });
    await services.auth.signIn('ana@example.com', 'correct horse battery');
    renderScreen(<ProgressScreen />, { services, path: '/progress' });
    await screen.findByRole('region', { name: 'Fluency score' });
    await waitFor(() => expect(screen.queryByText('Keep this in step across your devices')).not.toBeInTheDocument());
  });

  it('app-only hosting: no account anywhere, the auth service is never called, and Export is pointed to quietly', async () => {
    const auth = makeServices().auth;
    const current = vi.spyOn(auth, 'current');
    const subscribe = vi.spyOn(auth, 'subscribe');
    setup({ server: APP_ONLY, services: { auth } });
    await screen.findByRole('region', { name: 'Fluency score' });
    expect(screen.queryByText(/account/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument();
    expect(screen.getByText(/All of this is stored on this device only/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Export a copy' })).toHaveAttribute('href', '/settings');
    expect(current).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });
});

describe('progress — with the real engine', () => {
  it('derives the whole screen from an event log, away stretches included', async () => {
    const engine = createEngine({ timeZone: 'UTC' });
    const lexicon = fakeLexicon('fr', 2500);
    const sample = makeServices();
    const services = makeServices({ engine, content: { ...sample.content, lexicon: async () => lexicon }, server: APP_ONLY });
    await services.events.append(buildSampleLog({ lang: 'fr', engine, lexicon, now: Date.now(), days: 90, idleDays: 12 }));
    renderScreen(<ProgressScreen />, { services, path: '/progress' });
    const hero = await screen.findByRole('region', { name: 'Fluency score' }, { timeout: 15_000 });
    expect(within(hero).getByRole('table', { name: 'Week by week' })).toBeInTheDocument();
    expect(within(hero).getAllByText('no study').length).toBeGreaterThan(0);
    expect(within(hero).getByTestId('away-overlay').querySelectorAll('[data-away-band]').length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByRole('region', { name: 'Your words' })).getAllByRole('listitem').length).toBeGreaterThan(3);
  }, 30_000);
});
