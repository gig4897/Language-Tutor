/**
 * The stream controller: one continuous loop, no chapters.
 *
 *   engine.nextActivity → tutor.realise → a renderer runs it → record(events) → next
 *
 * It is plain TypeScript (no React) so the ordering, prefetch, failure and resume rules can be
 * tested directly. What it guarantees:
 *
 *  - Truthful capabilities go to the engine every time a plan is made.
 *  - The model's latency is hidden: while the learner is in an activity, the next one that
 *    needs a model is planned and realised speculatively. When the activity ends, a fresh plan
 *    is made from the new state; the speculative one is used only if it is the same kind.
 *    Activities that run from the packs are always built from fresh state (it is instant).
 *  - If realising fails, the engine is asked again with that kind in its `avoid` list. When the
 *    model (or the network) was the trouble the learner gets an activity that needs no model and
 *    one quiet line saying what happened (the error's own hint); when the packs simply had no
 *    material for the kind, the stream moves on to another kind without a word.
 *  - What a retell, a shadowing round or a feedback activity builds on is handed to the tutor
 *    as `previous`, and is kept on the device so that it is still there after a reload.
 *  - Leaving mid-activity loses nothing: what was done is recorded with `completed: false`,
 *    at once when the app is still open, or on the next visit after a reload or a closed tab.
 *  - There is always a natural stopping point: after each activity the stream waits for
 *    "Keep going".
 */
import type {
  ActivityContent,
  ActivityKind,
  ActivityPlan,
  ContentRepo,
  Engine,
  EventStore,
  LangCode,
  LearnEvent,
  LearnerContext,
  LearnerState,
  LexEntry,
  NewEvent,
  Profile,
  Tutor,
} from '@/contracts';
import { record } from '@/engine';
import type { StreamDraft, StreamStorage, StreamStored } from './storage';
import { dayOf, kindLabel, minutesOf, summarise, traceFromLog } from './trace';
import type { TraceLine } from './trace';
import type { ActivityCarry, ActivityOutcome } from './types';

export interface Capabilities {
  /** A model connection is active. */
  hasModel: boolean;
  /** The learner can hear tutor audio (a voice exists and audio is not turned off). */
  canListen: boolean;
  /** The learner can answer aloud (speech input exists and the microphone is not turned off). */
  canSpeak: boolean;
}

export interface StreamEnv {
  engine: Engine;
  tutor: Tutor;
  content: ContentRepo;
  events: EventStore;
  /** Append events — `useLearner().record`. */
  record(events: NewEvent[]): Promise<void>;
  /** Whether a renderer exists for a kind. Kinds without one are offered politely and skipped. */
  hasRenderer(kind: ActivityKind): boolean;
  storage: StreamStorage;
  now?: () => number;
  /** A natural pause was reached (an activity just ended). */
  onPause?: () => void;
  /** How long opening the app waits for a model-made activity before starting from the packs instead. */
  graceMs?: number;
}

export interface ActiveActivity {
  plan: ActivityPlan;
  /** null when this kind has no renderer yet: nothing was realised. */
  content: ActivityContent | null;
  /** Learner state when the activity was planned. */
  state: LearnerState;
  context: LearnerContext;
  carry?: ActivityCarry;
  startedAt: number;
}

export type StreamStatus =
  | 'idle' // not started
  | 'starting' // reading the log, recording anything left from last time
  | 'preparing' // the learner asked for the next activity and it is not ready yet
  | 'active' // an activity is in front of the learner
  | 'between' // a natural stopping point: "Keep going" or stop
  | 'stopped' // the learner stopped for today
  | 'blocked'; // nothing can be prepared right now

export interface StreamSnapshot {
  status: StreamStatus;
  /** Today's finished activities, oldest first. */
  trace: TraceLine[];
  current: ActiveActivity | null;
  /** What comes next, once known, and whether it is ready to open. */
  upcoming: { plan: ActivityPlan; ready: boolean } | null;
  /** One quiet line about something that went wrong and what was done about it. */
  notice: string | null;
  /** Minutes the learner said they have for this sitting, if they said. */
  sittingMinutes: number | null;
  minutesLeft: number | null;
  /** The time they set has run out. */
  timeUp: boolean;
  blocked: { message: string; hint: string | null } | null;
  /** No activity has ever been finished in this language. */
  firstTime: boolean;
}

