/**
 * Keeps the two preferences that should follow a learner between devices — which language is
 * being learned, and the accessibility settings — in step with the synced profile.
 *
 * Both have a copy on this device (localStorage) so the app opens instantly and correctly,
 * signed in or not. The profile is derived from `profile.set` events in the event log, which is
 * what sync carries between devices. The rule:
 *
 *   • until the profile has been read, the local copy is used as it is;
 *   • every local change is written to the log straight away (`record.setActiveLang`,
 *     `record.setA11y`), so the log always knows the latest choice made on this device;
 *   • once the profile is read — and again whenever events arrive from another device or the
 *     account changes — the profile's value replaces the local copy if it differs. Because of
 *     the previous point, that is exactly "the latest change wins".
 *
 * A key the profile has never been told about is left alone: the local copy stays.
 *
 * One instance per set of services, started by `useActiveLang()` (src/app/hooks.ts), which the
 * app shell and the welcome flow both use — so it runs wherever the app is open.
 */
import { record } from '@/engine';
import type { A11yPrefs, LangCode, LearnEvent, NewEvent } from '@/contracts';
import { useA11yStore } from '@/ui';
import type { Services } from '../../services';

/** How the bridge reads and replaces the language kept on this device. */
export interface LangBinding {
  get(): LangCode | null;
  apply(lang: LangCode): void;
}

type Key = 'activeLang' | 'a11y';

const A11Y_KEYS = ['textScale', 'motion', 'contrast', 'theme', 'readableSpacing', 'speechRate', 'alwaysRomanize', 'noMic', 'noAudio', 'captions'] as const satisfies ReadonlyArray<keyof A11yPrefs>;

export function sameA11y(a: A11yPrefs, b: A11yPrefs): boolean {
  return A11Y_KEYS.every((key) => a[key] === b[key]);
}

const isAccountPreference = (event: LearnEvent): boolean => event.type === 'profile.set' && event.lang === null && (event.key === 'activeLang' || event.key === 'a11y');

export class ProfileSync {
  private users = 0;
  private stop: (() => void) | null = null;
  /** True once the profile has been read from the log at least once. */
  private loaded = false;
  private profile: { activeLang: LangCode | null; a11y: A11yPrefs | null } = { activeLang: null, a11y: null };
  /** Local changes on their way into the log. While one is in flight its key is not overwritten. */
  private pending: Record<Key, number> = { activeLang: 0, a11y: 0 };
  /** True while the profile's value is being copied into the local store (so it is not echoed back). */
  private applying = false;
  private generation = 0;
  private lastTs = 0;

  constructor(
    private readonly services: Pick<Services, 'events' | 'engine'>,
    private readonly lang: LangBinding,
  ) {}

  /** Start (or keep) the bridge running. Returns a function that releases it. */
  retain = (): (() => void) => {
    this.users += 1;
    if (this.users === 1) this.start();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.users -= 1;
      if (this.users === 0) {
        this.stop?.();
        this.stop = null;
      }
    };
  };

  /** Whether the profile has been read yet. */
  get ready(): boolean {
    return this.loaded;
  }

  /** The learner chose a language: apply it here at once, and tell the profile. */
  setLang = (next: LangCode): void => {
    this.lang.apply(next);
    if (this.loaded && this.profile.activeLang === next) return;
    void this.write('activeLang', record.setActiveLang(next, this.stamp()));
  };

  /** Re-read the profile from the log and apply it. Resolves when the local copies are up to date. */
  async refresh(): Promise<void> {
    await this.read();
    this.reconcile();
  }

  private start(): void {
    const offEvents = this.services.events.subscribe((added) => {
      // An empty batch means "everything changed" (sign-in, sign-out, data cleared).
      if (added.length === 0 || added.some(isAccountPreference)) void this.refresh();
    });
    const offA11y = useA11yStore.subscribe((state, previous) => {
      if (this.applying || sameA11y(state.prefs, previous.prefs)) return;
      if (this.loaded && this.profile.a11y && sameA11y(state.prefs, this.profile.a11y)) return;
      void this.write('a11y', record.setA11y(previous.prefs, state.prefs, this.stamp()));
    });
    this.stop = () => {
      offEvents();
      offA11y();
      this.generation += 1; // drop any read still in flight
    };
    void this.refresh();
  }

  private async write(key: Key, events: NewEvent[]): Promise<void> {
    this.pending[key] += 1;
    try {
      await this.services.events.append(events);
      await this.read();
    } catch (error) {
      // The log could not be written (storage blocked or full). The choice still applies on
      // this device; it simply will not travel.
      console.error(error);
    } finally {
      this.pending[key] -= 1;
      this.reconcile();
    }
  }

  private async read(): Promise<void> {
    const generation = ++this.generation;
    const { events, engine } = this.services;
    let log: LearnEvent[];
    try {
      log = await events.all(null);
    } catch (error) {
      console.error(error);
      return;
    }
    if (generation !== this.generation) return;
    const profile = engine.profile(log);
    // The engine fills in defaults, so look at the log itself to know whether accessibility
    // preferences were ever written to the profile.
    const hasA11y = log.some((event) => event.type === 'profile.set' && event.key === 'a11y');
    this.profile = { activeLang: profile.activeLang, a11y: hasA11y ? profile.a11y : null };
    this.loaded = true;
  }

  private reconcile(): void {
    if (!this.loaded || this.users === 0) return;
    const { activeLang, a11y } = this.profile;
    if (this.pending.activeLang === 0 && activeLang && activeLang !== this.lang.get()) this.lang.apply(activeLang);
    if (this.pending.a11y === 0 && a11y && !sameA11y(a11y, useA11yStore.getState().prefs)) {
      this.applying = true;
      try {
        useA11yStore.getState().replace(a11y);
      } finally {
        this.applying = false;
      }
    }
  }

  /** Strictly increasing timestamps, so two quick changes replay in the order they were made. */
  private stamp(): number {
    this.lastTs = Math.max(Date.now(), this.lastTs + 1);
    return this.lastTs;
  }
}

const instances = new WeakMap<object, ProfileSync>();

/** The bridge for a set of services (created on first use). */
export function profileSyncFor(services: Pick<Services, 'events' | 'engine'>, lang: LangBinding): ProfileSync {
  let instance = instances.get(services);
  if (!instance) {
    instance = new ProfileSync(services, lang);
    instances.set(services, instance);
  }
  return instance;
}
