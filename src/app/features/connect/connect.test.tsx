import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelError } from '@/contracts/model';
import type { ConnectionTest, ModelBoard, ModelErrorCode, ModelFitness } from '@/contracts';
import ConnectCallback from '../../routes/ConnectCallback';
import { APP_ONLY, CAPABLE, createFakeHub, makeServices, OWN_SERVER, renderScreen, resetDevice, tick } from '../settings/testing';
import type { FakeHub } from '../settings/testing';
import { createBoardLoader } from '../models/board';
import { SAMPLE_BOARD } from '../models/fixtures';
import { useCheckStore } from './check-store';
import { ConnectScreen } from './ConnectScreen';
import { migrateLegacyFitness } from './fitness';
import type { ModelCheck } from './quick-check';

const fitness = (verdict: ModelFitness['verdict'], notes: string[] = []): ModelFitness => ({
  verdict,
  score: verdict === 'good' ? 0.91 : verdict === 'marginal' ? 0.68 : 0.41,
  sections: { structure: 1, grammar: verdict === 'good' ? 0.9 : 0.5, script: 0.95 },
  notes,
  examVersion: 'test-1',
  checkedAt: Date.now(),
});

function setup(
  options: {
    hub?: FakeHub;
    runCheck?: ModelCheck;
    server?: typeof OWN_SERVER;
    at?: Parameters<typeof renderScreen>[1] extends infer O ? (O extends { at?: infer A } ? A : never) : never;
    signedIn?: boolean;
    /** Publish these model results (default: none can be loaded, as in the sample services). */
    board?: ModelBoard | null;
  } = {},
) {
  const hub = options.hub ?? createFakeHub();
  const board = options.board;
  const services = makeServices({ models: hub, server: options.server ?? APP_ONLY, ...(board ? { modelBoard: createBoardLoader(async () => ({ ok: true, json: async () => board })) } : {}) });
  const runCheck = options.runCheck ?? vi.fn<ModelCheck>(async () => fitness('good'));
  const view = renderScreen(<ConnectScreen runCheck={runCheck} />, { services, path: '/connect', at: options.at ?? '/connect' });
  return { ...view, hub, runCheck, services };
}

const choose = async (way: RegExp) => fireEvent.click(await screen.findByRole('radio', { name: way }));

beforeEach(() => {
  resetDevice('fr');
  useCheckStore.setState({ checks: {} });
});
afterEach(cleanup);

