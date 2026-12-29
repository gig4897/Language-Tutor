import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine, params } from '@/engine';
import type { LearnEvent } from '@/contracts';
import { useLangStore } from '../../hooks';
import { APP_ONLY, createFakeHub, fakeLexicon, makeServices, OWN_SERVER, renderScreen, resetDevice } from '../settings/testing';
import { Onboarding } from './Onboarding';
import { wordNearRank } from './PlacementProbe';

const lexicon = fakeLexicon('fr');

function setup(overrides: Parameters<typeof makeServices>[0] = {}) {
  const sample = makeServices();
  const services = makeServices({
    engine: createEngine({ timeZone: 'UTC' }),
    content: { ...sample.content, lexicon: async () => lexicon },
    models: createFakeHub(),
    server: APP_ONLY,
    ...overrides,
  });
  const view = renderScreen(<Onboarding />, { services, path: '/welcome' });
  const log = async (): Promise<LearnEvent[]> => [...(await services.events.all('fr'))];
  return { ...view, services, log };
}

const profileSets = (events: LearnEvent[]) => events.filter((event): event is Extract<LearnEvent, { type: 'profile.set' }> => event.type === 'profile.set').map((event) => [event.key, event.value, event.lang]);
const placement = (events: LearnEvent[]) => events.filter((event): event is Extract<LearnEvent, { type: 'ability.evidence' }> => event.type === 'ability.evidence' && event.origin === 'placement');

