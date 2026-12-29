import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { useA11yStore } from '@/ui';
import { useLangStore } from '../hooks';
import { createSampleServices } from '../sample/services';
import { ServicesProvider } from '../services';
import type { Services } from '../services';
import Learn from './Learn';

function show(services: Services, at = '/learn') {
  const router = createMemoryRouter(
    [
      { path: '/learn', Component: Learn },
      { path: '/welcome', element: <p>Welcome screen</p> },
      { path: '/progress', element: <p>Progress screen</p> },
      { path: '/connect', element: <p>Connect screen</p> },
    ],
    { initialEntries: [at] },
  );
  return render(
    <ServicesProvider services={services}>
      <RouterProvider router={router} />
    </ServicesProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
  useLangStore.setState({ chosen: 'fr' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The stream opens through several asynchronous steps (log, packs, a lazily loaded renderer). */
const SOON = { timeout: 5000 };

describe('/learn', () => {
  it('sends a learner who has not chosen a language to the welcome', async () => {
    useLangStore.setState({ chosen: null });
    show(createSampleServices());
    expect(await screen.findByText('Welcome screen', undefined, SOON)).toBeInTheDocument();
  });

  it('says plainly when the language’s packs are not on this device and the learner is offline', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const services = createSampleServices();
    let fail = true;
    const lexicon = services.content.lexicon;
    services.content = { ...services.content, lexicon: async (lang) => (fail ? Promise.reject(new Error('offline')) : lexicon(lang)) };
    show(services);
    expect(await screen.findByText('French is not on this device yet', undefined, SOON)).toBeInTheDocument();
    expect(screen.getByText(/You are offline/)).toBeInTheDocument();
    // Trying again once the packs can be read opens the stream.
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Today' }, SOON)).toBeInTheDocument();
  });

  it('opens straight into an activity, folds it into the thread when done, and offers a natural place to stop', async () => {
    const services = createSampleServices();
    show(services);

    // The fluency score sits at the top and leads to Progress.
    const chip = await screen.findByRole('link', { name: /^Fluency \d+, level .+\. See your progress$/ }, SOON);
    expect(chip).toHaveAttribute('href', '/progress');

    // The first activity is simply there — no "start lesson", no chapter.
    const stream = await screen.findByRole('list', { name: 'Today' }, SOON);
    expect(await within(stream).findByText('Balancing listening and reading', undefined, SOON)).toBeInTheDocument(); // the plan's reason, shown quietly
    fireEvent.click(await within(stream).findByRole('button', { name: 'Continue' }, SOON));

    // Folded into one line; nothing says "lesson complete".
    await waitFor(() => expect(within(stream).getByText('Done:')).toBeInTheDocument(), SOON);
    expect(document.body.textContent).not.toMatch(/lesson complete|well done|congratulations|streak|XP/i);
    expect(await services.events.all('fr')).toContainEqual(expect.objectContaining({ type: 'activity.completed', kind: 'story', completed: true }));

    // Keep going is the primary action; stopping is the quiet one.
    expect(await within(stream).findByRole('button', { name: 'Keep going' }, SOON)).toBeInTheDocument();
    expect(within(stream).getByRole('group', { name: 'Time for this sitting' })).toBeInTheDocument();
    fireEvent.click(within(stream).getByRole('button', { name: 'Stop here' }));
    expect(await within(stream).findByText('A good place to stop.', undefined, SOON)).toBeInTheDocument();
    expect(within(stream).getByText(/Today: 1 activity/)).toBeInTheDocument();

    fireEvent.click(within(stream).getByRole('button', { name: 'Pick up the thread' }));
    // The next plan is a different kind of thing: the stream moves on.
    expect(await within(stream).findByText('12 words are due', undefined, SOON)).toBeInTheDocument();
  });

  it('says once, without nagging, what a model would add — and stays quiet after "Not now"', async () => {
    show(createSampleServices());
    await screen.findByRole('link', { name: /See your progress/ }, SOON); // the learner's state has loaded
    const stream = await screen.findByRole('list', { name: 'Today' }, SOON);
    // Not while an activity is in front of the learner.
    expect(within(stream).queryByText('With a model of your own')).toBeNull();
    fireEvent.click(await within(stream).findByRole('button', { name: 'Continue' }, SOON));
    const note = await within(stream).findByText(/Stories written for the words you know/, undefined, SOON);
    expect(note).toBeInTheDocument();
    expect(within(stream).getByRole('link', { name: 'Connect a model' })).toHaveAttribute('href', '/connect');
    fireEvent.click(within(stream).getByRole('button', { name: 'Not now' }));
    expect(within(stream).queryByText(/Stories written for the words you know/)).toBeNull();
  });
});