describe('connect — the ways in', () => {
  it('offers three clear paths and says plainly where keys live', async () => {
    setup();
    const ways = within(await screen.findByRole('radiogroup', { name: 'How to connect' })).getAllByRole('radio');
    expect(ways.map((way) => way.textContent)).toEqual([expect.stringContaining('Sign in with OpenRouter'), expect.stringContaining('Paste a key'), expect.stringContaining('My own model server')]);
    expect(screen.getByText('Keys stay on this device.')).toBeInTheDocument();
    expect(screen.getByText(/never synced and never sent to this project/)).toBeInTheDocument();
    // True as written: the one exception (the browser's own speech service) is named, and nothing says "nowhere else".
    expect(screen.getByText(/What you write, say or photograph goes only to the model you connected/)).toBeInTheDocument();
    expect(screen.getByText(/unless you choose your browser’s own speech service, which sends your audio, or the tutor’s words, to the browser’s maker/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/model you connected — and nowhere else/);
    expect(document.body.textContent).not.toMatch(/stored on this server/); // app-only: there is no server
    // works without a model, and says what one adds — without nagging
    expect(screen.getByText(/Without a model, reviews, script and sound practice, the dictionary and your progress all work/)).toBeInTheDocument();
  });

  it('OpenRouter: one tap starts the sign-in', async () => {
    const { hub } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue to OpenRouter' }));
    await waitFor(() => expect(hub.oauthBegun).toEqual(['openrouter']));
  });

  it('OpenRouter: a sign-in that cannot start is explained', async () => {
    const hub = createFakeHub();
    hub.beginOAuth = vi.fn().mockRejectedValue(new ModelError('unknown', 'no window', 'Open the app in a normal browser tab and try again.'));
    setup({ hub });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue to OpenRouter' }));
    expect(await screen.findByText('Open the app in a normal browser tab and try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue to OpenRouter' })).not.toHaveAttribute('aria-busy');
  });

  it('my own model server: setup steps, the origin to copy, list the models, test, then save', async () => {
    const hub = createFakeHub();
    hub.answer = (model) =>
      model ? { ok: true, latencyMs: 2300, capabilities: { ...CAPABLE, vision: false }, models: ['gemma3:4b', 'llama3.2:3b'] } : { ok: false, models: ['gemma3:4b', 'llama3.2:3b'], error: { code: 'model-not-found', message: 'No model chosen yet.', hint: 'Pick a model from the list.' } };
    const runCheck = vi.fn<ModelCheck>(async ({ onProgress }) => {
      onProgress({ done: 1, total: 4, section: 'grammar' });
      return fitness('good');
    });
    setup({ hub, runCheck });
    await choose(/My own model server/);

    // the walk-through, with this app's own address ready to copy
    expect(screen.getByText(/Setting up Ollama, step by step/)).toBeInTheDocument();
    expect(screen.getByText(/tailscale serve --bg localhost:11434/)).toBeInTheDocument();
    expect(screen.getByText(window.location.origin)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByLabelText('Server address')).toHaveValue('http://localhost:11434/v1');

    // no model yet: the server says what it offers, which is progress rather than a failure
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText('Connected — now choose a model')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save and use this model' })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: 'Models at this address' })).getByRole('button', { name: 'gemma3:4b' }));
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));

    // the test result: latency and what the model can do, in plain words
    expect(await screen.findByText('It answered in 2.3 s (fine for conversation)')).toBeInTheDocument();
    expect(screen.getByText(/Gives well-formed answers/)).toBeInTheDocument();
    expect(screen.getByText(/Cannot read images\. The camera needs a model that can/)).toBeInTheDocument();
    expect(hub.tests.at(-1)).toMatchObject({ draft: { preset: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'gemma3:4b' }, secret: undefined });

    fireEvent.click(screen.getByRole('button', { name: 'Save and use this model' }));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    const card = await screen.findByRole('article');
    expect(within(card).getByText('In use')).toBeInTheDocument();
    expect(within(card).getByText(/no key needed/)).toBeInTheDocument();
    // the per-language check runs by itself for the language being learned, and its verdict is shown
    expect(await within(card).findByText('Good for French')).toBeInTheDocument();
    expect(runCheck).toHaveBeenCalledTimes(1);
    expect(runCheck.mock.calls[0]![0]).toMatchObject({ lang: 'fr' });
    expect((await hub.list())[0]).toMatchObject({ model: 'gemma3:4b', capabilities: { vision: false } });
  });

  it('says what the test is waiting for, and can be stopped without a verdict', async () => {
    const hub = createFakeHub();
    let finish: () => void = () => {};
    hub.slow = { steps: ['models', 'reply'], until: new Promise<void>((resolve) => (finish = resolve)) };
    setup({ hub });
    await choose(/Paste a key/);
    fireEvent.change(screen.getByLabelText('Anthropic key'), { target: { value: 'sk-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    // The step the hub reported last, in plain words.
    expect(await screen.findByText(/Waiting for a first short reply/)).toBeInTheDocument();
    expect(hub.lastRun?.signal?.aborted).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Stop the test' }));
    expect(hub.lastRun?.signal?.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop the test' })).not.toBeInTheDocument());
    // Stopped is not a failure: no verdict, nothing to save, and the form is ready to test again.
    expect(screen.queryByText('The test was stopped')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save and use this model' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test the connection' })).toBeInTheDocument();

    // And a test that is allowed to finish still gives its verdict.
    hub.slow = { steps: ['json'], until: Promise.resolve() };
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText(/It answered in 0\.8 s/)).toBeInTheDocument();
    finish();
  });

  it('an ability whose check got no answer is “could not check — test again”, never “cannot”', async () => {
    const hub = createFakeHub();
    hub.answer = { ok: true, latencyMs: 4100, capabilities: { ...CAPABLE, jsonSchema: false, jsonMode: false, vision: false, uncertain: ['jsonSchema', 'jsonMode', 'vision'] } };
    setup({ hub });
    await choose(/Paste a key/);
    fireEvent.change(screen.getByLabelText('Anthropic key'), { target: { value: 'sk-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText(/Could not check whether it can read images — it did not reply in time\. Test again before using the camera\./)).toBeInTheDocument();
    expect(screen.getByText(/Could not check whether it gives well-formed answers/)).toBeInTheDocument();
    expect(screen.queryByText(/Cannot read images/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Only writes free text/)).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-capability="unknown"]')).toHaveLength(2);

    // A definite "no" still says so.
    hub.answer = { ok: true, latencyMs: 900, capabilities: { ...CAPABLE, vision: false } };
    fireEvent.click(screen.getByRole('button', { name: 'Test again' }));
    expect(await screen.findByText(/Cannot read images\. The camera needs a model that can/)).toBeInTheDocument();
  });

  it('paste a key: the key is required, tested, and handed to the hub — never shown again', async () => {
    const { hub } = setup();
    await choose(/Paste a key/);
    expect(screen.getByRole('radio', { name: 'Anthropic' })).toBeChecked();
    expect(screen.getByRole('link', { name: /Get a key from Anthropic/ })).toHaveAttribute('href', 'https://example.com/keys');
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Paste your key first.');
    expect(hub.tests).toHaveLength(0);

    fireEvent.click(screen.getByRole('radio', { name: 'OpenAI' }));
    const key = screen.getByLabelText('OpenAI key');
    expect(key).toHaveAttribute('type', 'password');
    expect(screen.getByText(/Stored encrypted on this device only\. It is never synced/)).toBeInTheDocument();
    fireEvent.change(key, { target: { value: 'sk-secret' } });
    expect(screen.getByLabelText('Model')).toHaveValue('gpt-test'); // a sensible default
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    await screen.findByText(/It answered in 0\.8 s \(quick\)/);
    expect(hub.tests.at(-1)).toMatchObject({ draft: { preset: 'openai', model: 'gpt-test' }, secret: 'sk-secret' });
    fireEvent.click(screen.getByRole('button', { name: 'Save and use this model' }));
    const card = await screen.findByRole('article');
    expect(within(card).getByText(/key stored on this device/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('sk-secret');
  });

  const failures: Array<[ModelErrorCode, string, string]> = [
    ['auth', 'The key was not accepted', 'Check that your key is correct and still active, then try again.'],
    ['quota', 'The provider is holding this account back', 'This account is out of credit — top it up, or connect a different model.'],
    ['network', 'It could not be reached', 'Could not reach your model server — check that it is running and that this app is in its allowed origins.'],
    ['permission', 'Your browser blocked the connection', 'Allow this site to reach devices on your network in the browser’s site settings.'],
    ['model-not-found', 'That model was not found', 'Pick one from the list or check the spelling.'],
    ['unavailable', 'The provider is having trouble right now', 'Try again in a moment.'],
    ['bad-output', 'It answered, but not in a usable way', 'Try again, or switch to a stronger model.'],
  ];
  it.each(failures)('a %s failure gets a calm title, the precise next step, and nothing is saved', async (code, title, hint) => {
    const hub = createFakeHub();
    hub.answer = { ok: false, error: { code, message: `raw ${code} detail`, hint } };
    setup({ hub });
    await choose(/My own model server/);
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'gemma3:4b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(screen.getByText(`Details: raw ${code} detail`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save and use this model' })).not.toBeInTheDocument();
    expect(await hub.list()).toHaveLength(0);
    // the form keeps what was typed, so the learner can fix it and try again
    expect(screen.getByLabelText('Model')).toHaveValue('gemma3:4b');
  });

  it('a hub that throws instead of answering is still reported calmly', async () => {
    const hub = createFakeHub();
    hub.test = vi.fn().mockRejectedValue(new ModelError('network', 'boom', 'You appear to be offline — reconnect and try again.'));
    setup({ hub });
    await choose(/My own model server/);
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    expect(await screen.findByText('You appear to be offline — reconnect and try again.')).toBeInTheDocument();
  });
});