type Settled = { ok: true; content: ActivityContent | null } | { ok: false; error: unknown };

interface Prepared {
  plan: ActivityPlan;
  state: LearnerState;
  context: LearnerContext;
  result: Promise<Settled>;
  settled: Settled | null;
}

interface View {
  state: LearnerState;
  profile: Profile;
  lexicon: LexEntry[];
  context: LearnerContext;
  log: LearnEvent[];
}

/** On opening, how long a model-made first activity may take before something from the packs opens instead. */
export const OPENING_GRACE_MS = 400;

/** After a model failure, plan as if there were no model for this long, then try it again. */
export const MODEL_COOLDOWN_MS = 3 * 60_000;

/** A pack-only kind that could not be built is not attempted again for this long. */
export const RETRY_UNBUILDABLE_MS = 10 * 60_000;

/** How many other kinds are tried, one after another, when an activity cannot be built. */
const RECOVERY_ATTEMPTS = 6;

/** How many recent activities' content is kept for a later retell, shadow or feedback to build on. */
const REMEMBERED_CONTENTS = 6;

const INITIAL: StreamSnapshot = {
  status: 'idle',
  trace: [],
  current: null,
  upcoming: null,
  notice: null,
  sittingMinutes: null,
  minutesLeft: null,
  timeUp: false,
  blocked: null,
  firstTime: false,
};

function hintOf(error: unknown): string | null {
  const hint = (error as { hint?: unknown } | null)?.hint;
  return typeof hint === 'string' && hint.trim() ? hint.trim() : null;
}

function isModelTrouble(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'ModelError';
}

/** The tutor's own "this cannot be built" (`TutorError`), told apart from a model or network failure. */
function tutorTrouble(error: unknown): { code: string; avoid: boolean } | null {
  const e = error as { name?: unknown; code?: unknown; avoid?: unknown } | null;
  if (e?.name !== 'TutorError') return null;
  return { code: typeof e.code === 'string' ? e.code : '', avoid: e.avoid !== false };
}

const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

export class StreamController {
  private snapshot: StreamSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;

  private caps: Capabilities = { hasModel: false, canListen: false, canSpeak: false };
  private started = false;
  /** Open the next activity as soon as it is ready. */
  private wantActive = false;
  /** The view went away while an activity was on its way (or untouched): carry on when it returns. */
  private resumeOnAttach = false;

  private next: Prepared | null = null;
  private speculative: Prepared | null = null;
  private view: View | null = null;
  private lastPlan: ActivityPlan | undefined;
  private lastContent: ActivityContent | null = null;
  /** Content of this sitting's recent activities, by activity id — what a retell, shadow or feedback builds on. */
  private readonly contents = new Map<string, ActivityContent>();
  private carry: ActivityCarry | undefined;
  /** What the current activity would record if the learner left now (from the renderer). */
  private partial: NewEvent[] | null = null;
  private description: string | null = null;
  /** Active time of the current activity as counted by the host, for renderers that report nothing. */
  private hostMs = 0;
  private stored: StreamStored;
  private sittingEndsAt: number | null = null;
  private modelCooldownUntil = 0;
  /** Bumped whenever what comes next is re-planned, so superseded async work is dropped. */
  private epoch = 0;
  /** A plan for what comes next is being made or realised. */
  private planning = false;
  /** Kinds that could not be built lately, and when. */
  private readonly unbuildable = new Map<ActivityKind, number>();

  constructor(
    private readonly env: StreamEnv,
    readonly lang: LangCode,
  ) {
    this.now = env.now ?? Date.now;
    this.stored = { day: dayOf(this.now()), summaries: {}, draft: null };
  }

  /* ───────────────────────────── store ───────────────────────────── */

