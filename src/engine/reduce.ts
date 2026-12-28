/**
 * Replay: fold an event log into learner state.
 *
 * The result is a pure function of (events for the language, lexicon, now, time zone). Events
 * are de-duplicated by id and sorted by (ts, id) first, so the order in which they arrived —
 * from this device or from sync — makes no difference.
 */
import type { LexEntry } from '@/contracts/content';
import { bToRank, rankToB } from '@/contracts/difficulty';
import type { LangCode } from '@/contracts/languages';
import type {
  AbilityEstimate,
  ItemSnapshot,
  ItemSource,
  ItemStage,
  LearnEvent,
  PromptKind,
  ItemKind,
  Skill,
  Strand,
  StrandBalance,
  WeekProgress,
} from '@/contracts/learner';
import { SKILLS, STRANDS } from '@/contracts/learner';
import {
  applyEvidence,
  applyProduction,
  freshAbilities,
  freshAbility,
  reportAbilities,
  widenedSigma,
  type Abilities,
} from './ability';
import { FluencyTracker, summarise, type CheckpointRecord } from './fluency';
import { itemKindOf, variationKey } from './ids';
import { MemoryPool, dueAfterReview, intervalDays, reviewMemory } from './memory';
import {
  DAY_MS,
  DECLINE_SKILL_FACTOR,
  DEFAULT_B,
  DEFAULT_WEEKLY_GOAL_DAYS,
  DESIRED_RETENTION,
  ENCOUNTER_DEFER_FRACTION,
  ENCOUNTER_REFRESHES_RETRIEVABILITY,
  KNOWN_MIN_CREDITS,
  KNOWN_MIN_RECALLS,
  KNOWN_MIN_STABILITY_DAYS,
  MAX_ACTIVITY_MS,
  RECALL_CREDIT,
  RECENT_ACTIVITIES_KEPT,
  RELAXED_RETENTION,
  REVIEW_LOAD_MIN_WINDOW_MS,
  REVIEW_LOAD_THRESHOLD,
  SPACED_GAP_MS,
  STRAND_ORDER,
  STRAND_WINDOW_MS,
  STUDY_DAY_MIN_MS,
  W_LOOKUP_WORD,
  W_READ_WORD,
  WEEKLY_GOAL_MAX,
  WEEKLY_GOAL_MIN,
} from './params';
import {
  strandTargets,
  type EngineError,
  type EngineItem,
  type EngineState,
  type RecentActivity,
} from './state';
import type { DayClock } from './time';
import { applyWordEvidence, memoryPicture, vocabularyAt, withAwayLoss } from './vocabulary';

const lexCache = new WeakMap<LexEntry[], Map<string, LexEntry>>();

/** Lexicon entries by id (cached per lexicon array). */
export function lexIndex(lexicon: LexEntry[]): Map<string, LexEntry> {
  let index = lexCache.get(lexicon);
  if (!index) {
    index = new Map();
    for (const entry of lexicon) index.set(entry.id, entry);
    lexCache.set(lexicon, index);
  }
  return index;
}

function compareEvents(a: LearnEvent, b: LearnEvent): number {
  if (a.ts !== b.ts) return a.ts - b.ts;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  // Same id and time but different content should never happen; stay deterministic if it does.
  const ja = JSON.stringify(a);
  const jb = JSON.stringify(b);
  return ja < jb ? -1 : ja > jb ? 1 : 0;
}

/**
 * The events that belong to one language's replay, in replay order: that language's events
 * plus account-level profile events, sorted by (ts, id), duplicates (same id) dropped.
 */
export function orderEvents(lang: LangCode, events: LearnEvent[]): LearnEvent[] {
  const mine: LearnEvent[] = [];
  for (const event of events) {
    if (!event || typeof event !== 'object' || typeof event.id !== 'string') continue;
    if (!Number.isFinite(event.ts) || event.v !== 1) continue;
    if (event.lang === lang || (event.lang === null && event.type === 'profile.set'))
      mine.push(event);
  }
  mine.sort(compareEvents);
  const out: LearnEvent[] = [];
  let lastId: string | null = null;
  const seen = new Set<string>();
  for (const event of mine) {
    if (event.id === lastId || seen.has(event.id)) continue;
    seen.add(event.id);
    lastId = event.id;
    out.push(event);
  }
  return out;
}