describe('connect — Cloudflare Workers AI', () => {
  const ACCOUNT = '0123456789abcdef0123456789abcdef';
  const PUBLIC_SITE = { ...APP_ONLY, relays: ['cloudflare'] };
  const open = async () => {
    await choose(/Paste a key/);
    fireEvent.click(screen.getByRole('radio', { name: 'Cloudflare Workers AI' }));
  };

  it('is not offered where nothing would pass its requests on', async () => {
    setup();
    await choose(/Paste a key/);
    expect(screen.queryByRole('radio', { name: 'Cloudflare Workers AI' })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Cloudflare/);
  });

  it('asks for the learner’s own account ID and token, and saves Cloudflare’s address with that account', async () => {
    const { hub } = setup({ server: PUBLIC_SITE });
    await open();
    expect(within(screen.getByRole('list', { name: 'Getting a token from Cloudflare Workers AI' })).getAllByRole('listitem')).toHaveLength(3);
    const test = () => fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    test();
    expect(await screen.findByText('Enter your account ID first.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Cloudflare account ID'), { target: { value: 'me@example.com' } });
    test();
    expect(await screen.findByText(/That does not look like an account ID/)).toBeInTheDocument();
    // The id is found in a pasted dashboard address too.
    fireEvent.change(screen.getByLabelText('Cloudflare account ID'), { target: { value: ` https://dash.cloudflare.com/${ACCOUNT.toUpperCase()}/ai/workers-ai ` } });
    test();
    expect(await screen.findByText('Paste your key first.')).toBeInTheDocument();
    expect(hub.tests).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Cloudflare Workers AI token'), { target: { value: 'my-token' } });
    test();
    fireEvent.click(await screen.findByRole('button', { name: 'Save and use this model' }));
    await screen.findByRole('article');
    expect(hub.tests.at(-1)).toMatchObject({
      draft: { preset: 'cloudflare', baseUrl: `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/v1`, model: '@cf/test/model' },
      secret: 'my-token',
    });
  });

  it('says that requests pass through this site, or one’s own server', async () => {
    setup({ server: PUBLIC_SITE });
    await open();
    expect(screen.getByText(/so this site passes each one on with this token and keeps no copy/)).toBeInTheDocument();
    expect(screen.getByText(/never sent to this project, with one exception: Cloudflare accepts no requests from web pages.*pass through this site, which keeps no copy of either\. What you write/)).toBeInTheDocument();
    cleanup();
    setup({ server: { ...OWN_SERVER, relays: ['cloudflare'] } });
    await open();
    expect(screen.getByText(/so your server passes each one on/)).toBeInTheDocument();
  });
});