async function chooseFrenchAndContinue() {
  fireEvent.click(await screen.findByRole('radio', { name: /French/ }));
  // the variety that is taught is stated before the learner commits
  expect(screen.getByText(/Metropolitan French, with Québec and African French featured in cultural content/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Begin with French' }));
  await screen.findByRole('heading', { level: 1, name: 'Why are you learning French?' });
}

beforeEach(() => resetDevice(null));
afterEach(cleanup);

describe('onboarding', () => {
  it('the first screen links to the model results, before anything has been chosen — and only the first', async () => {
    setup();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Model results' })).toHaveAttribute('href', '/models');
    // Once the questions have begun, leaving would lose the answers: the link is not offered there.
    await chooseFrenchAndContinue();
    expect(screen.queryByRole('link', { name: 'Model results' })).not.toBeInTheDocument();
  });

  it('a brand-new learner: language, why, interests, goal, starting point → events, then straight on', async () => {
    const { log } = setup();
    expect(screen.getByRole('button', { name: 'Begin' })).toHaveAttribute('aria-disabled', 'true');
    await chooseFrenchAndContinue();
    expect(useLangStore.getState().chosen).toBeNull(); // nothing is committed until the questions are answered

    fireEvent.click(within(screen.getByRole('group', { name: 'Starters' })).getByRole('button', { name: 'Family' }));
    expect(screen.getByRole('textbox', { name: 'Why French' })).toHaveValue('To talk with family in French');
    fireEvent.click(screen.getByRole('button', { name: 'Food and cooking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Music' }));
    expect(screen.getByRole('radio', { name: '5 days a week' })).toBeChecked(); // the default aim
    fireEvent.click(screen.getByRole('radio', { name: '4 days a week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await screen.findByRole('heading', { level: 1, name: 'Where are you starting?' });
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('radio', { name: /Brand new/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // the model step never blocks: it explains both sides and offers "Not now"
    await screen.findByRole('heading', { level: 1, name: /Bring a tutor/ });
    expect(screen.getByText(/Reviews, script and sound practice, the dictionary and your progress/)).toBeInTheDocument();
    expect(screen.getByText(/Stories written for your level, conversations, feedback/)).toBeInTheDocument();

    const events = await log();
    expect(useLangStore.getState().chosen).toBe('fr');
    expect(profileSets(events)).toEqual(
      expect.arrayContaining([
        ['activeLang', 'fr', null],
        ['reason', 'To talk with family in French', null],
        ['interests', ['food', 'music'], null],
        ['weeklyGoalDays', 4, null],
        ['startedLevel', 'new', 'fr'],
      ]),
    );
    expect(placement(events).length).toBeGreaterThan(0);
    expect(placement(events).every((event) => event.b === 0)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(await screen.findByTestId('landing')).toHaveAttribute('data-path', '/learn');
  });

  it('“I know some”: a short adaptive probe places the learner, and can be stopped at any point', async () => {
    const { log } = setup();
    await chooseFrenchAndContinue();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' })); // the why question can be skipped
    fireEvent.click(await screen.findByRole('radio', { name: /I know some/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Place me' }));

    await screen.findByText('Do you know what it means?');
    expect(screen.getByText(/This is not a test/)).toBeInTheDocument();
    const asked: number[] = [];
    const shown = () => Number(document.querySelector('p.tl')!.textContent!.slice(1));
    for (const known of [true, true, true, false, true]) {
      asked.push(shown());
      fireEvent.click(screen.getByRole('button', { name: known ? 'I know it' : 'Not yet' }));
    }
    // it adapts: harder after "I know it", easier after "Not yet"
    expect(asked[1]).toBeGreaterThan(asked[0]!);
    expect(asked[2]).toBeGreaterThan(asked[1]!);
    expect(asked[4]).toBeLessThan(asked[3]!);
    expect(new Set(asked).size).toBe(asked.length);
    expect(screen.getByText(`Word 6 of at most ${params.PLACEMENT_PROBE_ITEMS}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'That’s enough — place me' }));

    await screen.findByText(/You are placed/);
    const events = await log();
    expect(profileSets(events)).toEqual(expect.arrayContaining([['startedLevel', 'A1', 'fr']]));
    // the probe moved the placement well above "working towards A1"
    const reading = placement(events).find((event) => event.skill === 'reading')!;
    expect(reading.b).toBeGreaterThan(0.9);
    // no reason was given, so none is written
    expect(profileSets(events).some(([key]) => key === 'reason')).toBe(false);
  });

  it('asks a dozen words at most', async () => {
    setup();
    await chooseFrenchAndContinue();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('radio', { name: /I know some/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Place me' }));
    await screen.findByText('Do you know what it means?');
    let answered = 0;
    while (screen.queryByRole('button', { name: 'I know it' }) && answered < 30) {
      fireEvent.click(screen.getByRole('button', { name: answered % 2 ? 'Not yet' : 'I know it' }));
      answered += 1;
    }
    expect(answered).toBe(params.PLACEMENT_PROBE_ITEMS);
    expect(answered).toBeLessThanOrEqual(12);
    await screen.findByText(/You are placed/);
  });

  it('knowing none of the first few words is treated as starting fresh, kindly', async () => {
    const { log } = setup();
    await chooseFrenchAndContinue();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('radio', { name: /I know some/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Place me' }));
    await screen.findByText('Do you know what it means?');
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Not yet' }));
    await screen.findByText(/You will start near the beginning/);
    expect(profileSets(await log())).toEqual(expect.arrayContaining([['startedLevel', 'new', 'fr']]));
  });

  it('“Connect a model” leads to the connect screen and remembers it came from here', async () => {
    setup();
    await chooseFrenchAndContinue();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Brand new/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Connect a model' }));
    const landing = await screen.findByTestId('landing');
    expect(landing).toHaveAttribute('data-path', '/connect');
    expect(landing).toHaveAttribute('data-state', JSON.stringify({ from: 'welcome' }));
  });

  it('with a model already connected, the last step simply starts', async () => {
    const models = createFakeHub();
    models.seed({ id: 'c1', label: 'gemma3:4b on this computer' });
    setup({ models });
    await chooseFrenchAndContinue();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Brand new/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { level: 1, name: 'Your tutor is ready' });
    expect(screen.getByText('gemma3:4b on this computer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect a model' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start learning' }));
    expect(await screen.findByTestId('landing')).toHaveAttribute('data-path', '/learn');
  });

  it('a language that already has a history is not placed again, and earlier answers are offered back', async () => {
    const sample = makeServices();
    await sample.events.append([
      { type: 'profile.set', lang: null, key: 'reason', value: 'For my in-laws' },
      { type: 'profile.set', lang: null, key: 'weeklyGoalDays', value: 6 },
      { type: 'item.introduced', lang: 'fr', itemId: 'lex:fr:w10|noun', source: 'story' },
    ]);
    const { log } = setup({ events: sample.events });
    await chooseFrenchAndContinue();
    expect(screen.getByRole('textbox', { name: 'Why French' })).toHaveValue('For my in-laws');
    expect(screen.getByRole('radio', { name: '6 days a week' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    // no "where are you starting" for a language already under way
    await screen.findByRole('heading', { level: 1, name: /Bring a tutor/ });
    expect(placement(await log())).toHaveLength(0);
    expect(profileSets(await log()).some(([key]) => key === 'startedLevel')).toBe(false);
  });

  it('goes back a step without losing answers', async () => {
    setup();
    await chooseFrenchAndContinue();
    fireEvent.change(screen.getByRole('textbox', { name: 'Why French' }), { target: { value: 'For my daughter-in-law' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { level: 1, name: 'Where are you starting?' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('textbox', { name: 'Why French' })).toHaveValue('For my daughter-in-law');
  });

  it('app-only hosting: no account anywhere; someone moving devices can import instead', async () => {
    const auth = makeServices().auth;
    const current = vi.spyOn(auth, 'current');
    const importAll = vi.fn(async () => ({ added: 3, total: 3 }));
    const { services } = setup({ server: APP_ONLY, auth, portability: { exportAll: vi.fn(), importAll, eraseDevice: vi.fn() } });
    await screen.findByRole('radio', { name: /French/ });
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import your data' })).toBeInTheDocument();
    expect(current).not.toHaveBeenCalled();

    // the file brings a language with it: the learner lands straight in the app
    importAll.mockImplementationOnce(async () => {
      await services.events.append([{ type: 'profile.set', lang: null, key: 'activeLang', value: 'pt' }]);
      return { added: 1, total: 1 };
    });
    fireEvent.change(screen.getByTestId('welcome-import'), { target: { files: [new File(['{}'], 'export.json', { type: 'application/json' })] } });
    await waitFor(() => expect(screen.getByTestId('landing')).toHaveAttribute('data-path', '/learn'));
    expect(useLangStore.getState().chosen).toBe('pt');
  });

  it('app-only hosting: a file that cannot be imported is explained and changes nothing', async () => {
    setup({ portability: { exportAll: vi.fn(), importAll: vi.fn().mockRejectedValue(new Error('This is not a Continuo export')), eraseDevice: vi.fn() } });
    await screen.findByRole('radio', { name: /French/ });
    fireEvent.change(screen.getByTestId('welcome-import'), { target: { files: [new File(['x'], 'holiday.jpg')] } });
    expect(await screen.findByText(/This is not a Continuo export\. Nothing was changed/)).toBeInTheDocument();
    expect(useLangStore.getState().chosen).toBeNull();
  });

  it('own-server hosting: a returning learner signs in and their language arrives with the account', async () => {
    const { services } = setup({ server: OWN_SERVER });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const sheet = await screen.findByRole('dialog', { name: 'Sign in' });
    fireEvent.change(within(sheet).getByLabelText('Email'), { target: { value: 'ana@example.com' } });
    fireEvent.change(within(sheet).getByLabelText('Password'), { target: { value: 'correct horse battery' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Sign in' }));
    await screen.findByText(/Signed in\. If you have learned here before/);
    // the account's events arrive from the server
    await services.events.append([{ type: 'profile.set', lang: null, key: 'activeLang', value: 'hi' }]);
    await waitFor(() => expect(screen.getByTestId('landing')).toHaveAttribute('data-path', '/learn'));
    expect(useLangStore.getState().chosen).toBe('hi');
  });
});

describe('wordNearRank', () => {
  it('finds a real word near the rank, prefers content words, and never repeats one', () => {
    const words = [
      { id: 'a', lemma: 'de', pos: 'prep', rank: 100, b: 1, glosses: ['of'] },
      { id: 'b', lemma: 'chien', pos: 'noun', rank: 104, b: 1, glosses: ['dog'] },
      { id: 'c', lemma: 'chat', pos: 'noun', rank: 140, b: 1, glosses: ['cat'] },
    ] as Parameters<typeof wordNearRank>[0];
    expect(wordNearRank(words, 100, new Set())?.id).toBe('b');
    expect(wordNearRank(words, 100, new Set(['b']))?.id).toBe('a');
    expect(wordNearRank(words, 100, new Set(['a', 'b', 'c']))).toBeNull();
    // however frequent, a vulgar or slang word is never the one shown
    const rude = [{ id: 'x', lemma: 'zut', pos: 'verb', rank: 100, b: 1, glosses: ['damn'], tags: ['slang', 'vulgar'] }, ...words] as Parameters<typeof wordNearRank>[0];
    expect(wordNearRank(rude, 100, new Set())?.id).toBe('b');
  });
});
