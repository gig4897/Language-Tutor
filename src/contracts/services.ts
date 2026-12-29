/**
 * Service interfaces that connect the teams' modules. Each is implemented once in its owning
 * directory and consumed everywhere else ONLY through these types, so modules can be built and
 * tested independently.
 */
import type { ActivityContent, ActivityKind, ActivityPlan, LearnerContext, LensResult, Sentence, TaskContent, TaskDebrief, TaskTurnResult, TextToken } from './activity';
import type { ContentRepo, LexEntry } from './content';
import type { LangCode } from './languages';
import type { LearnEvent, LearnerState, NewEvent, ProductionMeasures, Profile } from './learner';
import type { ChatMessage, TutorModel } from './model';

/* ─────────────── language tooling (src/lang) ─────────────── */

/** A learner-independent token: surface form resolved to candidate lexical items. */
export interface RawToken {
  surface: string;
  isWord: boolean;
  /** Candidate lemma ids from the lexicon, best first (empty if not in the core lexicon). */
  itemIds: string[];
  rom?: string;
}

export interface LanguageTools {
  /**
   * Split text into tokens and lemmatise against the core lexicon. Chinese is segmented by
   * longest match against the lexicon/dictionary; other languages by Intl.Segmenter + form index.
   */
  tokenize(lang: LangCode, text: string): Promise<RawToken[]>;
  /** Romanise text (pinyin with tone marks; Devanagari/Bengali transliteration). Arabic needs vowelled input. */
  romanize(lang: LangCode, text: string): Promise<string | undefined>;
  /** Normalise for answer checking: case, accents policy, punctuation, Arabic diacritics, width. */
  normalize(lang: LangCode, text: string): string;
  /** Lenient answer comparison (typo distance scaled to length; accent slips flagged not failed). */
  compare(lang: LangCode, expected: string[], given: string): { correct: boolean; close: boolean; accentOnly: boolean };
  /**
   * Load a language's lexicon indexes ahead of time. `normalize` / `compare` are synchronous, so
   * call this once when the learner picks a language (e.g. zh pinyin answers need it).
   */
  preload?(lang: LangCode): Promise<void>;
}

/* ─────────────── event storage + sync (src/data) ─────────────── */

export interface EventStore {
  /** Append events (envelope fields are filled in) and notify subscribers. */
  append(events: NewEvent[]): Promise<LearnEvent[]>;
  /**
   * Events of the current owner in replay order (ts, id). `all(lang)` returns that language's
   * events PLUS account-level events (lang null); `all(null)` returns account-level events only.
   */
  all(lang: LangCode | null): Promise<LearnEvent[]>;
  count(): Promise<number>;
  /**
   * The listener receives events that just became visible: appended locally, pulled from another
   * device (possibly older than what is already there), or revealed by an account switch. An
   * empty array means "reload everything".
   */
  subscribe(listener: (added: LearnEvent[]) => void): () => void;
  /** Stable id of this device. */
  deviceId(): Promise<string>;
}

export interface SyncStatus {
  state: 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error';
  /** Events not yet pushed. */
  pending: number;
  lastSyncedAt: number | null;
  error?: string;
}

export interface SyncEngine {
  status(): SyncStatus;
  /** Push local events, pull remote ones. Safe to call often; coalesces. */
  syncNow(): Promise<SyncStatus>;
  subscribe(listener: (status: SyncStatus) => void): () => void;
}

export interface Account {
  id: string;
  email: string;
  name?: string;
}

export interface AuthClient {
  current(): Promise<Account | null>;
  signUp(email: string, password: string, name?: string): Promise<Account>;
  signIn(email: string, password: string): Promise<Account>;
  signOut(): Promise<void>;
  /**
   * Permanently delete the account and all synced data. If the sign-in is more than a day old
   * the server requires the password again (rejects with code 'reauth_required' without it).
   */
  deleteAccount(password?: string): Promise<void>;
  subscribe(listener: (account: Account | null) => void): () => void;
}

/* ─────────────── data ownership (src/data) ─────────────── */

/**
 * What the server that served this app offers. The project runs no central service: the public
 * site is the app only (no server at all), and a learner who wants sync runs their own server,
 * which then serves the app, the sync API and a pass-through to their model from one origin.
 */
export interface ServerInfo {
  /** False when the app is hosted statically with no API (app-only mode). */
  available: boolean;
  /** Household accounts and sync between devices. */
  sync: boolean;
  /** A same-origin pass-through to the household's own model server, at `/api/model/v1`. */
  model: boolean;
  /** A same-origin pass-through to a self-hosted speech server, at `/api/speech/v1`. */
  speech: boolean;
  /**
   * Providers (preset ids) whose requests whatever served this app passes on, with the learner's
   * own key, because the provider refuses requests from web pages (`ProviderPreset.needsRelay`).
   * The public site does this too: it is the one thing it does besides serving files.
   */
  relays?: string[];
  /** Whether this server still accepts new accounts (its owner can close sign-ups). */
  signup?: boolean;
  version?: string;
}

/** The learner's data is theirs: they can take it, move it and erase it without anyone's help. */
export interface DataPortability {
  /** Everything stored for the current learner on this device, as one JSON document. */
  exportAll(): Promise<Blob>;
  /** Merge an export into this device (set union by event id — safe to repeat). */
  importAll(file: Blob): Promise<{ added: number; total: number }>;
  /** Erase everything this app stored on this device: events, saved keys, cached packs. */
  eraseDevice(): Promise<void>;
}