const OWN_SOURCES: readonly ItemSource[] = ['lookup', 'lens-text', 'lens-object', 'error'];

/** Sources that mean "the learner told us they did not know this". */
export function isOwnSource(source: ItemSource): boolean {
  return OWN_SOURCES.includes(source);
}

function isRecallPrompt(prompt: PromptKind, kind: ItemKind): boolean {
  // For script and sound items, recognising the symbol or sound IS the skill.
  return prompt !== 'recognize' || kind === 'script' || kind === 'sound';
}

function stageOf(item: EngineItem): ItemStage {
  const qualifies =
    !item.failedLast &&
    item.recalls >= KNOWN_MIN_RECALLS &&
    item.credits >= KNOWN_MIN_CREDITS &&
    item.stability >= KNOWN_MIN_STABILITY_DAYS;
  if (qualifies) {
    item.everKnown = true;
    return 'known';
  }
  if (item.everKnown && item.failedLast) return 'lapsed';
  return item.recalls >= 1 ? 'learning' : 'introduced';
}

function makeItem(
  lang: LangCode,
  itemId: string,
  source: ItemSource,
  ts: number,
  snapshot: ItemSnapshot | undefined,
  lex: Map<string, LexEntry>,
  explicit: boolean,
): EngineItem {
  const kind = itemKindOf(itemId);
  const entry = lex.get(itemId);
  const rank = snapshot?.rank;
  const b = entry
    ? entry.b
    : typeof rank === 'number' && rank > 0
      ? rankToB(rank)
      : DEFAULT_B[kind];
  const item: EngineItem = {
    itemId,
    kind,
    lang,
    source,
    stage: 'introduced',
    introducedAt: ts,
    encounters: 0,
    recalls: 0,
    lapses: 0,
    lookups: 0,
    lastSeenAt: ts,
    stability: 0,
    difficulty: 0,
    dueAt: ts,
    b,
    memAt: 0,
    freshAt: 0,
    lastRating: 0,
    reviews: 0,
    successes: 0,
    credits: 0,
    lastCreditAt: 0,
    doubt: false,
    failedLast: false,
    everKnown: false,
    explicit,
    deferUntil: 0,
    lookupAt: 0,
  };
  if (snapshot) item.snapshot = snapshot;
  return item;
}

/** Count a meeting with an item; it earns credit towards "known" only if spaced from the last one. */
function meet(item: EngineItem, ts: number, credit: number): void {
  item.encounters++;
  if (item.credits === 0 || ts - item.lastCreditAt >= SPACED_GAP_MS) {
    item.credits += credit;
    item.lastCreditAt = ts;
  }
  if (ts > item.lastSeenAt) item.lastSeenAt = ts;
}

function isSkill(value: unknown): value is Skill {
  return typeof value === 'string' && (SKILLS as readonly string[]).includes(value);
}

function isStrand(value: unknown): value is Strand {
  return typeof value === 'string' && (STRANDS as readonly string[]).includes(value);
}

interface ActivityRecord extends RecentActivity {
  dayIdx: number;
  counted: boolean;
}