describe('connect — this server’s model (own-server hosting)', () => {
  const serverWithModel = { ...OWN_SERVER, model: true };

  it('is offered first, needs a sign-in, and uses the same-origin address with no key', async () => {
    const hub = createFakeHub();
    hub.answer = (model) => (model ? { ok: true, latencyMs: 500, capabilities: CAPABLE } : { ok: false, models: ['house-model'], error: { code: 'model-not-found', message: 'No model chosen yet.' } });
    const { services } = setup({ hub, server: serverWithModel });
    const ways = within(await screen.findByRole('radiogroup', { name: 'How to connect' })).getAllByRole('radio');
    expect(ways[0]).toHaveTextContent('This server’s model');
    expect(ways[0]).toBeChecked();
    expect(await screen.findByText('Sign in to this server first')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Test the connection' })).not.toBeInTheDocument();

    await act(async () => {
      await services.auth.signIn('ana@example.com', 'correct horse battery');
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Test the connection' }));
    // one model on offer: it is chosen and tested straight away
    await screen.findByText(/It answered in 0\.5 s/);
    expect(hub.tests.at(-1)).toMatchObject({ draft: { baseUrl: `${window.location.origin}/api/model/v1`, model: 'house-model', label: 'house-model on this server' }, secret: undefined });
    expect(screen.queryByLabelText(/key/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save and use this model' }));
    const card = await screen.findByRole('article');
    expect(within(card).getByRole('heading', { name: 'house-model on this server' })).toBeInTheDocument();
  });

  it('says where the learning history is kept and how requests travel, when the app is served by a server of one’s own', async () => {
    setup({ server: serverWithModel });
    await screen.findByRole('radiogroup', { name: 'How to connect' });
    expect(screen.getByText(/goes only to the model you connected\s+\(by way of your own server, when you use its model\)/)).toBeInTheDocument();
    expect(screen.getByText(/Your learning history, including the mistakes it logs, is stored on this server as well as on this device\./)).toBeInTheDocument();
  });

  it('is not offered when the server has no model, or when there is no server', async () => {
    setup({ server: OWN_SERVER });
    await screen.findByRole('radiogroup', { name: 'How to connect' });
    expect(screen.queryByRole('radio', { name: /This server’s model/ })).not.toBeInTheDocument();
  });
});

describe('connect — the per-language model check', () => {
  it.each([
    ['marginal', 'Expect mistakes in French', /it made mistakes in the check/],
    ['poor', 'Not recommended for French', /not recommended as your tutor/],
  ] as const)('shows a %s result honestly, with its notes', async (verdict, tag, sentence) => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', fitness: { fr: fitness(verdict, ['Often answers in English', 'Slow: 3 words a second']) } });
    setup({ hub });
    const card = await screen.findByRole('article');
    expect(within(card).getByText(tag)).toBeInTheDocument();
    expect(within(card).getByText(sentence)).toBeInTheDocument();
    expect(within(card).getByText('Often answers in English')).toBeInTheDocument();
    expect(within(card).getByText('Slow: 3 words a second')).toBeInTheDocument();
    expect(within(card).getByText(new RegExp(`${verdict === 'marginal' ? 68 : 41} out of 100 on the short check`))).toBeInTheDocument();
    expect(within(card).getByText('Structured answers')).toBeInTheDocument(); // the parts it was made of
  });

  it('reads the result from the connection, for the language being learned only', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', fitness: { fr: fitness('good'), bn: fitness('poor') } });
    setup({ hub });
    const card = await screen.findByRole('article');
    expect(await within(card).findByText('Good for French')).toBeInTheDocument();
    expect(within(card).queryByText(/Not recommended/)).toBeNull();
  });

  it('shows progress, can be stopped, and says there is no result when it was', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1' });
    const runCheck = vi.fn<ModelCheck>(
      ({ signal, onProgress }) =>
        new Promise((_resolve, reject) => {
          onProgress({ done: 3, total: 22, section: 'grammar' });
          signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'ExamCancelled' })));
        }),
    );
    setup({ hub, runCheck });
    const card = await screen.findByRole('article');
    expect(within(card).getByText(/Not checked for French yet/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Check it for French' }));
    expect(await within(card).findByText('Checking how well it handles French')).toBeInTheDocument();
    expect(within(card).getByText('3 of 22 questions done')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar', { name: 'French model check' })).toHaveAttribute('aria-valuenow', '14');
    fireEvent.click(within(card).getByRole('button', { name: 'Stop' }));
    expect(await within(card).findByText(/The check was stopped before it finished, so there is no result/)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Check it for French' })).toBeInTheDocument();
  });

  it('a check that fails says why, keeps any earlier result, and leaves the model usable', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', fitness: { fr: fitness('good') } });
    const runCheck = vi.fn<ModelCheck>().mockRejectedValue(new ModelError('quota', 'limit', 'You have hit this provider’s rate limit — wait a moment.'));
    setup({ hub, runCheck });
    const card = await screen.findByRole('article');
    fireEvent.click(within(card).getByRole('button', { name: 'Check again' }));
    expect(await within(card).findByText('The check could not finish')).toBeInTheDocument();
    expect(within(card).getByText(/You have hit this provider’s rate limit — wait a moment\. The earlier result is kept\./)).toBeInTheDocument();
    expect(within(card).getByText('Good for French')).toBeInTheDocument();
  });

  it('stores the result on the connection through the hub — and nowhere else', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', fitness: { bn: fitness('poor') } });
    const update = vi.spyOn(hub, 'update');
    setup({ hub, runCheck: vi.fn<ModelCheck>(async () => fitness('marginal', ['Mixes scripts'])) });
    fireEvent.click(await screen.findByRole('button', { name: 'Check it for French' }));
    expect(await screen.findByText('Expect mistakes in French')).toBeInTheDocument();
    expect(update).toHaveBeenCalledWith('c1', { fitness: { fr: expect.objectContaining({ verdict: 'marginal' }) } });
    // The other language's result is still there, and no device-local copy is written.
    expect((await hub.list())[0]?.fitness).toMatchObject({ fr: { verdict: 'marginal' }, bn: { verdict: 'poor' } });
    expect(localStorage.getItem('continuo.model-fitness.v1')).toBeNull();
  });

  it('moves a result kept by an earlier version onto its connection, once', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', model: 'gemma3:4b', fitness: { es: fitness('good') } });
    hub.seed({ id: 'c2', model: 'other-model' });
    localStorage.setItem(
      'continuo.model-fitness.v1',
      JSON.stringify({
        c1: { model: 'gemma3:4b', byLang: { fr: fitness('marginal'), es: fitness('poor'), xx: { verdict: 'nonsense' } } },
        c2: { model: 'a-model-it-no-longer-uses', byLang: { fr: fitness('good') } },
        gone: { model: 'm', byLang: { fr: fitness('good') } },
      }),
    );
    expect(await migrateLegacyFitness(hub)).toBe(1);
    const [first, second] = await hub.list();
    // Moved where it was missing; a newer result on the connection wins; another model's result is not carried over.
    expect(first?.fitness).toMatchObject({ fr: { verdict: 'marginal' }, es: { verdict: 'good' } });
    expect(first?.fitness?.xx).toBeUndefined();
    expect(second?.fitness).toBeUndefined();
    expect(localStorage.getItem('continuo.model-fitness.v1')).toBeNull();
    expect(await migrateLegacyFitness(hub)).toBe(0);
  });
});

