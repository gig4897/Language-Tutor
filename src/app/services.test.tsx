import { cleanup, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANG_CODES } from '@/contracts/languages';
import { DEFAULT_A11Y } from '@/contracts/learner';
import { createServices } from './composition';
import { createSampleServices } from './sample/services';
import { ServicesProvider, useEngine, useServices, useSpeech } from './services';
import type { Services } from './services';

afterEach(cleanup);

const wrap = (services: Services) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <ServicesProvider services={services}>{children}</ServicesProvider>;
  };

describe('the services seam', () => {
  it('provides every contract interface through the context', () => {
    const services = createSampleServices();
    const { result } = renderHook(() => useServices(), { wrapper: wrap(services) });
    // (`modelBoard` is the one optional entry: the sample services set a loader that asks nobody, so no test reaches for the network.)
    expect(Object.keys(result.current).sort()).toEqual(['auth', 'content', 'engine', 'events', 'modelBoard', 'models', 'portability', 'server', 'speech', 'sync', 'tools', 'tutor']);
    expect(renderHook(() => useEngine(), { wrapper: wrap(services) }).result.current).toBe(services.engine);
    expect(renderHook(() => useSpeech(), { wrapper: wrap(services) }).result.current).toBe(services.speech);
  });

  it('fails loudly when a screen is rendered without a provider', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useServices())).toThrow(/ServicesProvider/);
    quiet.mockRestore();
  });

  it('the composition root yields a complete set of services', async () => {
    const services = await createServices();
    for (const key of ['engine', 'tutor', 'content', 'tools', 'events', 'sync', 'auth', 'models', 'speech', 'server', 'portability'] as const) {
      expect(services[key]).toBeTruthy();
    }
    // The app itself leaves the model-results loader out: the published file is then fetched on demand.
    expect(services.modelBoard).toBeUndefined();
  });

  it('lets a test swap in its own fake for one service', () => {
    const services = { ...createSampleServices(), tools: { ...createSampleServices().tools, normalize: () => 'faked' } };
    function Probe() {
      return <p>{useServices().tools.normalize('es', 'Hola')}</p>;
    }
    render(<Probe />, { wrapper: wrap(services) });
    expect(screen.getByText('faked')).toBeInTheDocument();
  });
});

