/**
 * The learner's derived state, shared by every screen.
 *
 * The event log is the source of truth. This store keeps the active language's events in
 * memory, replays them through the engine whenever they change (appended here, pulled from
 * another device, or an account switch), and exposes the result:
 *
 *   const { state, profile, lexicon, ready, record } = useLearner();
 *   await record(engineRecord.review({ ... }));   // append events → state updates
 *
 * Screens never build events by hand: pass what the engine's `record.*` helpers return.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { LangCode, LearnEvent, LearnerState, LexEntry, NewEvent, Profile } from '@/contracts';
import { DEFAULT_A11Y } from '@/contracts';
import { useActiveLang } from '../hooks';
import { useServices } from '../services';
import type { Services } from '../services';

export interface LearnerSnapshot {
  lang: LangCode;
  /** null until the first replay for this language has finished. */
  state: LearnerState | null;
  profile: Profile;
  lexicon: LexEntry[];
  ready: boolean;
  /** Set when the language's packs could not be loaded (e.g. first visit while offline). */
  error: string | null;
}

const EMPTY_PROFILE: Profile = { activeLang: null, reason: '', interests: [], weeklyGoalDays: 5, startedLevel: {}, a11y: DEFAULT_A11Y };

const order = (a: LearnEvent, b: LearnEvent) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

class LearnerController {
  private snapshot: LearnerSnapshot;
  private listeners = new Set<() => void>();
  private events: LearnEvent[] = [];
  private seen = new Set<string>();
  private generation = 0;
  private scheduled = false;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly services: Services, lang: LangCode) {
    this.snapshot = { lang, state: null, profile: EMPTY_PROFILE, lexicon: [], ready: false, error: null };
  }

  getSnapshot = (): LearnerSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.start();
    return () => {
      this.listeners.delete(listener);
    };
  };

  private start() {
    this.unsubscribe ??= this.services.events.subscribe((added) => {
      if (added.length === 0) {
        void this.load(this.snapshot.lang);
        return;
      }
      let changed = false;
      for (const event of added) {
        if (this.seen.has(event.id)) continue;
        if (event.lang !== null && event.lang !== this.snapshot.lang) continue;
        this.seen.add(event.id);
        this.events.push(event);
        changed = true;
      }
      if (changed) this.schedule();
    });
    void this.load(this.snapshot.lang);
  }

  setLang(lang: LangCode) {
    if (lang === this.snapshot.lang && (this.snapshot.ready || this.generation > 0)) return;
    void this.load(lang);
  }

  /** Read the log and the lexicon for a language, then replay. */
  private async load(lang: LangCode) {
    const generation = ++this.generation;
    if (lang !== this.snapshot.lang) this.set({ lang, state: null, lexicon: [], ready: false, error: null });
    const { events, content, tools } = this.services;
    try {
      const [log, lexicon] = await Promise.all([events.all(lang), content.lexicon(lang)]);
      if (generation !== this.generation) return;
      void tools.preload?.(lang);
      this.events = [...log];
      this.seen = new Set(log.map((event) => event.id));
      this.set({ lexicon, error: null });
      this.replay();
    } catch (error) {
      if (generation !== this.generation) return;
      console.error(error);
      this.set({ ready: true, error: 'This language could not be loaded. Check your connection and try again.' });
    }
  }

  /** Coalesce bursts of events (a sync pull can deliver hundreds) into one replay. */
  private schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.replay();
    });
  }

  private replay() {
    const { engine } = this.services;
    this.events.sort(order);
    const now = Date.now();
    const state = engine.reduce(this.snapshot.lang, this.events, this.snapshot.lexicon, now);
    const profile = engine.profile(this.events);
    this.set({ state, profile, ready: true });
  }

  private set(patch: Partial<LearnerSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Append events and wait until the derived state reflects them. */
  record = async (events: NewEvent[]): Promise<void> => {
    if (events.length === 0) return;
    await this.services.events.append(events);
    // The store's subscription has queued a replay; let it run before resolving.
    await Promise.resolve();
    await Promise.resolve();
  };

  /** Re-derive with a fresh clock (due dates and the confidence band move with time). */
  refresh = (): void => {
    if (this.snapshot.ready && !this.snapshot.error) this.replay();
  };

  retry = (): void => {
    void this.load(this.snapshot.lang);
  };
}

const controllers = new WeakMap<Services, LearnerController>();

function controllerFor(services: Services, lang: LangCode): LearnerController {
  let controller = controllers.get(services);
  if (!controller) {
    controller = new LearnerController(services, lang);
    controllers.set(services, controller);
  }
  return controller;
}

export interface Learner extends LearnerSnapshot {
  record(events: NewEvent[]): Promise<void>;
  refresh(): void;
  retry(): void;
}

/** The active language's learner state. Safe to call from any number of components. */
export function useLearner(): Learner {
  const services = useServices();
  const { lang } = useActiveLang();
  const controller = controllerFor(services, lang);
  useEffect(() => controller.setLang(lang), [controller, lang]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { ...snapshot, record: controller.record, refresh: controller.refresh, retry: controller.retry };
}
