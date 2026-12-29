import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEngine, record } from '@/engine';
import { DEFAULT_A11Y } from '@/contracts/learner';
import type { LangCode, LearnEvent, NewEvent } from '@/contracts';
import { useA11yStore } from '@/ui';
import { createSampleServices } from '../../sample/services';
import { ProfileSync } from './profile-sync';
import type { LangBinding } from './profile-sync';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 4; i++) await tick();
};

function setup(local: LangCode | null = null) {
  const sample = createSampleServices();
  const services = { events: sample.events, engine: createEngine({ timeZone: 'UTC' }) };
  let chosen = local;
  const lang: LangBinding = { get: () => chosen, apply: (next) => void (chosen = next) };
  const bridge = new ProfileSync(services, lang);
  const profileEvents = async () => (await services.events.all(null)).filter((event): event is Extract<LearnEvent, { type: 'profile.set' }> => event.type === 'profile.set');
  /** Events as another device would have written them: they arrive through the store. */
  const fromElsewhere = (events: NewEvent[]) => services.events.append(events);
  return { services, bridge, lang, chosen: () => chosen, profileEvents, fromElsewhere };
}

let release: (() => void) | null = null;

beforeEach(() => {
  localStorage.clear();
  useA11yStore.setState({ prefs: { ...DEFAULT_A11Y } });
});
afterEach(() => {
  release?.();
  release = null;
});

describe('profile sync — active language', () => {
  it('uses the local choice until the profile says otherwise, and never invents a profile value', async () => {
    const t = setup('fr');
    release = t.bridge.retain();
    await settle();
    expect(t.chosen()).toBe('fr');
    expect(await t.profileEvents()).toHaveLength(0);
  });

  it('writes a change to the profile and applies it locally at once', async () => {
    const t = setup('fr');
    release = t.bridge.retain();
    await settle();
    t.bridge.setLang('pt');
    expect(t.chosen()).toBe('pt'); // before any storage has answered
    await settle();
    const events = await t.profileEvents();
    expect(events.map((event) => [event.key, event.value, event.lang])).toEqual([['activeLang', 'pt', null]]);
    // choosing the same language again adds nothing
    t.bridge.setLang('pt');
    await settle();
    expect(await t.profileEvents()).toHaveLength(1);
  });

  it('adopts the language from the profile when it arrives from another device', async () => {
    const t = setup(null);
    release = t.bridge.retain();
    await settle();
    await t.fromElsewhere(record.setActiveLang('zh', Date.now() - 60_000));
    await settle();
    expect(t.chosen()).toBe('zh');
  });

  it('the latest change wins: a newer choice here is not undone by an older one that syncs in later', async () => {
    const t = setup('es');
    release = t.bridge.retain();
    await settle();
    t.bridge.setLang('ar');
    await settle();
    await t.fromElsewhere(record.setActiveLang('hi', Date.now() - 3_600_000)); // made an hour ago elsewhere
    await settle();
    expect(t.chosen()).toBe('ar');
    await t.fromElsewhere(record.setActiveLang('bn', Date.now() + 5_000)); // made after ours
    await settle();
    expect(t.chosen()).toBe('bn');
  });

  it('two quick changes end on the second one', async () => {
    const t = setup('es');
    release = t.bridge.retain();
    await settle();
    t.bridge.setLang('fr');
    t.bridge.setLang('pt');
    await settle();
    expect(t.chosen()).toBe('pt');
    expect(t.services.engine.profile(await t.services.events.all(null)).activeLang).toBe('pt');
  });
});

describe('profile sync — accessibility preferences', () => {
  it('writes every local change to the profile, whole', async () => {
    const t = setup('fr');
    release = t.bridge.retain();
    await settle();
    useA11yStore.getState().set('textScale', 1.3);
    useA11yStore.getState().set('theme', 'dark');
    await settle();
    const profile = t.services.engine.profile(await t.services.events.all(null));
    expect(profile.a11y).toMatchObject({ textScale: 1.3, theme: 'dark', captions: true });
    expect((await t.profileEvents()).filter((event) => event.key === 'a11y')).toHaveLength(2);
  });

  it('keeps local preferences when the profile has none, and applies the profile once it has', async () => {
    useA11yStore.setState({ prefs: { ...DEFAULT_A11Y, readableSpacing: true } });
    const t = setup('fr');
    release = t.bridge.retain();
    await settle();
    expect(useA11yStore.getState().prefs.readableSpacing).toBe(true);
    expect(await t.profileEvents()).toHaveLength(0);

    await t.fromElsewhere(record.setA11y(DEFAULT_A11Y, { contrast: 'high', speechRate: 0.75 }, Date.now() - 1000));
    await settle();
    expect(useA11yStore.getState().prefs).toMatchObject({ contrast: 'high', speechRate: 0.75, readableSpacing: false });
    // applying the profile is not echoed back into the log
    expect((await t.profileEvents()).filter((event) => event.key === 'a11y')).toHaveLength(1);
  });

  it('follows a sign-in: when the whole log changes, the account’s preferences are applied', async () => {
    const t = setup('fr');
    release = t.bridge.retain();
    await settle();
    // Simulate the store switching to an account whose log already holds preferences.
    const account = createSampleServices().events;
    await account.append([...record.setA11y(DEFAULT_A11Y, { theme: 'dark', noMic: true }, 1000), ...record.setActiveLang('hi', 1000)]);
    const listeners: Array<(added: LearnEvent[]) => void> = [];
    const swapped = setup('fr');
    const events = { ...swapped.services.events, all: account.all, subscribe: (listener: (added: LearnEvent[]) => void) => (listeners.push(listener), () => {}) };
    const bridge = new ProfileSync({ events, engine: swapped.services.engine }, swapped.lang);
    const off = bridge.retain();
    await settle();
    expect(useA11yStore.getState().prefs).toMatchObject({ theme: 'dark', noMic: true });
    expect(swapped.chosen()).toBe('hi');
    off();
  });

  it('stops listening when nothing uses it any more', async () => {
    const t = setup('fr');
    const off = t.bridge.retain();
    await settle();
    off();
    useA11yStore.getState().set('captions', false);
    await settle();
    expect(await t.profileEvents()).toHaveLength(0);
  });
});
