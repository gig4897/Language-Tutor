/**
 * nextActivity — the heart of "no chapters".
 *
 * Given the learner state it emits ONE plan: whatever best serves strand balance, due reviews
 * and the learner's level right now. Product rules 1–10, 12 and 13 are implemented here as a
 * selector; rule numbers are cited where each is enforced.
 *
 * The decision is a pure function of its input (the packs are read through ContentRepo, then
 * `selectActivity` is synchronous and deterministic), so the same state gives the same plan on
 * every device.
 */
import type { ActivityKind, ActivityPlan } from '@/contracts/activity';
import { KIND_STRAND } from '@/contracts/activity';
import type {
  Chunk,
  ContentRepo,
  CultureNote,
  GrammarPoint,
  LexEntry,
  ScriptUnit,
  SlangEntry,
  SoundContrast,
  TaskScenario,
} from '@/contracts/content';
import { cefrToB } from '@/contracts/difficulty';
import { fnv1a32 } from '@/contracts/dict-key';
import { CEFR_LEVELS, LANGUAGES, type LangCode } from '@/contracts/languages';
import type { LearnerState, Profile, Skill, Strand } from '@/contracts/learner';
import { overallLevel } from './ability';
import { byRank } from './context';
import { hash01, isReviewKind } from './ids';
import { chooseTask, interestScore, type TaskChoice } from './task-choice';
import { isKnown } from './known';
import { knownMaterial, type KnownMaterial } from './material';
import { retrievability } from './memory';
import {
  AFTER_MICRO_LENGTH,
  AFTER_MICRO_RAMP,
  BACKLOG_LIMIT,
  BOOTSTRAP_MAX_LENGTH,
  CAP_PROJECTION_MIN_MS,
  CHECKPOINT_EVERY_MS,
  CHUNKS_PER_TEXT,
  CHUNKS_PER_TEXT_BOOTSTRAP,
  COVERAGE_FLUENCY,
  COVERAGE_INPUT,
  COVERAGE_OTHER,
  CULTURE_EVERY,
  CULTURE_MAX_NEW,
  DAY_MS,
  DEFAULT_B,
  DESIRED_RETENTION,
  DUE_HARD_LIMIT,
  DUE_URGENCY_MAX,
  DUE_URGENCY_PER_ITEM,
  EST_MINUTES,
  FIRST_CHECKPOINT_PLACED_MS,
  FLUENCY_MATERIAL_MAX_AGE_MS,
  FLUENCY_MIN_KNOWN,
  FLUENCY_MIN_SENTENCES,
  GRAMMAR_IN_FLIGHT,
  INPUT_TARGET_NO_MODEL,
  KNOWN_MIN_CREDITS,
  LANGUAGE_CAP_MARGIN,
  LANGUAGE_CAP_NO_MODEL,
  LENGTH_BY_LEVEL,
  META_TARGET_FROM_LEVEL,
  MICRO_BELOW_LEVEL,
  MICRO_EST_MINUTES,
  MICRO_LENGTH,
  MICRO_MAX_NEW,
  MICRO_NEW_PLANNED,
  MINUTE_MS,
  NEARLY_DUE_MS,
  NEW_ITEMS_BASE,
  NEW_ITEMS_PER_TOKEN,
  NEW_PER_REVIEW,
  PACK_READING_LENGTH,
  PACK_READING_NEW,
  PACK_READING_RECYCLE,
  PERCEPTION_FORCE_AFTER_ACTIVITIES,
  RECYCLE_MAX,
  REPEAT_KIND_PENALTY,
  REPEAT_STRAND_PENALTY,
  REVIEW_BATCH,
  REVIEW_SECONDS_PER_ITEM,
  REVIEW_SENTENCE_LENGTH_SHARE,
  ROMANIZATION_ON_TAP_BELOW,
  ROMANIZATION_ON_TAP_BELOW_ZH,
  ROMANIZATION_SHOWN_BELOW,
  SCRIPT_BACKLOG_LIMIT,
  SCRIPT_NEW_PER_ACTIVITY,
  SCRIPT_REVIEW_MAX,
  SESSION_GAP_MS,
  SHARE_PRIOR_MS,
  SLANG_EVERY,
  SLANG_MAX_OFFENSIVENESS,
  SLANG_MIN_LEVEL,
  SLANG_PRODUCTIVE_MAX_OFFENSIVENESS,
  STRAND_ORDER,
  TASK_FORCE_AFTER_ACTIVITIES,
  TASK_FORCE_MINUTES_LEFT,
  TASK_TURN_LENGTH_SHARE,
  VOWELLING_FULL_BELOW,
  VOWELLING_PARTIAL_BELOW,
  YOUNG_STABILITY_DAYS,
  ZH_CHARS_PER_WORD,
} from './params';
import { isOwnSource } from './reduce';
import {
  engineItem,
  extrasOf,
  type EngineError,
  type EngineExtras,
  type EngineItem,
  type RecentActivity,
} from './state';

export interface NextActivityInput {
  state: LearnerState;
  profile: Profile;
  content: ContentRepo;
  now: number;
  hasModel: boolean;
  canListen: boolean;
  canSpeak: boolean;
  minutesLeft?: number;
  previous?: ActivityPlan;
  /** Kinds not to plan right now, e.g. one that has just failed to build. */
  avoid?: ActivityKind[];
}

export interface Packs {
  lexicon: LexEntry[];
  script: ScriptUnit[];
  sounds: SoundContrast[];
  chunks: Chunk[];
  tasks: TaskScenario[];
  culture: CultureNote[];
  slang: SlangEntry[];
  grammar: GrammarPoint[];
}

async function load<T>(read: () => Promise<T[]>): Promise<T[]> {
  try {
    const value = await read();
    return Array.isArray(value) ? value : [];
  } catch {
    // A pack that cannot be loaded (offline, not built yet) just narrows the choice.
    return [];
  }
}

export async function loadPacks(content: ContentRepo, lang: LangCode): Promise<Packs> {
  const [lexicon, script, sounds, chunks, tasks, culture, slang, grammar] = await Promise.all([
    load(() => content.lexicon(lang)),
    load(() => content.script(lang)),
    load(() => content.sounds(lang)),
    load(() => content.chunks(lang)),
    load(() => content.tasks(lang)),
    load(() => content.culture(lang)),
    load(() => content.slang(lang)),
    load(() => content.grammar(lang)),
  ]);
  return { lexicon, script, sounds, chunks, tasks, culture, slang, grammar };
}

export async function nextActivity(input: NextActivityInput): Promise<ActivityPlan> {
  const packs = await loadPacks(input.content, input.state.lang);
  return selectActivity(input, packs);
}

/* ─────────────────────────────────── helpers ───────────────────────────────── */

