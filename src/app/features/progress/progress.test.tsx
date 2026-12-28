import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '@/engine';
import type { FluencyPoint, LearnerState, LearnEvent } from '@/contracts';
import { APP_ONLY, engineReporting, fakeLexicon, makeServices, OWN_SERVER, renderScreen, resetDevice } from '../settings/testing';
import { buildSampleLog } from './fixtures';
import { ProgressScreen } from './ProgressScreen';

const DAY = 86_400_000;

/**
 * 100 days as the engine reports them: a rise; three weeks not measured, the estimate standing
 * still; a measured dip over the first three days back; a recovery; and 16 days not measured at
 * the end (or, with `days`, a history that stops earlier).
 */
function setbackHistory(days = 100): FluencyPoint[] {
  const start = Math.floor(Date.now() / DAY) * DAY - (days - 1) * DAY;
  let carried = 100;
  return Array.from({ length: days }, (_, i) => {
    const measured = !((i >= 40 && i < 61) || i >= 84);
    const score = !measured ? carried : i < 40 ? 100 + i * 1.2 : i < 64 ? 146.8 - (i - 60) * 4 : 131 + (i - 63) * 1.6;
    carried = score;
    const half = measured ? 12 : 22;
    return { day: new Date(start + i * DAY).toISOString().slice(0, 10), score, lo: score - half, hi: score + half, studyMs: measured ? 1_500_000 : 0, measured };
  });
}

