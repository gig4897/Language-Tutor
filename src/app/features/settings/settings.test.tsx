import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '@/engine';
import type { DataPortability, LearnEvent } from '@/contracts';
import { useA11yStore } from '@/ui';
import { BRAND } from '../../brand';
import { useLangStore } from '../../hooks';
import Settings from '../../routes/Settings';
import { DataSection, exportFilename } from './DataSection';
import { APP_ONLY, createFakeHub, makeServices, OWN_SERVER, renderScreen, resetDevice } from './testing';

function portability(overrides: Partial<DataPortability> = {}): DataPortability & { exportAll: ReturnType<typeof vi.fn>; importAll: ReturnType<typeof vi.fn>; eraseDevice: ReturnType<typeof vi.fn> } {
  return {
    exportAll: vi.fn(async () => new Blob(['{"format":"continuo-export"}'], { type: 'application/json' })),
    importAll: vi.fn(async () => ({ added: 12, total: 40 })),
    eraseDevice: vi.fn(async () => {}),
    ...overrides,
  } as never;
}

const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
const profileEvents = async (services: ReturnType<typeof makeServices>) =>
  ((await services.events.all(null)) as LearnEvent[]).filter((event): event is Extract<LearnEvent, { type: 'profile.set' }> => event.type === 'profile.set');