type Relax = { time: boolean; cap: boolean; variety: boolean };

function cefrIndex(cefr: string): number {
  const i = (CEFR_LEVELS as readonly string[]).indexOf(cefr);
  return i < 0 ? 3 : i + 1; // 1 = A1 … 6 = C2
}

function interpolate(table: Array<[number, number]>, x: number): number {
  const first = table[0]!;
  const last = table[table.length - 1]!;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i]!;
    const [x0, y0] = table[i - 1]!;
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return last[1];
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/* ─────────────────────────────── the selector ──────────────────────────────── */

export function selectActivity(input: NextActivityInput, packs: Packs): ActivityPlan {
  const { state, profile, now, hasModel, canListen, canSpeak, previous } = input;
  const lang = state.lang;
  const info = LANGUAGES[lang];
  const x: EngineExtras = extrasOf(state);
  const level = overallLevel(state.abilities);
  /** The CEFR level being worked towards, 1 = A1 … 6 = C2. */
  const working = Math.min(6, Math.max(1, Math.floor(level) + 1));
  const studyMs = state.fluency.studyMs;
  /** The first ~10 hours (rules 1, 9) … */
  const bootstrap = x.bootstrap;
  /** … and whether the learner is still a beginner within them (micro-texts, romanisation shown, extra chunks). */
  const beginner = bootstrap && level < 1;
  const minutesLeft =
    typeof input.minutesLeft === 'number' && Number.isFinite(input.minutesLeft)
      ? Math.max(0, input.minutesLeft)
      : undefined;
  const interests = profile.interests ?? [];
  const avoided = new Set<ActivityKind>(input.avoid ?? []);

  /* ── recent history and the current sitting ── */

  const recent: RecentActivity[] = x.recent;
  const lastRecorded = recent.length > 0 ? recent[recent.length - 1]! : null;
  const previousUnrecorded =
    !!previous && (!lastRecorded || lastRecorded.activityId !== previous.id);
  const lastKinds: string[] = [];
  if (previousUnrecorded) lastKinds.push(previous!.kind);
  for (let i = recent.length - 1; i >= 0 && lastKinds.length < 4; i--)
    lastKinds.push(recent[i]!.kind);
  const lastStrand: Strand | null = previousUnrecorded
    ? previous!.strand
    : lastRecorded
      ? lastRecorded.strand
      : null;

  const session: RecentActivity[] = [];
  let edge = now;
  for (let i = recent.length - 1; i >= 0; i--) {
    const activity = recent[i]!;
    if (edge - activity.ts > SESSION_GAP_MS) break;
    session.unshift(activity);
    edge = activity.ts - activity.ms;
  }
  const sessionKinds = session.map((a) => a.kind);
  if (previousUnrecorded) sessionKinds.push(previous!.kind);
  const sessionHas = (kind: ActivityKind): boolean => sessionKinds.includes(kind);

  const lastOfKind = (kind: ActivityKind): number => {
    for (let i = recent.length - 1; i >= 0; i--) if (recent[i]!.kind === kind) return recent[i]!.ts;
    return 0;
  };

  /* ── one pass over the learner's items ── */

  const slangById = new Map(packs.slang.map((s) => [s.id, s]));
  /** Slang too rude to practise productively is never put in a review (rule 14). */
  const receptiveOnly = (itemId: string): boolean => {
    const entry = slangById.get(itemId);
    return !!entry && entry.offensiveness > SLANG_PRODUCTIVE_MAX_OFFENSIVENESS;
  };

  const packIds = new Set<string>();
  for (const list of [packs.lexicon, packs.chunks, packs.grammar, packs.slang, packs.script])
    for (const entry of list) packIds.add(entry.id);
  /** Is there anything to show for this item: a pack entry, or the learner's own snapshot of it? */
  const resolvable = (item: EngineItem): boolean => packIds.has(item.itemId) || !!item.snapshot;

  const dueReview: EngineItem[] = [];
  const dueScript: EngineItem[] = [];
  const dueSound: EngineItem[] = [];
  const tracked: EngineItem[] = [];
  let young = 0;
  let scriptBacklog = 0;
  let grammarInFlight = 0;
  let knownCount = 0;
  for (const raw of state.items.values()) {
    const item = engineItem(raw);
    tracked.push(item);
    // With no model an item must exist in the packs (or as a snapshot) to be practised at all.
    const due = item.dueAt <= now && (hasModel || item.kind === 'sound' || resolvable(item));
    if (item.kind === 'script') {
      if (item.recalls === 0) scriptBacklog++;
      if (due) dueScript.push(item);
    } else if (item.kind === 'sound') {
      if (due) dueSound.push(item);
    } else if (isReviewKind(item.kind)) {
      if (receptiveOnly(item.itemId)) continue; // shown for understanding only, never scheduled
      if (item.stability < YOUNG_STABILITY_DAYS) {
        young++;
        if (item.kind === 'gram') grammarInFlight++;
      }
      if (due) dueReview.push(item);
      if (item.kind === 'lex' && isKnown(state, item.itemId, item.b, now)) knownCount++;
    }
  }
  /** Rule 13: something the learner collected themselves and has not yet got right. */
  const fresh = (item: EngineItem): boolean => isOwnSource(item.source) && item.successes === 0;
  /** How likely the item is to be recalled now; never-reviewed items count as not at all. */
  const hold = (item: EngineItem): number =>
    item.stability > 0
      ? retrievability(item.stability, (now - Math.max(item.memAt, item.freshAt)) / DAY_MS)
      : 0;
  const byUrgency = (a: EngineItem, b: EngineItem): number => {
    // The learner's own fresh captures, lookups and errors first; then whatever is slipping most.
    // After time away that order wins back the most with each review.
    const own = Number(fresh(b)) - Number(fresh(a));
    if (own !== 0) return own;
    return (
      hold(a) - hold(b) ||
      a.dueAt - b.dueAt ||
      (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0)
    );
  };
  dueReview.sort(byUrgency);
  dueScript.sort(byUrgency);
  dueSound.sort(byUrgency);

  /* ── what the packs still offer ── */

  const scriptUnits = [...packs.script].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  // A learner placed well above the script is assumed to read it already.
  const newScriptUnits = scriptUnits.filter(
    (unit) => !state.items.has(unit.id) && !isKnown(state, unit.id, DEFAULT_B.script, now),
  );
  const sounds = [...packs.sounds].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));

  const sorted = byRank(packs.lexicon);
  let freshCursor = 0;
  /** Frequency-first words the learner neither tracks nor already knows. */
  const freshWords = (limit: number): string[] => {
    const out: string[] = [];
    for (; freshCursor < sorted.length && out.length < limit; freshCursor++) {
      const entry = sorted[freshCursor]!;
      if (state.items.has(entry.id)) continue;
      if (isKnown(state, entry.id, entry.b, now)) continue;
      out.push(entry.id);
    }
    return out;
  };
  let freshAvailable: boolean | null = null;
  const hasFreshWords = (): boolean => {
    if (freshAvailable === null) {
      freshAvailable = sorted.some(
        (entry) => !state.items.has(entry.id) && !isKnown(state, entry.id, entry.b, now),
      );
    }
    return freshAvailable;
  };

  /** Rule 13: things the learner collected themselves and has not practised yet. */
  const ownUnpractised = tracked
    .filter(
      (item) =>
        isOwnSource(item.source) &&
        item.reviews === 0 &&
        isReviewKind(item.kind) &&
        item.kind !== 'gram' &&
        !receptiveOnly(item.itemId),
    )
    .sort((a, b) => b.introducedAt - a.introducedAt || (a.itemId < b.itemId ? -1 : 1));

  /** How many brand-new items the learner can take on right now (the review-load valve, rule 5). */
  const newAllowance = (): number => {
    if (dueReview.length > DUE_HARD_LIMIT) return 0;
    let allowance = Math.round(NEW_ITEMS_BASE * Math.max(0, 1 - young / BACKLOG_LIMIT));
    if (x.retention < DESIRED_RETENTION) allowance = Math.floor(allowance / 2);
    return allowance;
  };

  const newChunks = (limit: number): string[] => {
    const out: string[] = [];
    const eligible = packs.chunks
      .map((chunk, i) => ({ chunk, i }))
      .filter(
        ({ chunk }) =>
          cefrIndex(chunk.cefr) <= working &&
          chunk.register !== 'vulgar' &&
          !state.items.has(chunk.id),
      )
      // A learner placed above a chunk's level is assumed to have it already.
      .filter(({ chunk }) => !isKnown(state, chunk.id, cefrToB(chunk.cefr), now))
      .sort((a, b) => cefrIndex(a.chunk.cefr) - cefrIndex(b.chunk.cefr) || a.i - b.i);
    for (const { chunk } of eligible) {
      if (out.length >= limit) break;
      out.push(chunk.id);
    }
    return out;
  };

  /** Items to weave into a text: due and nearly due first, then those still short of meetings. */
  const recycle = (limit: number, knownOnly: boolean): string[] => {
    const pool = tracked.filter(
      (item) =>
        (item.kind === 'lex' || item.kind === 'chunk' || item.kind === 'slang') && item.reviews > 0,
    );
    const eligible = knownOnly
      ? pool.filter((item) => isKnown(state, item.itemId, item.b, now))
      : pool;
    const horizon = now + NEARLY_DUE_MS;
    eligible.sort((a, b) => {
      const dueA = a.dueAt <= horizon ? 0 : 1;
      const dueB = b.dueAt <= horizon ? 0 : 1;
      if (dueA !== dueB) return dueA - dueB;
      if (dueA === 0) return byUrgency(a, b);
      const shortA = a.credits < KNOWN_MIN_CREDITS ? 0 : 1;
      const shortB = b.credits < KNOWN_MIN_CREDITS ? 0 : 1;
      if (shortA !== shortB) return shortA - shortB;
      return a.credits - b.credits || a.lastSeenAt - b.lastSeenAt || (a.itemId < b.itemId ? -1 : 1);
    });
    return eligible.slice(0, limit).map((item) => item.itemId);
  };

  const grammarLevel = new Map(packs.grammar.map((point) => [point.id, point.cefr]));
  const grammarSeeds = (): string[] | undefined => {
    const ids: string[] = [];
    if (grammarInFlight < GRAMMAR_IN_FLIGHT) {
      const next = packs.grammar
        .map((point, i) => ({ point, i }))
        .filter(
          ({ point }) =>
            cefrIndex(point.cefr) <= working &&
            !state.items.has(point.id) &&
            !isKnown(state, point.id, cefrToB(point.cefr), now),
        )
        .filter(({ point }) =>
          point.prerequisites.every(
            (p) =>
              state.items.has(p) ||
              isKnown(state, p, cefrToB(grammarLevel.get(p) ?? point.cefr), now),
          ),
        )
        .sort((a, b) => cefrIndex(a.point.cefr) - cefrIndex(b.point.cefr) || a.i - b.i)[0];
      if (next) ids.push(next.point.id);
    }
    const inPlay = tracked
      .filter((item) => item.kind === 'gram' && item.stage !== 'known')
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt || (a.itemId < b.itemId ? -1 : 1))
      .slice(0, 2);
    for (const item of inPlay) if (!ids.includes(item.itemId)) ids.push(item.itemId);
    return ids.length > 0 ? ids : undefined;
  };

  /* ── plan construction ── */

  const textLength = (): number => {
    let tokens = interpolate(LENGTH_BY_LEVEL, level);
    if (beginner) tokens = Math.min(tokens, BOOTSTRAP_MAX_LENGTH);
    return tokens;
  };
  /**
   * Rule 3 for beginners: below about A1 nearly every word of a real text would be new, so a
   * reading is a micro-text. Longer readings are held until coverage (rule 2) means something,
   * and then grow gradually rather than in one step.
   */
  const micro = level < MICRO_BELOW_LEVEL;
  const readingLength = (): number => {
    if (micro) return MICRO_LENGTH;
    const full = textLength();
    const t = (level - MICRO_BELOW_LEVEL) / AFTER_MICRO_RAMP;
    return t >= 1 ? full : Math.min(full, AFTER_MICRO_LENGTH + t * (full - AFTER_MICRO_LENGTH));
  };
  const inUnits = (tokens: number): number =>
    Math.max(4, Math.round(tokens * (lang === 'zh' ? ZH_CHARS_PER_WORD : 1)));

  const romanization = (): ActivityPlan['constraints']['romanization'] => {
    if (info.romanization === 'none') return 'off';
    if (profile.a11y?.alwaysRomanize) return 'shown';
    // Rule 10: shown at first (low level AND still in the first hours), then on tap, then gone.
    if (beginner && level < ROMANIZATION_SHOWN_BELOW) return 'shown';
    return level < (lang === 'zh' ? ROMANIZATION_ON_TAP_BELOW_ZH : ROMANIZATION_ON_TAP_BELOW)
      ? 'on-tap'
      : 'off';
  };

  const fits = (kind: ActivityKind, relax: Relax): boolean =>
    relax.time || minutesLeft === undefined || minutesLeft >= EST_MINUTES[kind].min;
  /** Never the same kind three times running. */
  const tripled = (kind: ActivityKind, relax: Relax): boolean =>
    !relax.variety && lastKinds[0] === kind && lastKinds[1] === kind;
  const justDone = (kind: ActivityKind): boolean => lastKinds[0] === kind;
  const allowed = (kind: ActivityKind, relax: Relax): boolean =>
    !avoided.has(kind) && fits(kind, relax) && !tripled(kind, relax);

  const estimate = (kind: ActivityKind, wanted: number = EST_MINUTES[kind].est): number => {
    let minutes = Math.max(EST_MINUTES[kind].min, Math.round(wanted));
    if (minutesLeft !== undefined)
      minutes = Math.max(EST_MINUTES[kind].min, Math.min(minutes, Math.floor(minutesLeft)));
    return minutes;
  };

  const plan = (
    kind: ActivityKind,
    reason: string,
    parts: {
      reviewItemIds?: string[];
      newItemIds?: string[];
      /**
       * Room for words presented as new, when it is more than the plan's own new items: the
       * key terms of a culture note, or the unknown words a micro-text has to gloss.
       */
      maxNew?: number;
      seed?: ActivityPlan['seed'];
      lengthTokens: number;
      needsModel: boolean;
      skills: Skill[];
      estMinutes?: number;
    },
  ): ActivityPlan => {
    const strand = KIND_STRAND[kind];
    const newItemIds = parts.newItemIds ?? [];
    const constraints: ActivityPlan['constraints'] = {
      coverage:
        strand === 'input'
          ? COVERAGE_INPUT
          : strand === 'fluency'
            ? COVERAGE_FLUENCY
            : COVERAGE_OTHER,
      // Rule 8: no new language in fluency work.
      maxNewItems: strand === 'fluency' ? 0 : Math.max(newItemIds.length, parts.maxNew ?? 0),
      lengthTokens: inUnits(parts.lengthTokens),
      romanization: romanization(),
      metaLanguage: level < META_TARGET_FROM_LEVEL ? 'en' : 'target',
    };
    if (lang === 'ar')
      constraints.vowelling =
        level < VOWELLING_FULL_BELOW
          ? 'full'
          : level < VOWELLING_PARTIAL_BELOW
            ? 'partial'
            : 'none';
    const seed: ActivityPlan['seed'] = {};
    for (const [key, value] of Object.entries(parts.seed ?? {})) {
      if (value !== undefined && !(Array.isArray(value) && value.length === 0))
        (seed as Record<string, unknown>)[key] = value;
    }
    return {
      id: `${kind}-${Math.round(now).toString(36)}-${fnv1a32(`${lang}|${state.eventCount}|${kind}|${lastKinds.join(',')}`).toString(36)}`,
      kind,
      strand,
      lang,
      reason,
      estMinutes: parts.estMinutes ?? estimate(kind),
      level: Math.round(level * 100) / 100,
      reviewItemIds: parts.reviewItemIds ?? [],
      newItemIds: strand === 'fluency' ? [] : newItemIds,
      constraints,
      seed,
      needsModel: parts.needsModel,
      skills: parts.skills,
    };
  };

  /** Put the skill we know least about first: it is the one the activity should lean on. */
  const leanOn = (a: Skill, b: Skill): Skill[] => {
    const ea = state.abilities[a];
    const eb = state.abilities[b];
    return eb.sigma > ea.sigma + 1e-9 || (Math.abs(eb.sigma - ea.sigma) <= 1e-9 && eb.n < ea.n)
      ? [b, a]
      : [a, b];
  };
  const receptiveSkills = (): Skill[] => (canListen ? leanOn('listening', 'reading') : ['reading']);

  /* ── 1. checkpoint (PLAN §4): about every 5 study hours ── */

  const placed = (profile.startedLevel?.[lang] ?? x.startedLevel ?? 'new') !== 'new';
  const checkpointEvery =
    x.checkpoints === 0 && state.lastCheckpointAtStudyMs === 0 && placed
      ? FIRST_CHECKPOINT_PLACED_MS
      : CHECKPOINT_EVERY_MS;
  const checkpointDue = studyMs - state.lastCheckpointAtStudyMs >= checkpointEvery;
  // Offered once per sitting: a learner who leaves it is not asked again until they come back.
  if (
    checkpointDue &&
    !avoided.has('checkpoint') &&
    packs.lexicon.length > 0 &&
    !sessionHas('checkpoint') &&
    (minutesLeft === undefined || minutesLeft >= EST_MINUTES.checkpoint.min)
  ) {
    const skills: Skill[] = ['reading'];
    if (canListen) skills.push('listening');
    if (canSpeak) skills.push('speaking');
    else skills.push('writing');
    return plan('checkpoint', 'A quick check-in to keep your score honest', {
      lengthTokens: textLength() * 0.3,
      needsModel: false,
      skills,
    });
  }

  /* ── 2. feedback straight after a task (rule 7) ── */

  if (
    lastKinds[0] === 'task' &&
    !avoided.has('feedback') &&
    (minutesLeft === undefined || minutesLeft >= EST_MINUTES.feedback.min)
  ) {
    const taskActivityId = previousUnrecorded ? previous!.id : lastRecorded?.activityId;
    const open = (state.errors as EngineError[])
      .filter((error) => error.activityId === taskActivityId && error.repaired === 0)
      .slice(0, 3);
    if (taskActivityId && open.length > 0) {
      const skill: Skill = open[0]!.skill === 'writing' || !canSpeak ? 'writing' : 'speaking';
      // If the learner left straight after the task, the feedback opens their next sitting.
      const which = sessionHas('task') ? 'that conversation' : 'your last conversation';
      return plan(
        'feedback',
        `${open.length === 1 ? 'One thing' : `${open.length} things`} from ${which}`,
        {
          reviewItemIds: [
            ...new Set(open.map((error) => error.itemId).filter((id): id is string => !!id)),
          ],
          seed: { errorIds: open.map((error) => error.id), previousActivityId: taskActivityId },
          lengthTokens: textLength() * REVIEW_SENTENCE_LENGTH_SHARE,
          needsModel: false,
          skills: [skill],
        },
      );
    }
  }

  /* ── 3. builders for each kind; each returns null when it cannot run ── */

  const share = (strand: Strand): number =>
    x.windowMs > 0 ? (state.strands.ms[strand] ?? 0) / x.windowMs : 0;
  const quiet = x.windowMs < 20 * MINUTE_MS; // too little data this week to talk about balance

  const buildReview = (relax: Relax): ActivityPlan | null => {
    if (!allowed('review', relax)) return null;
    let batch = REVIEW_BATCH;
    if (minutesLeft !== undefined)
      batch = Math.max(
        4,
        Math.min(batch, Math.floor((minutesLeft * 60) / REVIEW_SECONDS_PER_ITEM)),
      );
    const due = dueReview.slice(0, batch);
    // Rule 3 wants new words met in context. With no model there are no texts, so reviews carry them.
    let fresh: string[] = [];
    if (!hasModel && due.length < batch)
      fresh = freshWords(Math.min(NEW_PER_REVIEW, newAllowance(), batch - due.length));
    if (due.length === 0 && fresh.length === 0) return null;
    const count = due.length + fresh.length;
    const own = due.filter((item) => isOwnSource(item.source)).length;
    const allWords = due.every((item) => item.kind === 'lex');
    const reason =
      due.length === 0
        ? `${plural(fresh.length, 'new word', 'new words')} to start on`
        : own > 0 && own >= due.length / 2
          ? 'Words you collected are ready to practise'
          : `${plural(dueReview.length, allWords ? 'word' : 'item', allWords ? 'words' : 'items')} due`;
    const skills: Skill[] = ['reading', 'writing'];
    if (canListen) skills.push('listening');
    if (canSpeak) skills.push('speaking');
    return plan('review', reason, {
      reviewItemIds: due.map((item) => item.itemId),
      newItemIds: fresh,
      lengthTokens: textLength() * REVIEW_SENTENCE_LENGTH_SHARE,
      needsModel: false,
      skills,
      estMinutes: estimate('review', Math.ceil((count * REVIEW_SECONDS_PER_ITEM) / 60)),
    });
  };

  const buildScript = (relax: Relax): ActivityPlan | null => {
    if (!allowed('script', relax) || scriptUnits.length === 0) return null;
    const canAdd = newScriptUnits.length > 0 && scriptBacklog < SCRIPT_BACKLOG_LIMIT;
    if (!canAdd && dueScript.length === 0) return null;
    let fresh: ScriptUnit[] = [];
    if (canAdd) {
      // Keep lesson-sized groups together: stop at the first unit of another group.
      const group = newScriptUnits[0]!.group;
      for (const unit of newScriptUnits) {
        if (fresh.length >= SCRIPT_NEW_PER_ACTIVITY || unit.group !== group) break;
        fresh.push(unit);
      }
      if (fresh.length === 0) fresh = newScriptUnits.slice(0, 1);
    }
    const skills: Skill[] = ['reading'];
    if (canListen) skills.push('listening');
    skills.push('writing');
    const what =
      info.script === 'han'
        ? 'sounds and characters'
        : info.script === 'latin'
          ? 'spellings'
          : 'letters';
    return plan(
      'script',
      fresh.length > 0
        ? `New ${what}: ${fresh.map((u) => u.symbol).join(' ')}`
        : `Keeping your ${what} fresh`,
      {
        reviewItemIds: dueScript.slice(0, SCRIPT_REVIEW_MAX).map((item) => item.itemId),
        newItemIds: fresh.map((u) => u.id),
        seed: { scriptIds: fresh.map((u) => u.id) },
        lengthTokens: 6,
        needsModel: false,
        skills,
      },
    );
  };

  const buildPerception = (relax: Relax, ahead = !hasModel): ActivityPlan | null => {
    if (!allowed('perception', relax) || !canListen || sounds.length === 0) return null;
    // Next contrast not yet met; else the one most overdue; else the one practised longest ago.
    const fresh = sounds.find((s) => !state.items.has(s.id));
    let sound: SoundContrast | undefined;
    if (bootstrap || ahead) sound = fresh;
    if (!sound && dueSound.length > 0) sound = sounds.find((s) => s.id === dueSound[0]!.itemId);
    if (!sound && (bootstrap || ahead)) {
      sound = [...sounds].sort(
        (a, b) =>
          (state.items.get(a.id)?.lastSeenAt ?? 0) - (state.items.get(b.id)?.lastSeenAt ?? 0) ||
          a.order - b.order,
      )[0];
    }
    if (!sound) return null;
    return plan('perception', `Tuning your ear: ${sound.title}`, {
      reviewItemIds: state.items.has(sound.id) ? [sound.id] : [],
      newItemIds: state.items.has(sound.id) ? [] : [sound.id],
      seed: { soundId: sound.id },
      lengthTokens: 4,
      needsModel: false,
      skills: ['listening'],
    });
  };

  /** Language strand: pick the kind that is most needed right now (rules 5, 9, 10). */
  const buildLanguage = (relax: Relax): ActivityPlan | null => {
    const options: Array<{ score: number; build: () => ActivityPlan | null }> = [];
    const penalty = (kind: ActivityKind): number => (justDone(kind) ? REPEAT_KIND_PENALTY : 0);

    const hasReview = dueReview.length > 0 || (!hasModel && hasFreshWords() && newAllowance() > 0);
    if (hasReview)
      options.push({
        score:
          (dueReview.length > 0 ? 1 + Math.min(1, dueReview.length / REVIEW_BATCH) : 0.4) -
          penalty('review'),
        build: () => buildReview(relax),
      });

    const scriptNew = newScriptUnits.length > 0 && scriptBacklog < SCRIPT_BACKLOG_LIMIT;
    if (scriptNew || dueScript.length > 0) {
      // The very first symbols come before anything else in the language strand.
      const first =
        scriptNew &&
        bootstrap &&
        scriptBacklog === 0 &&
        dueScript.length === 0 &&
        newScriptUnits.length === scriptUnits.length;
      const score = first
        ? 3
        : Math.max(
            scriptNew ? (bootstrap ? 1.6 : 0.8) : 0,
            dueScript.length > 0 ? 0.9 + Math.min(0.6, dueScript.length / 10) : 0,
          );
      options.push({ score: score - penalty('script'), build: () => buildScript(relax) });
    }

    if (canListen && sounds.length > 0) {
      // Rule 9: a few minutes of perception in every sitting during the first ~10 hours.
      let score = -Infinity;
      if (bootstrap && !sessionHas('perception')) score = 2.5;
      else if (dueSound.length > 0) score = 0.7;
      else if (!hasModel && !sessionHas('perception')) score = 0.3;
      if (score > -Infinity)
        options.push({ score: score - penalty('perception'), build: () => buildPerception(relax) });
    }

    options.sort((a, b) => b.score - a.score);
    for (const option of options) {
      const built = option.build();
      if (built) return built;
    }
    return null;
  };

  const pickCulture = (): CultureNote | null => {
    const unseen = packs.culture.filter(
      (note) => !(note.id in state.seenCulture) && cefrIndex(note.minCefr) <= working,
    );
    if (unseen.length === 0) return null;
    unseen.sort((a, b) => {
      const ia = interestScore(`${a.kind} ${a.title} ${a.en}`, interests);
      const ib = interestScore(`${b.kind} ${b.title} ${b.en}`, interests);
      return ib - ia || hash01(a.id) - hash01(b.id);
    });
    return unseen[0]!;
  };

  const pickSlang = (): SlangEntry | null => {
    // Rule 14: only from the vetted store, never the offensive ones, and only from A2.
    if (level < SLANG_MIN_LEVEL) return null;
    const fresh = packs.slang.filter(
      (s) =>
        s.offensiveness <= SLANG_MAX_OFFENSIVENESS &&
        cefrIndex(s.minCefr) <= working &&
        !state.items.has(s.id),
    );
    if (fresh.length === 0) return null;
    fresh.sort((a, b) => a.offensiveness - b.offensiveness || hash01(a.id) - hash01(b.id));
    return fresh[0]!;
  };

  /** New items for a text: the learner's own first (rule 13), then chunks, then frequency-first words. */
  const newForText = (length: number, chunkLimit: number, cap = Infinity): string[] => {
    const room = Math.min(cap, Math.max(4, Math.ceil(length * NEW_ITEMS_PER_TOKEN)));
    const ids = ownUnpractised.slice(0, room).map((item) => item.itemId);
    let allowance = Math.min(newAllowance(), room - ids.length);
    if (allowance > 0) {
      const chunks = newChunks(Math.min(chunkLimit, allowance));
      ids.push(...chunks);
      allowance -= chunks.length;
    }
    if (allowance > 0) ids.push(...freshWords(allowance));
    return ids;
  };

  /** Words with an example sentence in the packs: what a reading can be built from with no model. */
  const hasExample = new Set<string>();
  for (const entry of packs.lexicon) if ((entry.examples?.length ?? 0) > 0) hasExample.add(entry.id);

  const buildInput = (relax: Relax): ActivityPlan | null => {
    const inputCount = (x.kindCount['story'] ?? 0) + (x.kindCount['culture'] ?? 0);
    const cultureTurn = inputCount % CULTURE_EVERY === CULTURE_EVERY - 1;
    const length = readingLength();
    const skills = receptiveSkills();

    // A culture text presents the note's key terms (or the slang) as its new language, never
    // words from the frequency list: those are met in stories, where they are sure to appear.
    // Without a model the note is read as written, with its key terms: nothing is generated.
    /** A micro-text is quicker than the kind's usual estimate, and more of them fit in a sitting. */
    const microMinutes = (): number =>
      minutesLeft === undefined
        ? MICRO_EST_MINUTES
        : Math.max(1, Math.min(MICRO_EST_MINUTES, Math.floor(minutesLeft)));

    const buildCulture = (): ActivityPlan | null => {
      if (!allowed('culture', relax)) return null;
      const slangTurn = (x.kindCount['culture'] ?? 0) % SLANG_EVERY === SLANG_EVERY - 1;
      const slang = slangTurn ? pickSlang() : null;
      const note = slang ? null : pickCulture();
      if (!slang && !note) return null;
      if (slang) {
        // Mild slang may be learned for use; rude slang is shown for understanding only.
        return plan('culture', `How people really say it: ${slang.term}`, {
          reviewItemIds: recycle(RECYCLE_MAX, false),
          newItemIds: slang.offensiveness <= SLANG_PRODUCTIVE_MAX_OFFENSIVENESS ? [slang.id] : [],
          maxNew: 1,
          seed: { slangId: slang.id, interests },
          lengthTokens: length * 0.8,
          needsModel: hasModel,
          skills,
        });
      }
      return plan('culture', `Culture note: ${note!.title}`, {
        reviewItemIds: recycle(RECYCLE_MAX, false),
        maxNew: micro ? MICRO_MAX_NEW : CULTURE_MAX_NEW,
        seed: { cultureId: note!.id, interests },
        lengthTokens: length * 0.8,
        needsModel: hasModel,
        skills,
      });
    };

    const buildStory = (): ActivityPlan | null => {
      if (!allowed('story', relax)) return null;
      const news = newForText(
        length,
        beginner ? CHUNKS_PER_TEXT_BOOTSTRAP : CHUNKS_PER_TEXT,
        micro ? MICRO_NEW_PLANNED : Infinity,
      );
      const own = news.filter((id) => ownUnpractised.some((item) => item.itemId === id)).length;
      const reason =
        own > 0
          ? 'A short text with words you collected'
          : !quiet && state.strands.mostNeeded === 'input'
            ? "You've practised a lot this week — time to read and listen"
            : news.length > 0
              ? micro
                ? 'New words in a sentence or two'
                : 'New words in a short text'
              : 'A short text with words you are learning';
      return plan('story', reason, {
        reviewItemIds: recycle(RECYCLE_MAX, false),
        newItemIds: news,
        // A micro-text has room for the few words that carry its new ones, unless the review
        // load says to take on nothing new at all (rule 5).
        maxNew: micro && newAllowance() > 0 ? MICRO_MAX_NEW : undefined,
        seed: { grammarIds: grammarSeeds(), interests },
        lengthTokens: length,
        needsModel: true,
        skills,
        estMinutes: micro ? microMinutes() : undefined,
      });
    };

    /**
     * With no model: two or three example sentences from the packs, each introducing or
     * recycling a word the learner is working on, every other unknown word glossed (rule 3).
     * Only words that have an example are planned, so the plan can always be built.
     */
    const buildPackReading = (): ActivityPlan | null => {
      if (!allowed('story', relax)) return null;
      const recycled = recycle(Infinity, false)
        .filter((id) => hasExample.has(id))
        .slice(0, PACK_READING_RECYCLE);
      const room = Math.min(PACK_READING_NEW, newAllowance());
      const fresh: string[] = [];
      // The learner's own words first (rule 13), then frequency-first.
      for (const item of ownUnpractised) {
        if (fresh.length >= room) break;
        if (item.kind === 'lex' && hasExample.has(item.itemId)) fresh.push(item.itemId);
      }
      for (const entry of sorted) {
        if (fresh.length >= room) break;
        if (!hasExample.has(entry.id) || state.items.has(entry.id)) continue;
        if (isKnown(state, entry.id, entry.b, now)) continue;
        fresh.push(entry.id);
      }
      if (fresh.length + recycled.length === 0) return null;
      return plan(
        'story',
        // How many sentences, and how many of the planned words fit in them, is the tutor's to
        // settle against what this learner knows: the reason promises neither.
        fresh.length > 0
          ? `New words in ${micro ? 'a sentence or two' : 'a few short sentences'}`
          : 'A few sentences with words you are learning',
        {
          reviewItemIds: recycled,
          newItemIds: fresh,
          maxNew: newAllowance() > 0 ? MICRO_MAX_NEW : undefined,
          seed: { interests },
          lengthTokens: micro ? MICRO_LENGTH : PACK_READING_LENGTH,
          needsModel: false,
          skills,
          estMinutes: microMinutes(),
        },
      );
    };

    const story = hasModel ? buildStory : buildPackReading;
    const order =
      (cultureTurn && !justDone('culture')) || justDone('story')
        ? [buildCulture, story]
        : [story, buildCulture];
    for (const build of order) {
      const built = build();
      if (built) return built;
    }
    return null;
  };

  const pickTask = (): TaskChoice | null =>
    chooseTask({
      tasks: packs.tasks,
      level,
      seenTasks: state.seenTasks,
      seenVariations: state.seenVariations,
      interests,
    });

  const taskForced = (): boolean =>
    // Rule 6: every sitting has a task with a real-world goal.
    hasModel &&
    !sessionHas('task') &&
    (sessionKinds.length >= TASK_FORCE_AFTER_ACTIVITIES ||
      (minutesLeft !== undefined &&
        minutesLeft <= TASK_FORCE_MINUTES_LEFT &&
        sessionKinds.length >= 1));

  const perceptionForced = (): boolean =>
    // Rule 9: a few minutes of perception in every sitting during the first ~10 hours.
    bootstrap &&
    canListen &&
    sounds.length > 0 &&
    !sessionHas('perception') &&
    sessionKinds.length >= PERCEPTION_FORCE_AFTER_ACTIVITIES;

  const buildOutput = (relax: Relax): ActivityPlan | null => {
    if (!hasModel || !allowed('task', relax)) return null; // a task is a live conversation
    const picked = pickTask();
    if (!picked) return null;
    const { task, how } = picked;
    const speaking = canSpeak;
    const reason =
      how === 'again'
        ? `Another go at: ${task.title}`
        : how === 'variation'
          ? `A new take on: ${task.title}`
          : taskForced()
            ? 'Every session includes a real conversation'
            : !quiet && share('input') > share('output') + 0.05
              ? `You've read a lot this week — time to ${speaking ? 'speak' : 'write'}`
              : `Time to use what you know: ${task.title}`;
    const chunks = beginner ? newChunks(Math.min(CHUNKS_PER_TEXT_BOOTSTRAP, newAllowance())) : [];
    const skills: Skill[] = speaking
      ? ['speaking', canListen ? 'listening' : 'reading']
      : ['writing', 'reading'];
    return plan('task', reason, {
      reviewItemIds: recycle(5, false),
      newItemIds: chunks,
      seed: {
        taskId: task.id,
        variationId: picked.variationId,
        grammarIds: task.targetGrammar.length > 0 ? task.targetGrammar : undefined,
        interests,
      },
      lengthTokens: Math.max(8, textLength() * TASK_TURN_LENGTH_SHARE),
      needsModel: true,
      skills,
    });
  };

  /** Known words whose example sentences are fully known: the learner's own words first, then a varying pick. */
  const readableNow = (): KnownMaterial => {
    const byId = new Map(packs.lexicon.map((entry) => [entry.id, entry]));
    const own = recycle(Infinity, true).flatMap((id) => byId.get(id) ?? []);
    const assumed = packs.lexicon
      .filter((entry) => !state.items.has(entry.id) && isKnown(state, entry.id, entry.b, now))
      .map((entry) => ({ entry, order: hash01(`${entry.id}|${state.eventCount}`) }))
      .sort((a, b) => a.order - b.order || a.entry.rank - b.entry.rank)
      .map(({ entry }) => entry);
    return knownMaterial(
      lang,
      packs.lexicon,
      [...own, ...assumed],
      (entry) => isKnown(state, entry.id, entry.b, now),
      FLUENCY_MIN_SENTENCES,
    );
  };

  const buildFluency = (relax: Relax): ActivityPlan | null => {
    // Rule 8: fully known material, mild time pressure, no new language.
    const material = [...recent]
      .reverse()
      .find(
        (a) =>
          (a.kind === 'story' || a.kind === 'culture' || a.kind === 'task') &&
          a.completed &&
          now - a.ts <= FLUENCY_MATERIAL_MAX_AGE_MS,
      );
    // With no model the text must already exist: example sentences made only of known words.
    const inPacks = hasModel ? null : readableNow();
    const enoughKnown = inPacks
      ? inPacks.sentences >= FLUENCY_MIN_SENTENCES
      : knownCount >= FLUENCY_MIN_KNOWN;
    /** What to practise. From the packs: the words whose sentences qualified, so the plan names its material. */
    const known = (): string[] => inPacks?.itemIds ?? recycle(RECYCLE_MAX, true);
    const length = textLength();
    const options: Array<{ kind: ActivityKind; build: () => ActivityPlan }> = [];

    if (allowed('speedread', relax) && (enoughKnown || (hasModel && !!material))) {
      options.push({
        kind: 'speedread',
        build: () =>
          plan('speedread', 'Reading at speed with words you know', {
            reviewItemIds: known(),
            seed: { previousActivityId: enoughKnown ? undefined : material?.activityId, interests },
            lengthTokens: length,
            needsModel: false,
            skills: ['reading'],
          }),
      });
    }
    if (
      allowed('shadow', relax) &&
      canListen &&
      canSpeak &&
      (enoughKnown || (hasModel && !!material))
    ) {
      options.push({
        kind: 'shadow',
        build: () =>
          plan('shadow', 'Say it along with the speaker', {
            reviewItemIds: known(),
            seed: {
              previousActivityId:
                material && material.kind !== 'task' ? material.activityId : undefined,
            },
            lengthTokens: length * 0.6,
            needsModel: false,
            skills: ['listening', 'speaking'],
          }),
      });
    }
    if (allowed('retell', relax) && hasModel && material) {
      options.push({
        kind: 'retell',
        build: () =>
          plan(
            'retell',
            material.kind === 'task'
              ? 'The same conversation again, a little faster'
              : `${canSpeak ? 'Tell' : 'Write'} it back in your own words, against the clock`,
            {
              reviewItemIds: recycle(RECYCLE_MAX, true),
              // Fluency comes from repeating the SAME conversation (rule 8): the task and the
              // variation that were just played, not the next unplayed one.
              seed: {
                previousActivityId: material.activityId,
                taskId: material.kind === 'task' ? material.taskId : undefined,
                variationId: material.kind === 'task' ? material.variationId : undefined,
              },
              lengthTokens: length * 0.6,
              needsModel: true,
              skills: canSpeak ? ['speaking'] : ['writing'],
            },
          ),
      });
    }
    if (options.length === 0) return null;
    // Rotate: the kind done longest ago first; avoid repeating the one just done.
    options.sort(
      (a, b) =>
        Number(justDone(a.kind)) - Number(justDone(b.kind)) ||
        lastOfKind(a.kind) - lastOfKind(b.kind),
    );
    return options[0]!.build();
  };

  /**
   * When no strand has anything to offer: practise ahead of schedule. Review, script and
   * perception can always run from the packs, whatever is due and however full the backlog is.
   */
  const buildAhead = (relax: Relax): ActivityPlan | null => {
    const reviewAhead = (): ActivityPlan | null => {
      if (!allowed('review', relax)) return null;
      const items = tracked
        .filter(
          (item) =>
            item.kind !== 'script' &&
            item.kind !== 'sound' &&
            isReviewKind(item.kind) &&
            !receptiveOnly(item.itemId) &&
            resolvable(item),
        )
        .sort(byUrgency)
        .slice(0, REVIEW_BATCH)
        .map((item) => item.itemId);
      // Nothing met yet: start on new words. Everything known already: the rarest ones.
      let fresh: string[] = [];
      if (items.length === 0) {
        fresh = freshWords(NEW_PER_REVIEW);
        if (fresh.length === 0) fresh = sorted.slice(-NEW_PER_REVIEW).map((entry) => entry.id);
      }
      const count = items.length + fresh.length;
      if (count === 0) return null;
      const skills: Skill[] = ['reading', 'writing'];
      if (canListen) skills.push('listening');
      if (canSpeak) skills.push('speaking');
      return plan(
        'review',
        items.length > 0
          ? 'A little practice ahead of time'
          : `${plural(count, 'word', 'words')} to start on`,
        {
          reviewItemIds: items,
          newItemIds: fresh,
          lengthTokens: textLength() * REVIEW_SENTENCE_LENGTH_SHARE,
          needsModel: false,
          skills,
          estMinutes: estimate('review', Math.ceil((count * REVIEW_SECONDS_PER_ITEM) / 60)),
        },
      );
    };
    const scriptAhead = (): ActivityPlan | null => {
      if (!allowed('script', relax) || scriptUnits.length === 0) return null;
      const met = tracked
        .filter((item) => item.kind === 'script' && resolvable(item))
        .sort(byUrgency)
        .slice(0, SCRIPT_REVIEW_MAX)
        .map((item) => item.itemId);
      const fresh =
        met.length > 0 ? [] : scriptUnits.slice(0, SCRIPT_NEW_PER_ACTIVITY).map((unit) => unit.id);
      const skills: Skill[] = ['reading'];
      if (canListen) skills.push('listening');
      skills.push('writing');
      return plan('script', 'Going over the writing again', {
        reviewItemIds: met,
        newItemIds: fresh,
        seed: { scriptIds: fresh },
        lengthTokens: 6,
        needsModel: false,
        skills,
      });
    };
    const perceptionAhead = (): ActivityPlan | null => buildPerception(relax, true);
    for (const build of [reviewAhead, scriptAhead, perceptionAhead]) {
      const built = build();
      if (built) return built;
    }
    return null;
  };

  const builders: Record<Strand, (relax: Relax) => ActivityPlan | null> = {
    input: buildInput,
    output: buildOutput,
    language: buildLanguage,
    fluency: buildFluency,
  };

  /* ── 4. choose the strand (rule 1), then the kind ── */

  // With no model there are no conversations, and what is read comes from the packs: a culture
  // note as written, or a few glossed example sentences. Those are short, so input gets a
  // smaller share, and language-focused and fluency work divide the rest as they would anyway.
  const runnable: Strand[] = hasModel ? STRAND_ORDER : ['input', 'language', 'fluency'];
  const rest = x.targets.language + x.targets.fluency;
  const targetOf = (strand: Strand): number =>
    hasModel
      ? x.targets[strand]
      : strand === 'input'
        ? INPUT_TARGET_NO_MODEL
        : ((1 - INPUT_TARGET_NO_MODEL) * x.targets[strand]) / rest;
  let targetSum = 0;
  let runnableMs = 0;
  for (const strand of runnable) {
    targetSum += targetOf(strand);
    runnableMs += state.strands.ms[strand] ?? 0;
  }
  const strandScore = (strand: Strand): number => {
    if (!runnable.includes(strand)) return -Infinity;
    const target = targetOf(strand) / targetSum;
    // Observed share, pulled towards the target while there is little data.
    const smoothed =
      ((state.strands.ms[strand] ?? 0) + SHARE_PRIOR_MS * target) / (runnableMs + SHARE_PRIOR_MS);
    let score = target - smoothed;
    if (strand === lastStrand) score -= REPEAT_STRAND_PENALTY;
    if (strand === 'language') {
      score += Math.min(
        DUE_URGENCY_MAX,
        (dueReview.length + dueScript.length) * DUE_URGENCY_PER_ITEM,
      );
      // Rule 10: native script from the very first activity.
      if (
        bootstrap &&
        info.scriptBootstrap &&
        newScriptUnits.length > 0 &&
        scriptBacklog === 0 &&
        dueScript.length === 0 &&
        newScriptUnits.length === scriptUnits.length
      )
        score += 0.5;
    }
    if (strand === 'output' && taskForced()) score += 10;
    if (strand === 'language' && perceptionForced()) score += 5;
    return score;
  };

  /** Rule 1: language-focused work never exceeds its cap (30 %; 40 % in the first ~10 hours). */
  const languageCapped = (relax: Relax): boolean => {
    if (relax.cap || runnableMs < CAP_PROJECTION_MIN_MS) return false;
    const add = EST_MINUTES.review.min * MINUTE_MS;
    const cap = hasModel ? x.languageCap : LANGUAGE_CAP_NO_MODEL;
    return (
      ((state.strands.ms.language ?? 0) + add) / (runnableMs + add) > cap - LANGUAGE_CAP_MARGIN
    );
  };

  const ranked = [...STRAND_ORDER].sort(
    (a, b) => strandScore(b) - strandScore(a) || STRAND_ORDER.indexOf(a) - STRAND_ORDER.indexOf(b),
  );
  const relaxations: Relax[] = [
    { time: false, cap: false, variety: false },
    { time: true, cap: false, variety: false },
    { time: true, cap: true, variety: false },
    { time: true, cap: true, variety: true },
  ];
  for (const relax of relaxations) {
    // Rather than one kind three times running, practise something else ahead of schedule.
    if (relax.variety) {
      const ahead = buildAhead({ ...relax, variety: false });
      if (ahead) return ahead;
    }
    for (const strand of ranked) {
      if (strand === 'language' && languageCapped(relax)) continue;
      const built = builders[strand](relax);
      if (built) return built;
    }
  }
  const ahead = buildAhead({ time: true, cap: true, variety: true });
  if (ahead) return ahead;

  // Every kind that could run is being avoided: a repeat of a failure beats no activity at all.
  if (avoided.size > 0) return selectActivity({ ...input, avoid: [] }, packs);

  /* ── 5. nothing can run (no packs, no model): say so with an empty review ── */

  return plan(
    'review',
    hasModel ? 'Nothing is due right now' : 'Connect a model to get stories and conversations',
    {
      lengthTokens: textLength() * REVIEW_SENTENCE_LENGTH_SHARE,
      needsModel: false,
      skills: ['reading'],
      estMinutes: 1,
    },
  );
}