describe('sample services behave like the contracts say', () => {
  it('event store: appends with a full envelope, replays in order, notifies subscribers', async () => {
    const { events } = createSampleServices();
    const seen: number[] = [];
    const off = events.subscribe((added) => seen.push(added.length));
    const [first] = await events.append([{ type: 'profile.set', lang: null, key: 'activeLang', value: 'es' }]);
    await events.append([{ type: 'item.introduced', lang: 'es', itemId: 'lex:es:leche|noun', source: 'lookup', ts: 5 }]);
    expect(first).toMatchObject({ v: 1, type: 'profile.set' });
    expect(first!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(first!.device).toBe(await events.deviceId());
    expect(await events.count()).toBe(2);
    expect((await events.all('es')).map((e) => e.type)).toEqual(['item.introduced', 'profile.set']); // replay order is by ts
    expect((await events.all(null)).map((e) => e.type)).toEqual(['profile.set']);
    expect(seen).toEqual([1, 1]);
    off();
  });

  it('engine: folds events into state and profile, and plans one activity at a time', async () => {
    const { engine, events, content } = createSampleServices();
    await events.append([
      { type: 'profile.set', lang: null, key: 'weeklyGoalDays', value: 4 },
      { type: 'item.introduced', lang: 'zh', itemId: 'lex:zh:咖啡|noun', source: 'lens-object' },
    ]);
    const profile = engine.profile(await events.all(null));
    expect(profile.weeklyGoalDays).toBe(4);
    expect(profile.a11y).toEqual(DEFAULT_A11Y);
    const state = engine.reduce('zh', await events.all('zh'), await content.lexicon('zh'), Date.now());
    expect(state.items.get('lex:zh:咖啡|noun')?.source).toBe('lens-object');
    expect(state.fluency.history.length).toBeGreaterThan(10);
    const plan = await engine.nextActivity({ state, profile, content, now: Date.now(), hasModel: false, canListen: true, canSpeak: true });
    expect(plan.lang).toBe('zh');
    expect(plan.reason.length).toBeGreaterThan(0);
    expect(engine.coverage([{ surface: 'a', isWord: true, itemIds: [], known: true, isNew: false }, { surface: 'b', isWord: true, itemIds: [], known: false, isNew: false }])).toBe(0.5);
  });

  it('tutor and content: every launch language has sample material', async () => {
    const { tutor, engine, content } = createSampleServices();
    for (const lang of LANG_CODES) {
      const lexicon = await content.lexicon(lang);
      expect(lexicon.length).toBeGreaterThan(2);
      const state = engine.reduce(lang, [], lexicon, 0);
      const plan = await engine.nextActivity({ state, profile: engine.profile([]), content, now: 0, hasModel: false, canListen: true, canSpeak: true });
      const realised = await tutor.realise({ ...plan, kind: 'story' }, state, engine.learnerContext(state, engine.profile([]), lexicon));
      expect(realised.kind).toBe('story');
    }
    expect((await content.search('es', 'milk')).map((e) => e.headword)).toContain('leche');
    expect(await content.lookup('es', 'LECHE')).toHaveLength(1);
  });

  it('auth and sync: signing in changes the sync state', async () => {
    const { auth, sync } = createSampleServices();
    expect(await auth.current()).toBeNull();
    expect(sync.status().state).toBe('signed-out');
    await auth.signIn('sam@example.com', 'password1');
    expect((await auth.current())?.email).toBe('sam@example.com');
    expect(sync.status().state).toBe('idle');
    await auth.signOut();
    expect(sync.status().state).toBe('signed-out');
  });

  it('models: no model is connected until one is saved; presets cover the three ways in', async () => {
    const { models } = createSampleServices();
    expect(await models.active()).toBeNull();
    const auths = new Set(models.presets().map((preset) => preset.auth));
    expect(auths.has('oauth-pkce') && auths.has('key')).toBe(true);
    expect(models.presets().some((preset) => preset.selfHosted)).toBe(true);
    const changed = vi.fn();
    models.subscribe(changed);
    const saved = await models.save({ preset: 'ollama', protocol: 'openai-compatible', baseUrl: 'http://localhost:11434/v1', model: 'm', label: 'Mine', reach: 'loopback' });
    expect(saved.hasKey).toBe(false);
    expect(await models.list()).toHaveLength(1);
    expect(changed).toHaveBeenCalled();
    // Once saved it is active, and it can see — so Lens results can be shown on sample data.
    expect(await models.active()).toMatchObject({ connectionId: saved.id, label: 'Mine', capabilities: { vision: true } });
    await models.remove(saved.id);
    expect(await models.active()).toBeNull();
  });

  it('server: stands for a learner’s own server by default, or for app-only hosting', () => {
    expect(createSampleServices().server).toMatchObject({ available: true, sync: true });
    expect(createSampleServices({ ownServer: false }).server).toEqual({ available: false, sync: false, model: false, speech: false });
  });

  it('speech: reports word boundaries while speaking and can be stopped', async () => {
    vi.useFakeTimers();
    const { speech } = createSampleServices();
    const boundaries: number[] = [];
    const done = speech.speak('uno dos tres', { lang: 'es', onBoundary: (i) => boundaries.push(i) });
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(boundaries).toEqual([0, 4, 8]);
    const controller = new AbortController();
    const stopped = speech.speak('uno dos tres', { lang: 'es', signal: controller.signal });
    const outcome = expect(stopped).rejects.toMatchObject({ name: 'SpeechError', code: 'aborted' });
    controller.abort();
    await outcome;
    vi.useRealTimers();
  });

  it('speech: listening reports levels and returns a transcript when stopped', async () => {
    vi.useFakeTimers();
    const { speech } = createSampleServices();
    const levels: number[] = [];
    const session = await speech.listen({ lang: 'es', onLevel: (level) => levels.push(level) });
    await vi.advanceTimersByTimeAsync(500);
    const transcript = await session.stop();
    expect(levels.length).toBeGreaterThan(2);
    expect(levels.every((level) => level >= 0 && level <= 1)).toBe(true);
    expect(transcript.text.length).toBeGreaterThan(0);
    expect((await session.done).text).toBe(transcript.text);
    vi.useRealTimers();
  });
});