export function reduceEvents(
  lang: LangCode,
  events: LearnEvent[],
  lexicon: LexEntry[],
  now: number,
  clock: DayClock,
): EngineState {
  const lex = lexIndex(lexicon);
  const ordered = orderEvents(lang, events);

  const items = new Map<string, EngineItem>();
  let abilities: Abilities = freshAbilities();
  const errors: EngineError[] = [];
  const errorsByItem = new Map<string, EngineError[]>();
  const seenTasks: Record<string, number> = {};
  /** Each way a task has been played: `<taskId>#<variationId>`, `<taskId>#` for the base scenario. */
  const seenVariations: Record<string, number> = {};
  const seenCulture: Record<string, number> = {};
  const achieved = new Map<string, number>();
  const activities: ActivityRecord[] = [];
  const kindCount: Record<string, number> = {};
  const checkpoints: CheckpointRecord[] = [];
  /** Memory states of the words the learner has recalled: what the away loss is read from. */
  const pool = new MemoryPool();
  /** Level of the vocabulary the learner has OUTSIDE our records (placement, checkpoints, lookups). */
  let vocabulary: AbilityEstimate = freshAbility();
  const tracker = new FluencyTracker((at) => {
    const { held, slipping } = pool.picture(at, DESIRED_RETENTION);
    return memoryPicture(held, slipping, pool.size, vocabularyAt(vocabulary.theta));
  });
  const rankOf = (itemId: string, b?: number): number | null => {
    const entry = lex.get(itemId);
    if (entry) return entry.rank;
    return typeof b === 'number' && Number.isFinite(b) ? bToRank(b) : null;
  };
  /** A word we do not track that the learner turned out to know (1) or not to know (0). */
  const wordEvidence = (
    itemId: string,
    score: number,
    weight: number,
    ts: number,
    rank: number | null,
  ): void => {
    if (rank === null || itemKindOf(itemId) !== 'lex') return;
    vocabulary = applyWordEvidence(vocabulary, { rank, score, weight }, ts);
  };
  let studyMs = 0;
  let lastCheckpointAtStudyMs = 0;
  let goalDays = DEFAULT_WEEKLY_GOAL_DAYS;
  let startedLevel: string | null = null;

  let dayKey = '';
  let dayIdx = 0;
  let dayStart = 0;
  let lastTs = 0;

  for (const event of ordered) {
    const ts = event.ts;
    const key = clock.day(ts);
    if (key !== dayKey) {
      dayKey = key;
      dayIdx = clock.index(key);
      dayStart = clock.startOf(ts);
    }
    if (event.lang === lang) {
      tracker.advance(dayIdx, dayStart, abilities, studyMs);
      if (ts > lastTs) lastTs = ts;
    }

    switch (event.type) {
      case 'profile.set': {
        if (
          event.key === 'weeklyGoalDays' &&
          typeof event.value === 'number' &&
          Number.isFinite(event.value)
        ) {
          goalDays = Math.min(WEEKLY_GOAL_MAX, Math.max(WEEKLY_GOAL_MIN, Math.round(event.value)));
        } else if (
          event.key === 'startedLevel' &&
          event.lang === lang &&
          typeof event.value === 'string'
        ) {
          startedLevel = event.value;
        }
        break;
      }

      case 'item.introduced': {
        if (typeof event.itemId !== 'string') break;
        let item = items.get(event.itemId);
        if (!item) {
          item = makeItem(lang, event.itemId, event.source, ts, event.snapshot, lex, true);
          items.set(event.itemId, item);
          meet(item, ts, 1);
          if (isOwnSource(event.source)) {
            item.doubt = true;
            if (event.source === 'lookup') {
              item.lookups = 1;
              item.lookupAt = ts;
            }
            // Looked up or captured: if we had assumed this word known, the assumption was too generous.
            if (event.source !== 'error') {
              const rank = event.snapshot?.rank;
              wordEvidence(
                item.itemId,
                0,
                W_LOOKUP_WORD,
                ts,
                typeof rank === 'number' && rank > 0 ? rank : rankOf(item.itemId),
              );
            }
          }
        } else {
          if (!item.explicit) {
            item.explicit = true;
            item.source = event.source;
          }
          if (!item.snapshot && event.snapshot) {
            item.snapshot = event.snapshot;
            const rank = event.snapshot.rank;
            if (!lex.has(item.itemId) && typeof rank === 'number' && rank > 0)
              item.b = rankToB(rank);
          }
          if (ts < item.introducedAt) item.introducedAt = ts;
        }
        break;
      }

      case 'item.encounter': {
        if (typeof event.itemId !== 'string') break;
        let item = items.get(event.itemId);
        if (!item) {
          // A word met in passing and not looked up is not tracked — it only tells us that a
          // word we assumed known was read without help. A lookup starts tracking the word.
          if (!event.lookedUp) {
            wordEvidence(event.itemId, 1, W_READ_WORD, ts, rankOf(event.itemId));
            break;
          }
          item = makeItem(lang, event.itemId, 'lookup', ts, undefined, lex, false);
          items.set(event.itemId, item);
          wordEvidence(event.itemId, 0, W_LOOKUP_WORD, ts, rankOf(event.itemId));
        }
        meet(item, ts, 1);
        if (event.lookedUp) {
          item.lookups++;
          item.doubt = true;
          if (ts > item.lookupAt) item.lookupAt = ts;
        } else if (item.stability > 0 && !item.doubt && item.lastRating !== 1) {
          const until =
            ts +
            ENCOUNTER_DEFER_FRACTION * intervalDays(item.stability, DESIRED_RETENTION) * DAY_MS;
          if (until > item.deferUntil) item.deferUntil = until;
          // Met and understood without help: the memory is as fresh as it gets, though no stronger.
          if (ENCOUNTER_REFRESHES_RETRIEVABILITY) {
            item.freshAt = ts;
            if (item.kind === 'lex' && item.successes > 0)
              pool.put(item.itemId, ts, item.stability);
          }
        }
        item.stage = stageOf(item);
        break;
      }

      case 'item.review': {
        if (typeof event.itemId !== 'string') break;
        const rating = event.rating;
        if (rating !== 1 && rating !== 2 && rating !== 3 && rating !== 4) break;
        let item = items.get(event.itemId);
        if (!item) {
          const kind = itemKindOf(event.itemId);
          item = makeItem(
            lang,
            event.itemId,
            kind === 'script' || kind === 'sound' ? 'script' : 'frequency',
            ts,
            undefined,
            lex,
            false,
          );
          items.set(event.itemId, item);
        }
        const hadMemory = item.stability > 0;
        const memory = reviewMemory(
          hadMemory ? item : null,
          hadMemory ? ts - item.memAt : 0,
          rating,
        );
        item.stability = memory.stability;
        item.difficulty = memory.difficulty;
        item.reviews++;
        const success = rating >= 2;
        const unassisted = !event.assisted;
        const recall = isRecallPrompt(event.prompt, item.kind);
        if (success) {
          item.failedLast = false;
          if (unassisted) {
            item.successes++;
            if (recall) item.recalls++;
            item.doubt = false;
            const logged = errorsByItem.get(item.itemId);
            if (logged) for (const error of logged) if (error.ts < ts) error.repaired++;
          }
        } else {
          if (hadMemory) item.lapses++;
          item.failedLast = true;
          item.doubt = true;
        }
        meet(item, ts, success && unassisted && recall ? RECALL_CREDIT : 1);
        item.memAt = ts;
        item.freshAt = ts;
        item.lastRating = rating;
        item.deferUntil = 0;
        item.stage = stageOf(item);
        // Words the learner has recalled at least once without help make up their tracked vocabulary.
        if (item.kind === 'lex' && item.successes > 0) pool.put(item.itemId, ts, item.stability);
        tracker.markReview(ts);
        break;
      }

      case 'ability.evidence': {
        if (!isSkill(event.skill)) break;
        const before = abilities[event.skill];
        // Read against what we expect today: the estimate minus what forgetting has taken.
        const after = applyEvidence(
          before,
          event,
          ts,
          DECLINE_SKILL_FACTOR[event.skill] * tracker.deficit,
        );
        if (after !== before) {
          abilities = { ...abilities, [event.skill]: after };
          tracker.markEvidence(event.skill);
        }
        if (event.origin === 'placement') {
          // The reading placement also sets the vocabulary the learner is credited with.
          if (event.skill === 'reading') vocabulary = applyEvidence(vocabulary, event, ts);
        } else if (
          event.origin === 'checkpoint' &&
          typeof event.itemId === 'string' &&
          !items.has(event.itemId)
        ) {
          // A yes/no answer on a word we do not track tells us about that outside vocabulary.
          wordEvidence(event.itemId, event.score, event.weight, ts, rankOf(event.itemId, event.b));
        }
        break;
      }

      case 'production.scored': {
        if (event.skill !== 'speaking' && event.skill !== 'writing') break;
        const before = abilities[event.skill];
        const after = applyProduction(
          before,
          event,
          ts,
          DECLINE_SKILL_FACTOR[event.skill] * tracker.deficit,
        );
        if (after !== before) {
          abilities = { ...abilities, [event.skill]: after };
          tracker.markEvidence(event.skill);
        }
        break;
      }

      case 'error.logged': {
        const error: EngineError = {
          id: event.id,
          ts,
          said: event.said,
          corrected: event.corrected,
          note: event.note,
          category: event.category,
          repaired: 0,
          skill: event.skill === 'writing' ? 'writing' : 'speaking',
        };
        if (event.itemId) error.itemId = event.itemId;
        if (event.activityId) error.activityId = event.activityId;
        errors.push(error);
        if (event.itemId) {
          const list = errorsByItem.get(event.itemId);
          if (list) list.push(error);
          else errorsByItem.set(event.itemId, [error]);
        }
        break;
      }

      case 'activity.completed': {
        const ms = Number.isFinite(event.ms) ? Math.min(MAX_ACTIVITY_MS, Math.max(0, event.ms)) : 0;
        studyMs += ms;
        tracker.addStudy(ts, ms);
        const kind = String(event.kind);
        kindCount[kind] = (kindCount[kind] ?? 0) + 1;
        const record: ActivityRecord = {
          activityId: event.activityId,
          kind,
          strand: isStrand(event.strand) ? event.strand : 'language',
          ts,
          ms,
          completed: !!event.completed,
          dayIdx,
          // Checkpoints are measurement, not practice: they count as study time but belong to no strand.
          counted: kind !== 'checkpoint' && isStrand(event.strand),
        };
        if (event.taskId) {
          record.taskId = event.taskId;
          seenTasks[event.taskId] = Math.max(seenTasks[event.taskId] ?? 0, ts);
          // Logs from before variations existed carry no variation: that was the base scenario.
          const variationId =
            typeof event.variationId === 'string' && event.variationId ? event.variationId : '';
          if (variationId) record.variationId = variationId;
          const key = variationKey(event.taskId, variationId);
          seenVariations[key] = Math.max(seenVariations[key] ?? 0, ts);
        }
        if (event.cultureId) {
          record.cultureId = event.cultureId;
          seenCulture[event.cultureId] = Math.max(seenCulture[event.cultureId] ?? 0, ts);
        }
        // Can-do milestone (rule 12): the first time the real-world goal of a task was met.
        if (event.taskId && event.goalMet === true && !achieved.has(event.taskId)) {
          achieved.set(event.taskId, ts);
        }
        activities.push(record);
        break;
      }

      case 'checkpoint.completed': {
        lastCheckpointAtStudyMs = studyMs;
        checkpoints.push({
          vocabEstimate: Number.isFinite(event.vocabEstimate)
            ? Math.max(0, event.vocabEstimate)
            : 0,
          falseAlarmRate: Number.isFinite(event.falseAlarmRate)
            ? Math.min(1, Math.max(0, event.falseAlarmRate))
            : 0,
          atStudyMs: studyMs,
        });
        break;
      }

      case 'lens.captured':
      default:
        // The captured items arrive as item.introduced events; nothing else to fold.
        break;
    }
  }

  /* ───────────── trailing window: strands, review load ───────────── */

  const windowStart = now - STRAND_WINDOW_MS;
  const strandMs: Record<Strand, number> = { input: 0, output: 0, language: 0, fluency: 0 };
  const kindMs: Record<string, number> = {};
  let windowMs = 0;
  for (const activity of activities) {
    if (!activity.counted || activity.ts <= windowStart || activity.ts > now) continue;
    strandMs[activity.strand] += activity.ms;
    kindMs[activity.kind] = (kindMs[activity.kind] ?? 0) + activity.ms;
    windowMs += activity.ms;
  }
  const reviewShare = windowMs > 0 ? (kindMs['review'] ?? 0) / windowMs : 0;
  const retention =
    windowMs >= REVIEW_LOAD_MIN_WINDOW_MS && reviewShare > REVIEW_LOAD_THRESHOLD
      ? RELAXED_RETENTION
      : DESIRED_RETENTION;

  const { targets, cap, bootstrap } = strandTargets(
    lang,
    studyMs,
    startedLevel !== null && startedLevel !== 'new',
  );
  const share: Record<Strand, number> = { input: 0, output: 0, language: 0, fluency: 0 };
  let mostNeeded: Strand = STRAND_ORDER[0]!;
  let bestDeficit = -Infinity;
  for (const strand of STRAND_ORDER) {
    share[strand] = windowMs > 0 ? strandMs[strand] / windowMs : 0;
    const deficit = targets[strand] - share[strand];
    if (deficit > bestDeficit + 1e-9) {
      bestDeficit = deficit;
      mostNeeded = strand;
    }
  }
  const strands: StrandBalance = { ms: strandMs, share, mostNeeded, target: targets };

  /* ───────────── week progress (Mon–Sun, local time) ───────────── */

  const today = clock.day(now);
  const todayIdx = clock.index(today);
  const mondayIdx = todayIdx - clock.weekday(today);
  const perDay = new Map<number, number>();
  for (const activity of activities) {
    if (activity.dayIdx < mondayIdx || activity.dayIdx > mondayIdx + 6) continue;
    perDay.set(activity.dayIdx, (perDay.get(activity.dayIdx) ?? 0) + activity.ms);
  }
  const days: string[] = [];
  for (let idx = mondayIdx; idx <= mondayIdx + 6; idx++) {
    if ((perDay.get(idx) ?? 0) >= STUDY_DAY_MIN_MS) days.push(clock.keyOf(idx));
  }
  const week: WeekProgress = { daysThisWeek: days.length, goalDays, days };

  /* ───────────── items: due dates under the retention in force ───────────── */

  let wordsKnown = 0;
  for (const item of items.values()) {
    if (item.stability > 0 && item.lastRating !== 0) {
      let due = dueAfterReview(item.memAt, item.stability, item.lastRating, retention);
      if (item.lastRating !== 1 && item.deferUntil > due) due = Math.round(item.deferUntil);
      if (item.lookupAt > item.memAt && item.lookupAt < due) due = item.lookupAt;
      item.dueAt = due;
    } else {
      item.dueAt = item.introducedAt;
    }
    if (item.stage === 'known' && item.kind === 'lex') wordsKnown++;
  }

  /* ───────────── fluency ───────────── */

  // Every calendar day up to today gets a point; today's is evaluated at this instant.
  const outcome = tracker.finish(todayIdx, Math.max(now, lastTs), abilities, studyMs);
  // The band widens with time since each skill's last evidence.
  const widened = {} as Abilities;
  for (const skill of SKILLS) {
    const est = abilities[skill];
    widened[skill] =
      est.updatedAt > 0
        ? { ...est, sigma: widenedSigma(est.sigma, (now - est.updatedAt) / DAY_MS) }
        : est;
  }
  /** What the evidence supports, with memory fully refreshed … */
  const evidenced = reportAbilities(widened);
  /** … and where the learner stands today, after what forgetting has taken. */
  const reported = withAwayLoss(evidenced, outcome.memory.deficit);
  const fluency = summarise({ abilities: reported, outcome, wordsKnown, studyMs, checkpoints });

  const recent: RecentActivity[] = activities.slice(-RECENT_ACTIVITIES_KEPT).map((a) => {
    const out: RecentActivity = {
      activityId: a.activityId,
      kind: a.kind,
      strand: a.strand,
      ts: a.ts,
      ms: a.ms,
      completed: a.completed,
    };
    if (a.taskId) out.taskId = a.taskId;
    if (a.variationId) out.variationId = a.variationId;
    if (a.cultureId) out.cultureId = a.cultureId;
    return out;
  });

  return {
    lang,
    items,
    abilities: reported,
    fluency,
    strands,
    week,
    errors,
    seenTasks,
    seenVariations,
    seenCulture,
    canDo: [...achieved].map(([taskId, achievedAt]) => ({ taskId, achievedAt })),
    lastCheckpointAtStudyMs,
    eventCount: ordered.length,
    engine: {
      retention,
      recent,
      kindMs,
      windowMs,
      kindCount,
      targets,
      languageCap: cap,
      bootstrap,
      startedLevel,
      checkpoints: checkpoints.length,
      timeZone: clock.timeZone,
      asOf: now,
      evidenced,
      vocabulary:
        vocabulary.updatedAt > 0
          ? {
              ...vocabulary,
              sigma: widenedSigma(vocabulary.sigma, (now - vocabulary.updatedAt) / DAY_MS),
            }
          : vocabulary,
      memory: outcome.memory,
    },
  };
}