/* ─────────────── learning engine (src/engine) ─────────────── */

/**
 * Besides this interface, src/engine exports a `record` namespace of pure helpers that turn an
 * activity outcome into the events to append (one helper per activity kind, plus lookups and
 * lens captures). UI code MUST use those helpers instead of hand-building events, so that what
 * counts as evidence is decided in exactly one place.
 */
export interface Engine {
  /** Fold the full event log for one language into learner state (pure, deterministic). */
  reduce(lang: LangCode, events: LearnEvent[], lexicon: LexEntry[], now: number): LearnerState;
  /** Fold account-level events into the profile. */
  profile(events: LearnEvent[]): Profile;
  /**
   * Decide what the learner should do next. `avoid` lists kinds that cannot run right now
   * (e.g. no model connected, no microphone) so the engine picks the best alternative.
   */
  nextActivity(input: {
    state: LearnerState;
    profile: Profile;
    content: ContentRepo;
    now: number;
    hasModel: boolean;
    canListen: boolean;
    canSpeak: boolean;
    /** Minutes the learner has left in this sitting, if they said. */
    minutesLeft?: number;
    /** Kind of the activity just finished, to keep the stream varied. */
    previous?: ActivityPlan;
    /** Kinds that must not be planned right now (e.g. one that just failed to build). */
    avoid?: ActivityKind[];
  }): Promise<ActivityPlan>;
  /** The compact learner description handed to the model. */
  learnerContext(state: LearnerState, profile: Profile, lexicon: LexEntry[], now?: number): LearnerContext;
  /**
   * Probability (0..1) that the learner knows a lexical item right now: from its memory state
   * if it has one, otherwise from ability versus the item's difficulty `b` — so a learner
   * placed at B1 is not treated as knowing nothing.
   */
  pKnown(state: LearnerState, itemId: string, b: number, now: number): number;
  /** pKnown ≥ 0.85. This is what the coverage checker counts as known. */
  isKnown(state: LearnerState, itemId: string, b: number, now: number): boolean;
  /** Share of word tokens that are known; glossed new items are excluded from the count. */
  coverage(tokens: TextToken[]): number;
  /** Events to emit for a quick placement (self-report + short adaptive vocab probe). */
  placementEvents(input: { lang: LangCode; selfReport: 'new' | string; probe?: Array<{ rank: number; known: boolean }> }): NewEvent[];
}

/* ─────────────── tutor brain (src/tutor) ─────────────── */

export interface TutorDeps {
  model: TutorModel | null;
  content: ContentRepo;
  tools: LanguageTools;
  engine: Engine;
}

export interface Tutor {
  /**
   * Turn a plan into content. Uses the model when the plan needs one; otherwise (or if the
   * model fails) builds the activity deterministically from the packs. Generated text is
   * always verified with the coverage checker and repaired or glossed before it is returned.
   */
  realise(plan: ActivityPlan, state: LearnerState, context: LearnerContext, previous?: ActivityContent): Promise<ActivityContent>;
  /** One learner turn in a live task. Streams the reply text via onDelta as it arrives. */
  taskTurn(input: {
    task: TaskContent;
    history: ChatMessage[];
    learnerSaid: string;
    state: LearnerState;
    context: LearnerContext;
    onDelta?: (text: string) => void;
    /**
     * Called once the tutor's line has finished streaming. The promise may resolve up to about
     * ten seconds later (the goal check): re-enable the learner's input on this signal, not on
     * the promise.
     */
    onReplyEnd?: () => void;
    signal?: AbortSignal;
  }): Promise<TaskTurnResult>;
  /** After a task: choose ≤3 errors, grade the production (two passes), find something specific that went well. */
  debrief(input: {
    task: TaskContent;
    history: ChatMessage[];
    state: LearnerState;
    context: LearnerContext;
    /** True if the learner spoke (rather than typed) their turns. */
    spoken?: boolean;
    /** Speaking time and pauses across the learner's turns, when spoken. */
    timing?: { durationMs: number; pausesMs?: number[]; pauseRatio?: number };
  }): Promise<TaskDebrief>;
  /** Camera: read text or name an object in the frame. */
  lens(input: { mode: 'text' | 'object'; imageDataUrl: string; lang: LangCode; state: LearnerState; signal?: AbortSignal }): Promise<LensResult>;
  /**
   * Grade one piece of free production (a retell, a written answer) against the
   * CEFR-anchored rubric: two independent passes when a model is connected, measures only
   * (confidence 0) when not. Cheaper than `debrief`, which is for whole task conversations.
   */
  gradeProduction(input: {
    lang: LangCode;
    text: string;
    /** What the learner was asked to do, in English. */
    prompt?: string;
    skill: 'speaking' | 'writing';
    state: LearnerState;
    context: LearnerContext;
    timing?: { durationMs: number; pausesMs?: number[]; pauseRatio?: number };
    signal?: AbortSignal;
  }): Promise<{ level: number; confidence: number; measures: ProductionMeasures }>;
  /** Tokenise + gloss arbitrary target-language text against the learner model (for tap-to-gloss). */
  annotate(lang: LangCode, text: string, state: LearnerState, en?: string): Promise<Sentence>;
  /** A short, grounded answer to "why?" about a sentence — uses the vetted grammar pack, in English up to B1. */
  explain(input: { lang: LangCode; sentence: string; question?: string; context: LearnerContext }): Promise<{ answer: string; grammarIds: string[]; grounded: boolean }>;
}