beforeEach(() => {
  resetDevice('fr');
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

describe('settings — app-only hosting (no server, no accounts)', () => {
  function setup(data = portability()) {
    const sample = makeServices();
    const auth = { ...sample.auth, current: vi.fn(sample.auth.current), subscribe: vi.fn(sample.auth.subscribe), signOut: vi.fn(sample.auth.signOut) };
    const sync = { ...sample.sync, status: vi.fn(sample.sync.status), subscribe: vi.fn(sample.sync.subscribe), syncNow: vi.fn(sample.sync.syncNow) };
    const services = makeServices({ server: APP_ONLY, auth, sync, portability: data, models: createFakeHub() });
    const view = renderScreen(<Settings />, { services, path: '/settings' });
    return { ...view, services, auth, sync, data };
  }

  it('holds language, model, your data and accessibility — and no account or sync affordance at all', async () => {
    const { auth, sync } = setup();
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    expect(headings()).toEqual(['Language', 'Model', 'Your data', 'Accessibility', 'About and privacy']);
    expect(screen.getByText('Everything you learn is stored on this device only. Nobody else has it.')).toBeInTheDocument();
    for (const gone of [/sign in/i, /sign out/i, /create an account/i, /sync now/i, /delete account/i]) expect(screen.queryByRole('button', { name: gone })).not.toBeInTheDocument();
    expect(screen.queryByText(/guest/i)).not.toBeInTheDocument();
    // the services behind accounts are never touched
    for (const spy of [auth.current, auth.subscribe, sync.status, sync.subscribe]) expect(spy).not.toHaveBeenCalled();
  });

  it('explains how to use it on all your devices: your own server, or export and import by hand', async () => {
    setup();
    const explainer = (await screen.findByRole('heading', { level: 3, name: 'Use it on all your devices' })).parentElement!;
    expect(within(explainer).getByText(/This project runs no service and keeps nobody’s data/)).toBeInTheDocument();
    expect(within(explainer).getByText(/all from one address\s+you reach over Tailscale/)).toBeInTheDocument();
    expect(within(explainer).getByRole('link', { name: /Read the self-hosting guide/ })).toHaveAttribute('href', BRAND.selfHostingGuideUrl);
    expect(within(explainer).getByText(/export on one device, import on the other/)).toBeInTheDocument();
  });

  it('exports everything as one JSON file', async () => {
    const { data } = setup();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(data.exportAll).toHaveBeenCalledTimes(1);
    const link = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(link.download).toBe(exportFilename());
    expect(link.download).toMatch(/^continuo-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect(await screen.findByText('Export saved')).toBeInTheDocument();
  });

  it('an export that fails is reported calmly and changes nothing', async () => {
    setup(portability({ exportAll: vi.fn().mockRejectedValue(new Error('Export is not available yet.')) }));
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    expect(await screen.findByText('The export was not made')).toBeInTheDocument();
    expect(screen.getByText('Export is not available yet. Nothing on this device was changed.')).toBeInTheDocument();
  });

  it('imports a file by merging it in, and says what was added', async () => {
    const { data } = setup();
    const file = new File(['{}'], 'continuo-export.json', { type: 'application/json' });
    fireEvent.change(await screen.findByTestId('import-file'), { target: { files: [file] } });
    await waitFor(() => expect(data.importAll).toHaveBeenCalledWith(file));
    expect(await screen.findByText('Import finished')).toBeInTheDocument();
    expect(screen.getByText('12 entries added from a file of 40. What was already here is untouched.')).toBeInTheDocument();
  });

  it('importing the same file again is harmless, and a bad file is refused with the reason', async () => {
    const { data } = setup(portability({ importAll: vi.fn().mockResolvedValueOnce({ added: 0, total: 40 }).mockRejectedValueOnce(new Error('This file is not an export from this app')) }));
    const input = await screen.findByTestId('import-file');
    fireEvent.change(input, { target: { files: [new File(['{}'], 'a.json')] } });
    expect(await screen.findByText('Nothing new in that file')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [new File(['x'], 'b.json')] } });
    expect(await screen.findByText('That file could not be imported')).toBeInTheDocument();
    expect(screen.getByText('This file is not an export from this app. Nothing on this device was changed. Choose a file made by Export.')).toBeInTheDocument();
    expect(data.importAll).toHaveBeenCalledTimes(2);
  });

  it('an imported file brings its language and preferences with it', async () => {
    const data = portability();
    const { services } = setup(data);
    data.importAll.mockImplementationOnce(async () => {
      await services.events.append([{ type: 'profile.set', lang: null, key: 'activeLang', value: 'zh', ts: Date.now() + 10 }]);
      return { added: 1, total: 1 };
    });
    fireEvent.change(await screen.findByTestId('import-file'), { target: { files: [new File(['{}'], 'a.json')] } });
    await waitFor(() => expect(useLangStore.getState().chosen).toBe('zh'));
  });

  it('erasing this device is confirmed, clearly irreversible, and offers an export first', async () => {
    const data = portability();
    const onErased = vi.fn();
    const services = makeServices({ server: APP_ONLY, portability: data });
    renderScreen(<DataSection onErased={onErased} />, { services, path: '/settings' });
    fireEvent.click(await screen.findByRole('button', { name: 'Erase' }));
    const dialog = await screen.findByRole('dialog', { name: 'Erase everything on this device?' });
    expect(within(dialog).getByText(/This cannot be undone/)).toBeInTheDocument();
    expect(within(dialog).getByText(/There is no other copy unless you have exported one\. Once erased, your progress is gone for good\./)).toBeInTheDocument();
    expect(within(dialog).getByText('Model connections and their keys')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Export a copy first' })).toBeInTheDocument();
    expect(data.eraseDevice).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep everything' }));
    expect(data.eraseDevice).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Erase' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Erase everything on this device?' })).getByRole('button', { name: 'Erase this device' }));
    await waitFor(() => expect(onErased).toHaveBeenCalledTimes(1));
    expect(data.eraseDevice).toHaveBeenCalledTimes(1);
    expect(useLangStore.getState().chosen).toBeNull();
  });

  it('an erase that fails says so and does not pretend otherwise', async () => {
    const onErased = vi.fn();
    renderScreen(<DataSection onErased={onErased} />, { services: makeServices({ server: APP_ONLY, portability: portability({ eraseDevice: vi.fn().mockRejectedValue(new Error('Erase is not available yet.')) }) }), path: '/settings' });
    fireEvent.click(await screen.findByRole('button', { name: 'Erase' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Erase this device' }));
    expect(await screen.findByText('Not erased')).toBeInTheDocument();
    expect(screen.getByText('Erase is not available yet. This device was not fully erased; try again.')).toBeInTheDocument();
    expect(onErased).not.toHaveBeenCalled();
    expect(useLangStore.getState().chosen).toBe('fr');
  });
});

describe('settings — own-server hosting', () => {
  it('has the account, and the same “Your data” actions beside it', async () => {
    renderScreen(<Settings />, { services: makeServices({ server: OWN_SERVER, portability: portability() }), path: '/settings' });
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    expect(headings()).toEqual(['Language', 'Model', 'Your data', 'Account', 'Accessibility', 'About and privacy']);
    expect(await screen.findByText('You are using the app as a guest')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Your data' })).toBeInTheDocument();
    expect(screen.getByText(/stored on this device only, until you sign in to this server/)).toBeInTheDocument();
    for (const action of ['Export', 'Import', 'Erase']) expect(screen.getByRole('button', { name: action })).toBeInTheDocument();
    expect(screen.queryByText('Use it on all your devices')).not.toBeInTheDocument();
  });

  it('erasing a signed-in device signs it out first, so it does not quietly fill up again', async () => {
    const data = portability();
    const services = makeServices({ server: OWN_SERVER, portability: data });
    await services.auth.signIn('ana@example.com', 'correct horse battery');
    const signOut = vi.spyOn(services.auth, 'signOut');
    const onErased = vi.fn();
    renderScreen(<DataSection onErased={onErased} />, { services, path: '/settings' });
    expect(await screen.findByText(/stored on this device and on this server/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Erase' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/You will be signed out\. What has been synced stays on your server/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erase this device' }));
    await waitFor(() => expect(onErased).toHaveBeenCalled());
    expect(signOut.mock.invocationCallOrder[0]!).toBeLessThan(data.eraseDevice.mock.invocationCallOrder[0]!);
  });
});

describe('settings — language, model, accessibility, about', () => {
  it('shows the variety taught and writes a language change to the synced profile', async () => {
    const services = makeServices({ engine: createEngine({ timeZone: 'UTC' }), server: APP_ONLY });
    renderScreen(<Settings />, { services, path: '/settings' });
    expect(await screen.findByText(/French · Metropolitan French/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Change/ }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Which language?' })).getByRole('radio', { name: /Portuguese/ }));
    expect(useLangStore.getState().chosen).toBe('pt');
    await waitFor(async () => expect((await profileEvents(services)).map((event) => [event.key, event.value])).toContainEqual(['activeLang', 'pt']));
    expect(await screen.findByText(/Portuguese · Brazilian Portuguese/)).toBeInTheDocument();
  });

  it('accessibility changes apply at once and are written to the synced profile', async () => {
    const services = makeServices({ engine: createEngine({ timeZone: 'UTC' }), server: APP_ONLY });
    renderScreen(<Settings />, { services, path: '/settings' });
    fireEvent.click(await screen.findByRole('radio', { name: '150 percent' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Read instead of listening' }));
    expect(document.documentElement.style.getPropertyValue('--text-scale')).toBe('1.5');
    await waitFor(async () => {
      const profile = services.engine.profile(await services.events.all(null));
      expect(profile.a11y).toMatchObject({ textScale: 1.5, noAudio: true });
    });
    // and they come back from the profile on another device
    await services.events.append([{ type: 'profile.set', lang: null, key: 'a11y', value: { ...useA11yStore.getState().prefs, theme: 'dark' }, ts: Date.now() + 1000 }]);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
  });

  it('the model card links to Connect and shows the check result for this language', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', fitness: { fr: { verdict: 'marginal', score: 0.66, sections: {}, notes: [], examVersion: '1', checkedAt: 1 } } });
    renderScreen(<Settings />, { services: makeServices({ models: hub, server: APP_ONLY }), path: '/settings' });
    expect(await screen.findByText('gemma3:4b on this computer')).toBeInTheDocument();
    expect(await screen.findByText('Expect mistakes in French')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/connect');
  });

  it('about and privacy: where data lives, the licence, the source, and the sources of the course', async () => {
    const sample = makeServices();
    const services = makeServices({
      server: APP_ONLY,
      content: {
        ...sample.content,
        manifest: async () => ({
          lang: 'fr',
          version: 'v1',
          generatedAt: '2026-12-27T00:00:00Z',
          lexicon: { file: 'lexicon.json', entries: 5000 },
          dict: { shards: 128, dir: 'dict', entries: 50140 },
          authored: {},
          sources: [{ name: 'English Wiktionary (French entries)', url: 'https://kaikki.org/dictionary/French/index.html', license: 'CC BY-SA 4.0', retrieved: '2026-12-27' }],
        }),
      },
    });
    renderScreen(<Settings />, { services, path: '/settings' });
    const about = await screen.findByRole('region', { name: 'About and privacy' });
    expect(about.textContent).toMatch(/No analytics and no central server\./);
    // Every sentence here has to be true, including where the learning history goes on a server of one's own.
    expect(about.textContent).toMatch(/Your progress lives on this device — and on your own server, if you set one up: your learning history, including the mistakes it logs, is then stored on that server too\./);
    expect(about.textContent).toMatch(/Your model key is stored encrypted on this device and is never synced\./);
    expect(about.textContent).toMatch(/text, audio and photos — goes only to the model you connected, unless you choose your browser’s own speech service, which sends your audio \(or the tutor’s\s+words\) to the browser’s maker\./);
    expect(about.textContent).not.toMatch(/nowhere else/);
    // The two answers about the browser's speech service are shown here, where they can be changed.
    expect(within(about).getByRole('switch', { name: 'Use the browser’s speech recognition' })).toBeInTheDocument();
    expect(within(about).getByRole('switch', { name: 'Use the browser’s online voices' })).toBeInTheDocument();
    expect(about.textContent).toMatch(/drafted and cross-checked by AI, not reviewed by human experts/);
    expect(within(about).getByText(`Licence: ${BRAND.license}`)).toBeInTheDocument();
    expect(within(about).getByRole('link', { name: /Source code/ })).toHaveAttribute('href', BRAND.repoUrl);
    expect(within(about).getByText(new RegExp(`${BRAND.name} \\d+\\.\\d+\\.\\d+`))).toBeInTheDocument();
    // The published model results are one tap away from here, and from where the model is chosen.
    expect(within(about).getByRole('link', { name: 'Model results' })).toHaveAttribute('href', '/models');
    expect(within(screen.getByRole('region', { name: 'Model' })).getByRole('link', { name: 'See the models we recommend' })).toHaveAttribute('href', '/models?lang=fr');

    fireEvent.click(within(about).getByRole('button', { name: 'Sources and licences' }));
    const sheet = await screen.findByRole('dialog', { name: 'Sources and licences' });
    expect(await within(sheet).findByRole('link', { name: /English Wiktionary \(French entries\)/ })).toHaveAttribute('href', 'https://kaikki.org/dictionary/French/index.html');
    expect(within(sheet).getByText(/CC BY-SA 4\.0 · retrieved 2026-12-27/)).toBeInTheDocument();
    expect(within(sheet).getByRole('link', { name: 'Full attribution for every language' })).toHaveAttribute('href', '/packs/ATTRIBUTION.md');
    expect(within(sheet).getByRole('link', { name: 'Image credits for every language' })).toBeInTheDocument();
    expect(within(sheet).getByText(/No photographs are included for French yet/)).toBeInTheDocument();
  });
});