function withSetbacks(base: LearnerState, days = 100): LearnerState {
  const history = setbackHistory(days);
  const last = history.at(-1)!;
  const lastScored = history.findLast((point) => point.measured)!;
  const at = Date.parse(`${lastScored.day}T12:00:00Z`);
  return {
    ...base,
    fluency: { ...base.fluency, history, score: last.score, lo: last.lo, hi: last.hi, peak: Math.max(...history.map((point) => point.score)), cefr: 'A1', levelProgress: 0.63, lastStudiedAt: at, lastMeasuredAt: at },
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
    expect(within(hero).getByText(/It moves when you are scored — up or down with your answers\. Never with time, spent or away\./)).toBeInTheDocument();
    // Scored today: nothing to say about measurement.
    expect(within(hero).queryByText(/Not measured for|Back since|starting estimate/)).not.toBeInTheDocument();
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

  it('prints one number, with the right word, when the range to the next level is a single hour count', async () => {
    setup({ state: (base) => ({ ...base, fluency: { ...base.fluency, hoursToNext: { lo: 1, hi: 1 } } }) });
    const numbers = await screen.findByRole('region', { name: 'In numbers' });
    expect(within(numbers).getByText('Study hour to A2')).toBeInTheDocument();
    expect(within(numbers).getByText('about 1')).toBeInTheDocument();
    expect(within(numbers).getAllByText('an estimate, from your own recent pace.').length).toBeGreaterThan(0);
    expect(screen.getByText(/At your recent pace, A2 is about 1 study hour away\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/(^|\D)1–1(\D|$)|about 1 study hours|a range, from/);
    cleanup();

    setup({ state: (base) => ({ ...base, fluency: { ...base.fluency, hoursToNext: { lo: 12, hi: 12 }, lo: 180, hi: 180 } }) });
    const again = await screen.findByRole('region', { name: 'In numbers' });
    expect(within(again).getByText('Study hours to A2')).toBeInTheDocument();
    expect(within(again).getByText('about 12')).toBeInTheDocument();
    expect(screen.getByText(/At your recent pace, A2 is about 12 study hours away\./)).toBeInTheDocument();
    // The score's own range, when it is a single number, is printed as one too.
    const hero = screen.getByRole('region', { name: 'Fluency score' });
    expect(within(hero).getByText('likely 180')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/12–12|180–180/);
  });

  it('says “not enough data yet” rather than inventing hours to the next level', async () => {
    setup({ state: (base) => ({ ...base, fluency: { ...base.fluency, hoursToNext: null } }) });
    expect((await screen.findAllByText(/not enough data yet/i)).length).toBeGreaterThan(0);
  });

  it('a stretch without study reads as not measured — the score where the answers left it — never as a loss', async () => {
    setup({ state: withSetbacks });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    // 16 days since the last answer: the number is the one from that day, to the point.
    expect(hero.querySelector('.numeral')).toHaveTextContent('163');
    expect(
      within(hero).getByText('Not measured for 2 weeks. The score is where your answers left it; only the range around it has widened, because nothing has checked it lately. It tightens as you answer again.'),
    ).toBeInTheDocument();
    expect(within(hero).getByText(/This is the highest it has been/)).toBeInTheDocument();
    // unmeasured stretches are drawn as such on the chart: shaded, the thread dotted, the end left open
    expect(within(hero).getByTestId('unmeasured-overlay').querySelectorAll('[data-unmeasured-band]').length).toBe(2);
    expect(hero.querySelector('path[data-carried]')).not.toBeNull();
    expect(hero.querySelector('[data-end-carried]')).not.toBeNull();
    expect(within(hero).getByText('not measured: carried forward')).toBeInTheDocument();
    expect(within(hero).getByRole('img', { name: /stayed where your answers had left it/ })).toBeInTheDocument();
    // and the same story is readable as a list, week by week
    const table = within(hero).getByRole('table', { name: 'Week by week' });
    expect(within(hero).getByText(/It moves only when you are scored: a week without study is not measured, and a fall comes from your answers\./)).toBeInTheDocument();
    fireEvent.click(within(hero).getByRole('button', { name: /Show all \d+ weeks/ }));
    const rows = within(table).getAllByRole('row').slice(1);
    const text = rows.map((row) => row.textContent ?? '');
    // a week without study: "not measured", and not "down"
    const idle = text.filter((row) => /no study/.test(row));
    expect(idle.length).toBeGreaterThanOrEqual(3);
    for (const row of idle) {
      expect(row).toMatch(/not measured/);
      expect(row).not.toMatch(/down|up \d/);
    }
    expect(table.querySelectorAll('td[data-unmeasured]').length).toBe(idle.length);
    // the week they came back and were scored lower: a fall, labelled as coming from their answers
    const fall = text.filter((row) => /down \d+/.test(row));
    expect(fall).toHaveLength(1);
    expect(fall[0]).toMatch(/down \d+from your answers/);
    expect(fall[0]).toMatch(/\d days?$/);
    expect(text.some((row) => /up \d+/.test(row) && /\d days?/.test(row))).toBe(true);
    expect(text[0]).toMatch(/^This week/);
    expect(document.body.textContent).not.toMatch(/streak|lost your|falling behind|don’t give up/i);
    expect(hero.textContent).not.toMatch(/slipp|lost|declin|forgot|time away/i);
  });

  it('a drop after coming back is said to come from the learner’s answers', async () => {
    // The same history, read three days after the return: 21 days not measured, then scored lower.
    setup({ state: (base) => withSetbacks(base, 64) });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    expect(hero.querySelector('.numeral')).toHaveTextContent('135');
    expect(within(hero).getByText(/^Back since .+, after 21 days not measured\. Your answers since then have put the score 12 points lower than where you left it\. That comes from what you answered, not from the time away\.$/)).toBeInTheDocument();
    expect(within(hero).getByText(/Highest so far: 147/)).toBeInTheDocument();
    expect(within(hero).getByRole('img', { name: /Back on .+, your answers put it 4 lower\./ })).toBeInTheDocument();
    expect(hero.querySelector('[data-end-carried]')).toBeNull(); // scored today: the thread ends on a solid point
    expect(hero.textContent).not.toMatch(/slipp|lost|declin|forgot/i);
  });

  it('a learner who placed themselves and has not been scored yet is told it is a starting estimate', async () => {
    setup({
      state: (base) => {
        const history = base.fluency.history.slice(-3).map((point) => ({ ...point, score: 265, lo: 215, hi: 315, studyMs: 0, measured: false }));
        return { ...base, fluency: { ...base.fluency, history, score: 265, lo: 215, hi: 315, peak: 265, cefr: 'A2', levelProgress: 0.65, lastStudiedAt: undefined, lastMeasuredAt: undefined } };
      },
    });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    expect(within(hero).getByText('This is a starting estimate, from what you told us. Your first answers will check it, and move it if they disagree.')).toBeInTheDocument();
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

  it('falls back gracefully when the history says neither whether there was study nor whether the day was measured', async () => {
    // Older data: neither studyMs nor measured on any day, and no time of the last measurement.
    setup({
      state: (base) => ({
        ...base,
        fluency: { ...base.fluency, lastMeasuredAt: undefined, lastStudiedAt: undefined, history: base.fluency.history.map(({ studyMs: _studyMs, measured: _measured, ...point }) => point) },
      }),
    });
    const hero = await screen.findByRole('region', { name: 'Fluency score' });
    expect(within(hero).queryByTestId('unmeasured-overlay')).not.toBeInTheDocument();
    expect(hero.querySelector('path[data-carried]')).toBeNull();
    expect(within(hero).queryByText('not measured: carried forward')).not.toBeInTheDocument();
    expect(within(hero).queryByText(/Not measured for|Back since|starting estimate/)).not.toBeInTheDocument();
    expect(within(within(hero).getByRole('table')).queryByRole('columnheader', { name: 'Studied' })).not.toBeInTheDocument();
    expect(within(hero).queryByText('not measured')).not.toBeInTheDocument();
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
    expect(within(sheet).getByText(/Being scored while you learn, and nothing else/)).toBeInTheDocument();
    expect(within(sheet).getByText(/There are no set exams\./)).toBeInTheDocument();
    expect(within(sheet).getByText(/Not time spent, days in a row or how many activities you finish — and not time away: the score never falls because the calendar moved on\./)).toBeInTheDocument();
    expect(within(sheet).getByText(/Each word counts once/)).toBeInTheDocument();
    expect(within(sheet).getByText(/the score stays exactly where your answers left it/)).toBeInTheDocument();
    expect(within(sheet).getByText(/the score falls then — by what you actually show, not by a guess/)).toBeInTheDocument();
    expect(sheet.textContent).not.toMatch(/declines during|check-in|every five hours|slips when/i);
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
  it('derives the whole screen from an event log: stretches without study are flat and unmeasured, and the return is measured', async () => {
    const engine = createEngine({ timeZone: 'UTC' });
    const lexicon = fakeLexicon('fr', 2500);
    const sample = makeServices();
    const services = makeServices({ engine, content: { ...sample.content, lexicon: async () => lexicon }, server: APP_ONLY });
    await services.events.append(buildSampleLog({ lang: 'fr', engine, lexicon, now: Date.now(), days: 90, idleDays: 12 }));
    renderScreen(<ProgressScreen />, { services, path: '/progress' });
    const hero = await screen.findByRole('region', { name: 'Fluency score' }, { timeout: 15_000 });
    expect(within(hero).getByRole('table', { name: 'Week by week' })).toBeInTheDocument();
    expect(within(hero).getAllByText('no study').length).toBeGreaterThan(0);
    expect(within(hero).getAllByText('not measured').length).toBeGreaterThan(0);
    expect(within(hero).getByTestId('unmeasured-overlay').querySelectorAll('[data-unmeasured-band]').length).toBeGreaterThanOrEqual(2);
    // 12 days since the last answer: not measured, and nothing is said to have been lost.
    expect(within(hero).getByText(/^Not measured for 1[23] days\. The score is where your answers left it/)).toBeInTheDocument();
    expect(hero.textContent).not.toMatch(/slipp|lost|declin/i);
    // The engine's own history: every day without scoring repeats the day before, to the digit.
    const state = engine.reduce('fr', (await services.events.all('fr')) as LearnEvent[], lexicon, Date.now());
    const { history } = state.fluency;
    const idle = history.filter((point, i) => i > 0 && !point.measured);
    expect(idle.length).toBeGreaterThan(30);
    for (const point of idle) expect(point.score).toBe(history[history.indexOf(point) - 1]!.score);
    expect(history.at(-1)!.score).toBe(history.at(-13)!.score);
    expect(within(screen.getByRole('region', { name: 'Your words' })).getAllByRole('listitem').length).toBeGreaterThan(3);
  }, 30_000);
});