describe('connect — what the published results say', () => {
  const line = (card: HTMLElement) => within(card).findByTestId('board-line');

  it('says, for a connected model and the language being learned, what the board says — in one line, beside the learner’s own check', async () => {
    const hub = createFakeHub();
    // An Ollama name for a model the board lists under its provider's id.
    hub.seed({ id: 'c1', model: 'gemma4:31b', label: 'gemma4:31b on this computer', fitness: { fr: fitness('good') } });
    setup({ hub, board: SAMPLE_BOARD });
    const card = await screen.findByRole('article');
    const said = await line(card);
    expect(said).toHaveAttribute('data-board', 'recommended');
    expect(said).toHaveTextContent('Recommended for French in our results. All results');
    expect(within(said).getByRole('link', { name: 'All results' })).toHaveAttribute('href', '/models?lang=fr');
    // The learner's own check is still there, untouched, and the two agree: nothing more is said.
    expect(within(card).getByText('Good for French')).toBeInTheDocument();
    expect(within(card).queryByTestId('board-disagrees')).not.toBeInTheDocument();
  });

  it('covers provisional, beginners only, usable, not recommended and not tested — and never blocks a choice', async () => {
    const cases: Array<[model: string, lang: 'hi' | 'ar' | 'zh' | 'bn' | 'es', standing: string, text: RegExp]> = [
      ['mistral-small3.2:24b', 'hi', 'provisional', /^Provisionally recommended for Hindi: it meets everything tested so far, and the conversation test is still to come\./],
      ['mistral-small3.2:24b', 'ar', 'beginners', /^Fit for beginners only in Arabic, in our results\./],
      ['mistral-small3.2:24b', 'zh', 'usable', /^Usable for Mandarin Chinese in our results; expect mistakes\./],
      ['mistral-small3.2:24b', 'bn', 'poor', /^Not recommended for Bengali in our results\. You can still use it\./],
      ['gemma3:12b', 'bn', 'no-language', /^Not tested for Bengali: Gemma 3 12B is in our results, but did not sit the Bengali exam\./],
      ['my-own-finetune:7b', 'es', 'not-tested', /^Not tested: this model is not in our results/],
      ['gemma4:12b', 'es', 'not-tested', /^Not tested:/], // a size we did not test is not guessed at
    ];
    for (const [model, lang, standing, text] of cases) {
      resetDevice(lang);
      const hub = createFakeHub();
      hub.seed({ id: 'c1', model, label: `${model} on this computer` });
      hub.seed({ id: 'c2', model: 'other', label: 'another' });
      setup({ hub, board: SAMPLE_BOARD });
      const card = (await screen.findAllByRole('article'))[0]!;
      const said = await line(card);
      expect(said, model).toHaveAttribute('data-board', standing);
      expect(said.textContent, model).toMatch(text);
      // Whatever the board says, the model can be used, checked and kept.
      const other = screen.getAllByRole('article')[1]!;
      expect(within(other).getByRole('button', { name: 'Use this model' })).toBeEnabled();
      expect(within(card).getByRole('button', { name: /Check it for/ })).toBeEnabled();
      cleanup();
    }
  });

  it('shows both when the board and the learner’s own check disagree', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', model: 'gemma4:31b', label: 'gemma4:31b on this computer', fitness: { fr: fitness('poor', ['Mixed languages in its answers']) } });
    setup({ hub, board: SAMPLE_BOARD });
    const card = await screen.findByRole('article');
    const said = await line(card);
    expect(said).toHaveTextContent(/^Recommended for French in our results\. Your own check says otherwise: it did badly\. Both are shown — ours is of the model as its maker serves it, yours of the one you run\. All results$/);
    // … and the learner's own check stands exactly as it was.
    expect(within(card).getByText('Not recommended for French')).toBeInTheDocument();
    expect(within(card).getByText('Mixed languages in its answers')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Check again' })).toBeEnabled();
    cleanup();

    // The other way round: the board is cautious, the learner's check went well.
    resetDevice('es');
    const second = createFakeHub();
    second.seed({ id: 'c1', model: 'qwen3.5:9b', label: 'qwen', fitness: { es: fitness('good') } });
    setup({ hub: second, board: SAMPLE_BOARD });
    expect(await line(await screen.findByRole('article'))).toHaveTextContent(/^Usable for Spanish in our results; expect mistakes\. Your own check says otherwise: it did well\./);
  });

  it('says it where a model is picked, as it is typed or chosen, and links to the results', async () => {
    const hub = createFakeHub();
    hub.answer = (model) => (model ? { ok: true, latencyMs: 900, capabilities: CAPABLE, models: ['gemma4:31b', 'llama3.1:8b'] } : { ok: false, models: ['gemma4:31b', 'llama3.1:8b'], error: { code: 'model-not-found', message: 'No model chosen', hint: 'Choose one.' } });
    setup({ hub, board: SAMPLE_BOARD });
    expect(await screen.findByRole('link', { name: 'See the models we recommend for French' })).toHaveAttribute('href', '/models?lang=fr');
    await choose(/My own model server/);
    // Nothing typed: nothing said.
    expect(screen.queryByTestId('board-line')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    const offered = await screen.findByRole('group', { name: 'Models at this address' });
    fireEvent.click(within(offered).getByRole('button', { name: 'gemma4:31b' }));
    expect(await screen.findByTestId('board-line')).toHaveTextContent(/^Recommended for French in our results\./);
    fireEvent.click(within(offered).getByRole('button', { name: 'llama3.1:8b' }));
    await waitFor(() => expect(screen.getByTestId('board-line')).toHaveTextContent(/^Not recommended for French in our results\. You can still use it\./));
    // It is advice: the model it does not recommend can be tested and saved all the same.
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save and use this model' }));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect((await hub.list())[0]).toMatchObject({ model: 'llama3.1:8b' });
  });

  it('simply leaves the line out when the results cannot be loaded, or no language has been chosen', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1', model: 'gemma4:31b', label: 'gemma4:31b on this computer' });
    setup({ hub }); // no board to be had
    const card = await screen.findByRole('article');
    await tick(20);
    expect(within(card).queryByTestId('board-line')).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Check it for French' })).toBeInTheDocument();
    cleanup();

    resetDevice(null);
    setup({ hub, board: SAMPLE_BOARD });
    await screen.findByRole('article');
    await tick(20);
    expect(screen.queryByTestId('board-line')).not.toBeInTheDocument();
  });
});

