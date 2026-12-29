import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { A11yProvider, ToastProvider, useA11yStore } from '@/ui';
import { useLangStore } from './hooks';
import { createBoardLoader } from './features/models/board';
import { SAMPLE_BOARD } from './features/models/fixtures';
import { routes } from './router';
import { createSampleServices } from './sample/services';
import { ServicesProvider } from './services';

function renderAt(path: string, services = createSampleServices()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <A11yProvider>
      <ToastProvider>
        <ServicesProvider services={services}>
          <RouterProvider router={router} />
        </ServicesProvider>
      </ToastProvider>
    </A11yProvider>,
  );
  return router;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
  useLangStore.setState({ chosen: 'es' });
});
afterEach(cleanup);

describe('app shell', () => {
  it('has exactly four destinations, in both navigations, and marks the current one', async () => {
    renderAt('/learn');
    await screen.findByRole('heading', { level: 1, name: 'Learn' });
    const navs = screen.getAllByRole('navigation', { name: 'Primary' });
    expect(navs).toHaveLength(2); // side rail (wide) and tab bar (phones); CSS shows one
    for (const nav of navs) {
      const links = within(nav).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual(['Learn', 'Lens', 'Dictionary', 'Progress']);
      expect(within(nav).getByRole('link', { name: 'Learn' })).toHaveAttribute('aria-current', 'page');
    }
    expect(screen.getAllByRole('link', { name: /Account and settings/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeInTheDocument();
  });

  it('on app-only hosting the settings entry says nothing about accounts, and there is no account section', async () => {
    renderAt('/settings', createSampleServices({ ownServer: false }));
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    expect(screen.getAllByRole('link', { name: 'Settings — everything is kept on this device' }).length).toBeGreaterThan(0);
    expect(screen.getByText('On this device')).toBeInTheDocument();
    expect(screen.queryByText(/signed in/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Language', 'Model', 'Your data', 'Accessibility', 'About and privacy']);
  });

  it.each([
    ['/learn', 'Learn'],
    ['/lens', 'Lens'],
    ['/dictionary', 'Dictionary'],
    ['/progress', 'Progress'],
    ['/settings', 'Settings'],
    ['/connect', 'Connect a model'],
  ])('renders %s inside the shell with its title', async (path, title) => {
    renderAt(path);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(document.title).toContain(title);
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('renders the full-screen routes without the shell navigation', async () => {
    renderAt('/welcome');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('One continuous conversation');
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
    cleanup();
    renderAt('/connect/callback');
    // the sample hub has no pending sign-in, so the callback reports that calmly and offers a way back
    expect(await screen.findByText('The model was not connected')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to connecting a model' })).toHaveAttribute('href', '/connect');
    cleanup();
    renderAt('/nowhere');
    expect(await screen.findByText('There is nothing at this address')).toBeInTheDocument();
  });

  it('the model results are public: reachable before a language is chosen, with no model and no server, outside the shell', async () => {
    useLangStore.setState({ chosen: null });
    const services = { ...createSampleServices({ ownServer: false }), modelBoard: createBoardLoader(async () => ({ ok: true, json: async () => SAMPLE_BOARD })) };
    const router = renderAt('/models', services);
    expect(await screen.findByRole('heading', { level: 1, name: 'Model results' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/models'); // not sent to the welcome
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'All results' })).toBeInTheDocument();
    // From the welcome screen it is one tap, and there is a way back.
    cleanup();
    const fromWelcome = renderAt('/welcome', services);
    fireEvent.click(await screen.findByRole('link', { name: 'Model results' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Model results' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(fromWelcome.state.location.pathname).toBe('/welcome'));
  });

  it('sends first-time visitors to the welcome and everyone else to learning', async () => {
    useLangStore.setState({ chosen: null });
    const first = renderAt('/');
    await waitFor(() => expect(first.state.location.pathname).toBe('/welcome'));
    cleanup();
    useLangStore.setState({ chosen: 'zh' });
    const returning = renderAt('/');
    await waitFor(() => expect(returning.state.location.pathname).toBe('/learn'));
  });

  it('moves focus to the new screen on navigation', async () => {
    const router = renderAt('/learn');
    await screen.findByRole('heading', { level: 1, name: 'Learn' });
    await act(async () => {
      await router.navigate('/progress');
    });
    await screen.findByRole('heading', { level: 1, name: 'Progress' });
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('switches the learning language from the header and keeps it', async () => {
    renderAt('/learn');
    await screen.findByRole('heading', { level: 1, name: 'Learn' });
    fireEvent.click(screen.getAllByRole('button', { name: /change language/i })[0]!);
    const sheet = await screen.findByRole('dialog', { name: 'Which language?' });
    fireEvent.click(within(sheet).getByRole('radio', { name: /Arabic/ }));
    expect(useLangStore.getState().chosen).toBe('ar');
    expect(localStorage.getItem('continuo.lang.v1')).toBe('ar');
    // Arabic target text now renders right-to-left inside the left-to-right interface
    await waitFor(() => expect(document.querySelector('main p.tl')).toHaveAttribute('dir', 'rtl'));
  });

  it('settings holds only language, model, the learner’s data, the account, accessibility and about — and the controls work', async () => {
    renderAt('/settings');
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    // The sample services stand for a learner's own server, so the account section is present.
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Language', 'Model', 'Your data', 'Account', 'Accessibility', 'About and privacy']);
    fireEvent.click(screen.getByRole('radio', { name: '130 percent' }));
    expect(document.documentElement.style.getPropertyValue('--text-scale')).toBe('1.3');
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.click(screen.getByRole('switch', { name: 'Higher contrast' }));
    expect(document.documentElement.dataset.contrast).toBe('high');
    fireEvent.click(screen.getByRole('switch', { name: 'Always show romanisation' }));
    expect(useA11yStore.getState().prefs.alwaysRomanize).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Type instead of speaking' }));
    expect(useA11yStore.getState().prefs.noMic).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Slower' }));
    expect(useA11yStore.getState().prefs.speechRate).toBe(0.75);
  });

  it('the gallery mounts with every section', async () => {
    renderAt('/__gallery?lang=ar');
    expect(await screen.findByRole('heading', { level: 1, name: 'One continuous thread' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(expect.arrayContaining(['Foundations', 'Primitives', 'Language components', 'Patterns']));
  });
});