  getSnapshot = (): StreamSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<StreamSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch, minutesLeft: this.minutesLeft() };
    for (const listener of this.listeners) listener();
  }

  /* ───────────────────────────── lifecycle ───────────────────────────── */

  /** What the engine may plan for right now. Call whenever it changes. */
  setCapabilities(caps: Capabilities): void {
    const changed = caps.hasModel !== this.caps.hasModel || caps.canListen !== this.caps.canListen || caps.canSpeak !== this.caps.canSpeak;
    this.caps = caps;
    if (!changed || !this.started) return;
    const { status } = this.snapshot;
    // What comes next was planned for different abilities: plan it again. An activity already
    // in front of the learner is left alone.
    if (status === 'between' || status === 'stopped' || status === 'blocked') {
      if (status === 'blocked') this.wantActive = true;
      void this.prepareNext();
    }
  }

  /** The stream is on screen. The first call starts it and opens the first activity. */
  attach(): void {
    if (!this.started) {
      this.started = true;
      this.wantActive = true;
      void this.boot();
      return;
    }
    if (this.resumeOnAttach) {
      this.resumeOnAttach = false;
      this.wantActive = true;
      this.tryActivate();
    }
  }

  /** The stream left the screen (another tab of the app, a language switch). */
  detach(): void {
    if (this.snapshot.status === 'active') {
      void this.leave('away');
    } else if (this.wantActive) {
      this.wantActive = false;
      this.resumeOnAttach = true;
    }
  }

  private async boot(): Promise<void> {
    this.set({ status: 'starting' });
    try {
      let view = await this.derive();
      const now = this.now();
      const saved = this.env.storage.load(this.lang);
      if (saved) this.stored = saved.day === dayOf(now) ? saved : { day: dayOf(now), summaries: {}, draft: saved.draft };
      // What the last few activities were made of, so a retell, shadow or feedback planned
      // after a reload still has the text (or the conversation) it builds on.
      for (const { id, content } of this.env.storage.loadContents?.(this.lang) ?? []) this.contents.set(id, content);

      // Something was left unfinished when the page last closed: record it, then start clean.
      const draft = this.stored.draft;
      if (draft && draft.events.length > 0) {
        await this.env.record(draft.events);
        if (draft.summary) this.stored.summaries[draft.plan.id] = draft.summary;
        view = await this.derive();
      }
      this.stored.draft = null;
      this.persist();

      this.set({
        trace: traceFromLog(view.log, this.lang, now, this.stored.summaries),
        firstTime: !view.log.some((event) => event.type === 'activity.completed' && event.lang === this.lang),
      });
      await this.prepareNext(view, true);
    } catch (error) {
      this.block(error);
    }
  }

  /* ───────────────────────────── planning ───────────────────────────── */

  private capabilities(): Capabilities {
    return { ...this.caps, hasModel: this.caps.hasModel && this.now() >= this.modelCooldownUntil };
  }

  private minutesLeft(): number | null {
    if (this.sittingEndsAt === null) return null;
    return Math.max(0, Math.round((this.sittingEndsAt - this.now()) / 60_000));
  }

  /** Learner state straight from the event log, so it never lags behind what was just recorded. */
  private async derive(): Promise<View> {
    const { engine, events, content } = this.env;
    const [log, lexicon] = await Promise.all([events.all(this.lang), content.lexicon(this.lang)]);
    const now = this.now();
    const state = engine.reduce(this.lang, log, lexicon, now);
    const profile = engine.profile(log);
    const context = engine.learnerContext(state, profile, lexicon, now);
    this.view = { state, profile, lexicon, context, log };
    return this.view;
  }

  /** Kinds that could not be built a moment ago: the engine is told not to plan them just yet. */
  private avoiding(): ActivityKind[] {
    const now = this.now();
    const kinds: ActivityKind[] = [];
    for (const [kind, failedAt] of this.unbuildable) {
      if (now - failedAt < RETRY_UNBUILDABLE_MS) kinds.push(kind);
      else this.unbuildable.delete(kind);
    }
    return kinds;
  }

  private planFrom(view: View, override: Partial<Capabilities> = {}, previous: ActivityPlan | undefined = this.lastPlan, avoid: readonly ActivityKind[] = this.avoiding()): Promise<ActivityPlan> {
    const minutesLeft = this.minutesLeft();
    return this.env.engine.nextActivity({
      state: view.state,
      profile: view.profile,
      content: this.env.content,
      now: this.now(),
      ...this.capabilities(),
      ...override,
      ...(minutesLeft === null ? {} : { minutesLeft }),
      ...(previous ? { previous } : {}),
      ...(avoid.length > 0 ? { avoid: [...avoid] } : {}),
    });
  }

  /**
   * The earlier activity a plan builds on: the one its seed names, else the one just before
   * it — from this sitting, or (after a reload) from what was kept on the device.
   */
  private previousFor(plan: ActivityPlan, justBefore: ActivityContent | null): ActivityContent | undefined {
    const named = plan.seed.previousActivityId ? this.contents.get(plan.seed.previousActivityId) : undefined;
    return named ?? justBefore ?? undefined;
  }

  private prepare(plan: ActivityPlan, view: View, justBefore: ActivityContent | null = this.lastContent): Prepared {
    const prepared: Prepared = { plan, state: view.state, context: view.context, settled: null, result: Promise.resolve({ ok: true, content: null }) };
    const previous = this.previousFor(plan, justBefore);
    const run = async (): Promise<Settled> => {
      // No renderer for this kind yet: do not spend a model call on content nobody can show.
      if (!this.env.hasRenderer(plan.kind)) return { ok: true, content: null };
      try {
        const { tutor } = this.env;
        const content = previous ? await tutor.realise(plan, view.state, view.context, previous) : await tutor.realise(plan, view.state, view.context);
        return { ok: true, content };
      } catch (error) {
        return { ok: false, error };
      }
    };
    prepared.result = run().then((settled) => {
      prepared.settled = settled;
      return settled;
    });
    return prepared;
  }

  /**
   * Decide and build what comes next, from the state as it is now. With `instant` (opening the
   * app), a model-made activity that is not ready yet does not hold the learner up: something
   * from the packs opens at once and the model's work becomes what comes after it.
   */
  private async prepareNext(given?: View, instant = false): Promise<void> {
    const epoch = ++this.epoch;
    this.next = null;
    this.planning = true;
    this.set({ upcoming: null, blocked: null, ...(this.snapshot.status === 'blocked' ? { status: 'preparing' as const } : {}) });
    try {
      const view = given ?? (await this.derive());
      if (epoch !== this.epoch) return;
      const fresh = await this.planFrom(view);
      if (epoch !== this.epoch) return;
      // The speculative activity was planned before the last one was recorded. It stands in for
      // the fresh plan only when it is the same kind of thing and was the expensive kind to make.
      const speculative = this.speculative;
      this.speculative = null;
      const reuse = speculative && speculative.plan.kind === fresh.kind && fresh.needsModel && speculative.plan.needsModel;
      // (A kind that could not be built a moment ago is in the `avoid` list the engine was given.
      // If it comes back all the same, there was nothing else to offer, and it is tried again.)
      const prepared = reuse ? speculative : this.prepare(fresh, view);
      this.next = prepared;
      this.publishNext();
      if (instant && prepared.plan.needsModel) {
        // Give it a moment (it may come straight from the packs); past that, do not make the learner wait.
        await Promise.race([prepared.result, new Promise((resolve) => setTimeout(resolve, this.env.graceMs ?? OPENING_GRACE_MS))]);
        if (epoch !== this.epoch) return;
        if (!prepared.settled) {
          await this.fillIn();
          return;
        }
      }
      await this.settleNext(prepared, view, epoch);
    } catch (error) {
      if (epoch === this.epoch) this.block(error);
    } finally {
      if (epoch === this.epoch) this.planning = false;
    }
  }

  /** Wait for what comes next to be built; open it if the learner is waiting, recover if it failed. */
  private async settleNext(prepared: Prepared, view: View, epoch: number): Promise<void> {
    const settled = await prepared.result;
    if (epoch !== this.epoch || this.next !== prepared) return;
    if (settled.ok) {
      this.publishNext();
      this.tryActivate();
    } else {
      await this.recover(prepared.plan, settled.error, view, epoch);
    }
  }

  /**
   * The model is still writing what comes next. Rather than wait, open something that runs from
   * the packs now; the model's activity is kept and offered after it. If the packs have nothing
   * to offer, carry on waiting.
   */
  private async fillIn(): Promise<void> {
    const pending = this.next;
    const view = this.view;
    if (!pending || pending.settled || !pending.plan.needsModel || !view) return;
    const epoch = ++this.epoch;
    this.planning = true;
    try {
      const plan = await this.planFrom(view, { hasModel: false });
      if (epoch !== this.epoch) return;
      const nothing = plan.needsModel || (plan.kind === 'review' && plan.reviewItemIds.length + plan.newItemIds.length === 0);
      const prepared = nothing ? null : this.prepare(plan, view);
      const settled = prepared ? await prepared.result : null;
      if (epoch !== this.epoch) return;
      if (!prepared || !settled?.ok) {
        await this.settleNext(pending, view, epoch);
        return;
      }
      this.speculative = pending;
      this.next = prepared;
      this.publishNext();
      this.tryActivate();
    } catch (error) {
      if (epoch === this.epoch) this.block(error);
    } finally {
      if (epoch === this.epoch) this.planning = false;
    }
  }

  /** "Practise something else meanwhile" — while a model-made activity is being written. */
  meanwhile = (): void => {
    this.wantActive = true;
    void this.fillIn();
  };

  /**
   * Realising failed. The engine is asked again with the kind that failed in its `avoid` list,
   * until something can be built.
   *
   *  - The model (or the network) was the trouble: plan without a model for a while, and say so
   *    in one line with the error's own hint.
   *  - The tutor said the kind cannot be built right now (`TutorError`, e.g. "not enough
   *    material" for a fluency activity): there is nothing for the learner to do about it, so
   *    the stream just carries on with another kind, and does not try that one again for a while.
   *
   * A kind the engine returns although it is on the list means it had nothing else to offer.
   */
  private async recover(failed: ActivityPlan, error: unknown, view: View, epoch: number): Promise<void> {
    const hint = hintOf(error);
    const label = kindLabel(failed.kind, this.lang).toLowerCase();
    const notice = failed.needsModel || isModelTrouble(error) ? `The ${label} could not be prepared just now. ${hint ? `${sentence(hint)} ` : ''}Here is something that needs no model instead.` : null;

    // For this round only; what should stay off the menu for longer goes into `unbuildable`.
    const avoid = new Set<ActivityKind>(this.avoiding());
    let withoutModel = false;
    const note = (plan: ActivityPlan, problem: unknown) => {
      const now = this.now();
      avoid.add(plan.kind);
      const tutor = tutorTrouble(problem);
      if (isModelTrouble(problem)) {
        this.modelCooldownUntil = now + MODEL_COOLDOWN_MS;
        withoutModel = true;
      } else if (tutor?.code === 'needs-model' || (plan.needsModel && !tutor)) {
        withoutModel = true;
      }
      // The packs (or the learner's own material) cannot carry this kind yet: leave it be for a
      // while. A model's bad day is covered by the cooldown instead, so that the kind comes
      // straight back when the model does.
      if (!isModelTrouble(problem) && (tutor ? tutor.avoid : !plan.needsModel)) this.unbuildable.set(plan.kind, now);
    };
    note(failed, error);

    let lastError = error;
    for (let attempt = 0; attempt < RECOVERY_ATTEMPTS; attempt++) {
      const plan = await this.planFrom(view, withoutModel ? { hasModel: false } : {}, failed, [...avoid]);
      if (epoch !== this.epoch) return;
      if (avoid.has(plan.kind)) break; // the engine has nothing else to offer
      const prepared = this.prepare(plan, view);
      const settled = await prepared.result;
      if (epoch !== this.epoch) return;
      if (settled.ok) {
        this.next = prepared;
        if (notice) this.set({ notice });
        this.publishNext();
        this.tryActivate();
        return;
      }
      lastError = settled.error;
      note(plan, settled.error);
    }
    this.block(lastError);
  }

  private block(error: unknown): void {
    if (import.meta.env?.DEV && error) console.error(error);
    this.next = null;
    this.set({
      status: 'blocked',
      current: null,
      upcoming: null,
      blocked: { message: 'Nothing could be prepared just now.', hint: hintOf(error) },
    });
  }

  private publishNext(): void {
    const next = this.next;
    this.set({ upcoming: next ? { plan: next.plan, ready: next.settled?.ok === true } : null });
  }

  /** While the learner is busy, get the next model-made activity under way. */
  private speculate(current: ActiveActivity): void {
    // Something the model is already writing was carried over (see fillIn): that is the head start.
    if (this.speculative) return;
    const view = this.view;
    // A live conversation is already using the model, and what follows it depends on how it goes.
    if (!view || !this.capabilities().hasModel || current.plan.kind === 'task') return;
    void (async () => {
      try {
        const plan = await this.planFrom(view, {}, current.plan);
        if (this.snapshot.current !== current) return;
        if (!plan.needsModel || !this.env.hasRenderer(plan.kind)) return;
        this.speculative = this.prepare(plan, view, current.content);
      } catch {
        // Speculation is only a head start; the real plan is made when the activity ends.
      }
    })();
  }

  /* ───────────────────────────── moving through the stream ───────────────────────────── */

  private tryActivate(): void {
    if (!this.wantActive) return;
    const next = this.next;
    if (!next || next.settled?.ok !== true) {
      if (this.snapshot.status !== 'blocked') this.set({ status: 'preparing', current: null });
      return;
    }
    this.wantActive = false;
    this.next = null;
    this.partial = null;
    this.description = null;
    this.hostMs = 0;
    const carry = this.carry;
    this.carry = undefined;
    const current: ActiveActivity = { plan: next.plan, content: next.settled.content, state: next.state, context: next.context, startedAt: this.now(), ...(carry ? { carry } : {}) };
    if (current.content) {
      this.contents.delete(current.plan.id);
      this.contents.set(current.plan.id, current.content);
      while (this.contents.size > REMEMBERED_CONTENTS) this.contents.delete(this.contents.keys().next().value as string);
      this.env.storage.saveContents?.(
        this.lang,
        [...this.contents].map(([id, content]) => ({ id, content })),
      );
    }
    this.set({ status: 'active', current, upcoming: null, blocked: null, timeUp: false });
    this.speculate(current);
  }

  /** "Keep going" (also: resume after stopping for today). */
  keepGoing = (): void => {
    if (this.snapshot.status === 'active') return;
    this.wantActive = true;
    this.tryActivate();
    if (!this.next && !this.planning && this.started) void this.prepareNext();
  };

  /** Stop for today. What comes next stays prepared, so picking the thread up again is instant. */
  stop = (): void => {
    if (this.snapshot.status === 'active') return;
    this.wantActive = false;
    this.resumeOnAttach = false;
    this.set({ status: 'stopped' });
  };

  /** Nothing could be prepared: try again from scratch. */
  retry = (): void => {
    this.modelCooldownUntil = 0;
    this.unbuildable.clear();
    this.wantActive = true;
    this.set({ status: 'preparing', blocked: null, notice: null });
    void this.prepareNext();
  };

  dismissNotice = (): void => {
    if (this.snapshot.notice) this.set({ notice: null });
  };

  /** One tap, never a setting: how long the learner has for this sitting (null clears it). */
  setSitting = (minutes: number | null): void => {
    this.sittingEndsAt = minutes === null ? null : this.now() + minutes * 60_000;
    this.set({ sittingMinutes: minutes, timeUp: false });
    const { status } = this.snapshot;
    const next = this.next;
    // Re-plan only if what is waiting no longer fits the time.
    if ((status === 'between' || status === 'stopped') && minutes !== null && next && next.plan.estMinutes > minutes) void this.prepareNext();
  };

  /* ───────────────────────────── the activity in front of the learner ───────────────────────────── */

  /**
   * From the renderer, after each step: the events that should be recorded if the learner left
   * right now (built with the `record.*` helpers, `completed: false`). Saved synchronously.
   */
  checkpoint = (events: NewEvent[]): void => {
    const current = this.snapshot.current;
    if (!current) return;
    this.partial = events;
    this.saveDraft(current, events);
  };

  /** From the renderer: the specific one-line result so far ("12 words, 10 recalled first time"). */
  describe = (summary: string): void => {
    if (this.snapshot.current) this.description = summary.trim() || null;
  };

  /**
   * From the host, every so often while the activity is visible: active time so far. Keeps a
   * minimal draft for renderers that report nothing themselves, so their time still counts.
   */
  tick = (activeMs: number): void => {
    const current = this.snapshot.current;
    if (!current) return;
    this.hostMs = activeMs;
    if (!this.partial) this.saveDraft(current, record.activityFinished({ plan: current.plan, ms: activeMs, completed: false }));
  };

  private saveDraft(current: ActiveActivity, events: NewEvent[]): void {
    const { id, kind, strand, lang } = current.plan;
    const draft: StreamDraft = { plan: { id, kind, strand, lang }, events, savedAt: this.now() };
    draft.summary = this.description ? `${this.description} · set aside` : summarise(kind, events, false);
    this.stored.draft = draft;
    this.persist();
  }

  private persist(): void {
    this.env.storage.save(this.lang, this.stored);
  }

  /** The renderer's `onDone`. */
  finish = (outcome: ActivityOutcome): void => {
    const current = this.snapshot.current;
    if (!current) return;
    void this.conclude(current, outcome.events, outcome.completed, outcome.carry);
  };

  /**
   * Leave the current activity. 'skip': the learner said "Not now" — it is recorded as left.
   * 'away': the stream went off screen — what was done is recorded; if nothing was, the
   * activity simply waits for them.
   */
  leave = async (reason: 'skip' | 'away'): Promise<void> => {
    const current = this.snapshot.current;
    if (!current) return;
    let events = this.partial ?? (this.stored.draft?.plan.id === current.plan.id ? this.stored.draft.events : null);
    if (!events && reason === 'skip') events = record.activityFinished({ plan: current.plan, ms: this.hostMs, completed: false });
    if (!events) {
      this.epoch++;
      this.next = {
        plan: current.plan,
        state: current.state,
        context: current.context,
        settled: { ok: true, content: current.content },
        result: Promise.resolve({ ok: true, content: current.content }),
      };
      this.carry = current.carry;
      this.resumeOnAttach = true;
      this.set({ status: 'between', current: null, upcoming: { plan: current.plan, ready: true } });
      return;
    }
    await this.conclude(current, events, false, undefined);
  };

  private async conclude(current: ActiveActivity, events: NewEvent[], completed: boolean, carry: ActivityCarry | undefined): Promise<void> {
    const { plan } = current;
    const now = this.now();
    const done = events.find((event) => event.type === 'activity.completed');
    const ms = done?.type === 'activity.completed' ? done.ms : now - current.startedAt;
    const described = this.description ? (completed ? this.description : `${this.description} · set aside`) : null;
    const line: TraceLine = {
      id: plan.id,
      kind: plan.kind,
      label: kindLabel(plan.kind, this.lang),
      summary: described ?? summarise(plan.kind, events, completed),
      minutes: minutesOf(ms),
      completed,
      ts: now,
    };

    // Fold it into the thread at once; keep the events as a draft until they are safely stored.
    if (this.stored.day !== dayOf(now)) this.stored = { day: dayOf(now), summaries: {}, draft: null };
    // Kept for today, so the line reads the same after a reload as it does now.
    this.stored.summaries[plan.id] = line.summary;
    const { id, kind, strand, lang } = plan;
    this.stored.draft = events.length > 0 ? { plan: { id, kind, strand, lang }, events, savedAt: now, summary: line.summary } : null;
    this.persist();
    this.partial = null;
    this.description = null;
    this.lastPlan = plan;
    this.lastContent = current.content;
    this.carry = carry;
    this.wantActive = false;
    this.resumeOnAttach = false;
    const today = dayOf(now);
    this.set({
      status: 'between',
      current: null,
      upcoming: null,
      notice: null,
      firstTime: false,
      trace: [...this.snapshot.trace.filter((entry) => dayOf(entry.ts) === today && entry.id !== plan.id), line],
      timeUp: this.sittingEndsAt !== null && now >= this.sittingEndsAt - 30_000,
    });

    let saved = true;
    try {
      if (events.length > 0) await this.env.record(events);
      this.stored.draft = null;
      this.persist();
    } catch (error) {
      saved = false;
      if (import.meta.env?.DEV) console.error(error);
    }
    this.env.onPause?.();
    await this.prepareNext();
    if (!saved) this.set({ notice: 'That could not be saved on this device just now. It is kept, and will be saved the next time you open the app.' });
  }
}