describe('connect — managing connections', () => {
  it('lists connections, switches the one in use, and removes one (with its key)', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'local', label: 'gemma3:4b on this computer' });
    hub.seed({ id: 'cloud', label: 'claude-test via Anthropic', preset: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', reach: 'public', hasKey: true, model: 'claude-test' });
    setup({ hub });
    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText('In use')).toBeInTheDocument();
    expect(within(cards[1]!).getByText(/Anthropic · key stored on this device/)).toBeInTheDocument();

    fireEvent.click(within(cards[1]!).getByRole('button', { name: 'Use this model' }));
    await waitFor(async () => expect((await hub.active())?.connectionId).toBe('cloud'));
    await waitFor(() => expect(within(screen.getAllByRole('article')[1]!).getByText('In use')).toBeInTheDocument());

    fireEvent.click(within(screen.getAllByRole('article')[1]!).getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove this connection?' });
    expect(within(dialog).getByText(/and its key are erased from this device/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(hub.removed).toEqual(['cloud']));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
  });

  it('changes the model of a saved connection, re-tests it and checks it again', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1' });
    hub.answer = { ok: true, latencyMs: 900, capabilities: CAPABLE, models: ['gemma3:4b', 'gemma3:12b'] };
    const { runCheck } = setup({ hub });
    const card = await screen.findByRole('article');
    fireEvent.click(within(card).getByRole('button', { name: 'Change model' }));
    fireEvent.click(await within(card).findByRole('button', { name: 'gemma3:12b' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Use this model' }));
    await waitFor(async () => expect((await hub.list())[0]!.model).toBe('gemma3:12b'));
    expect(await within(card).findByText(/It answered in 0\.9 s/)).toBeInTheDocument();
    await waitFor(() => expect(runCheck).toHaveBeenCalledTimes(1));
  });

  it('“Test again” reports a connection that has stopped working, with what to do', async () => {
    const hub = createFakeHub();
    hub.seed({ id: 'c1' });
    hub.answer = { ok: false, error: { code: 'network', message: 'fetch failed', hint: 'Could not reach the model on this computer — check that it is running.' } } satisfies ConnectionTest;
    setup({ hub });
    fireEvent.click(await screen.findByRole('button', { name: 'Test again' }));
    expect(await screen.findByText('Could not reach the model on this computer — check that it is running.')).toBeInTheDocument();
  });

  it('arriving from the welcome flow offers the way on, before and after connecting', async () => {
    const hub = createFakeHub();
    setup({ hub, at: { pathname: '/connect', state: { from: 'welcome' } } });
    expect(await screen.findByRole('link', { name: 'Not now — start learning' })).toHaveAttribute('href', '/learn');
    await choose(/My own model server/);
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'gemma3:4b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Test the connection' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save and use this model' }));
    expect(await screen.findByRole('link', { name: /Start learning/ })).toHaveAttribute('href', '/learn');
  });
});

describe('connect — the sign-in callback', () => {
  it('returns to the connect screen with the new connection, remembering the welcome flow', async () => {
    const hub = createFakeHub();
    hub.completeOAuth = vi.fn(async () => hub.seed({ id: 'or-1', label: 'big/model via OpenRouter', preset: 'openrouter', reach: 'public', hasKey: true }));
    sessionStorage.setItem('continuo.connect.return', '/learn');
    renderScreen(<ConnectCallback />, { services: makeServices({ models: hub }), path: '/connect/callback', at: '/connect/callback?code=abc' });
    const landing = await screen.findByTestId('landing');
    expect(landing).toHaveAttribute('data-path', '/connect');
    expect(JSON.parse(landing.getAttribute('data-state')!)).toEqual({ justConnected: 'or-1', from: 'welcome' });
    expect(sessionStorage.getItem('continuo.connect.return')).toBeNull();
  });

  it('a failed exchange shows the hint and a way back; a newly connected model is checked on arrival', async () => {
    const failing = createFakeHub();
    failing.completeOAuth = vi.fn().mockRejectedValue(new ModelError('auth', 'state mismatch', 'Start the sign-in again.'));
    renderScreen(<ConnectCallback />, { services: makeServices({ models: failing }), path: '/connect/callback' });
    expect(await screen.findByText(/Start the sign-in again\. Nothing was saved/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to connecting a model' })).toHaveAttribute('href', '/connect');
    cleanup();

    const hub = createFakeHub();
    hub.seed({ id: 'or-1', label: 'big/model via OpenRouter', preset: 'openrouter', reach: 'public', hasKey: true });
    const { runCheck } = setup({ hub, at: { pathname: '/connect', state: { justConnected: 'or-1' } } });
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    await waitFor(() => expect(runCheck).toHaveBeenCalledTimes(1));
    await tick();
  });
});
