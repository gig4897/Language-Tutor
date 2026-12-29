/**
 * Which conversation to have next (rule 6).
 *
 * A task is a scenario. It can be played as written and in a few authored variations (a twist
 * on the scene, other facts, sometimes another goal), and every such way of playing it is
 * remembered on its own in `LearnerState.seenVariations`. The choice, in this order:
 *
 *   1. only tasks at the learner's level: the CEFR band they are working towards, and the next
 *      one once it is within about half a level. Never anything further above;
 *   2. something not played yet, for as long as anything at that level is left: a task never
 *      played first (as written), then a variation not yet played of a task that has been;
 *   3. once everything has been played, the one played longest ago;
 *   4. a healthy mix of kinds: never two discussions running, and from A2 a personal
 *      conversation about every third task.
 *
 * Pure and deterministic. Repeating the SAME conversation for fluency (rule 8) does not come
 * through here: the selector's retell plan carries the task and variation that were just played.
 */
import type { TaskScenario } from '@/contracts/content';
import { cefrToB } from '@/contracts/difficulty';
import { CEFR_LEVELS } from '@/contracts/languages';
import { hash01, variationKey } from './ids';
import { PERSONAL_EVERY, PERSONAL_MIN_LEVEL, TASK_MAX_ABOVE, TASK_STRETCH } from './params';

export type TaskKind = NonNullable<TaskScenario['kind']>;

export interface TaskChoiceInput {
  tasks: readonly TaskScenario[];
  /** The learner's overall level (0 = nothing yet, 1 = A1 reached, 2 = A2 reached …). */
  level: number;
  seenTasks: Readonly<Record<string, number>>;
  /** Absent in states built before variations existed: a played task then counts as played as written. */
  seenVariations?: Readonly<Record<string, number>>;
  interests?: readonly string[];
}

export interface TaskChoice {
  task: TaskScenario;
  /** The variation to play; absent for the scenario as written. */
  variationId?: string;
  /** 'new': never played. 'variation': played before, in another way. 'again': this very one has been played. */
  how: 'new' | 'variation' | 'again';
}

export function taskKindOf(task: Pick<TaskScenario, 'kind'>): TaskKind {
  return task.kind ?? 'situation';
}

export function interestScore(text: string, interests: readonly string[]): number {
  if (interests.length === 0) return 0;
  const haystack = text.toLowerCase();
  let score = 0;
  for (const tag of interests) if (tag && haystack.includes(tag.toLowerCase())) score++;
  return score;
}

function band(cefr: string): number {
  const i = (CEFR_LEVELS as readonly string[]).indexOf(cefr);
  return i < 0 ? 3 : i + 1; // 1 = A1 … 6 = C2
}

/** The tasks a learner at `level` may be given: their band, plus the next once it is within reach. */
export function tasksAtLevel(tasks: readonly TaskScenario[], level: number): TaskScenario[] {
  const working = Math.min(6, Math.max(1, Math.floor(level) + 1));
  const reachable = tasks.filter((task) => cefrToB(task.cefr) <= level + TASK_MAX_ABOVE + 1e-9);
  const atLevel = reachable.filter((task) => band(task.cefr) >= working);
  if (atLevel.length > 0) return atLevel;
  // Nothing in the pack at this level (a learner beyond its hardest tasks): the hardest it has.
  let top = 0;
  for (const task of reachable) top = Math.max(top, band(task.cefr));
  return reachable.filter((task) => band(task.cefr) === top);
}

interface Way {
  task: TaskScenario;
  variationId?: string;
  /** When this way was last played; undefined if never. */
  playedAt?: number;
  /** When the task was last played in any way; undefined if never. */
  taskPlayedAt?: number;
  /** Position among the task's ways: 0 = as written, then the variations in authored order. */
  order: number;
}

export function chooseTask(input: TaskChoiceInput): TaskChoice | null {
  const { level, seenTasks } = input;
  const interests = input.interests ?? [];
  const pool = tasksAtLevel(input.tasks, level);
  if (pool.length === 0) return null;

  const seenVariations = input.seenVariations ?? {};
  const legacy = input.seenVariations === undefined;
  const playedAt = (task: TaskScenario, variationId?: string): number | undefined => {
    const at = seenVariations[variationKey(task.id, variationId)];
    if (at !== undefined) return at;
    return legacy && variationId === undefined ? seenTasks[task.id] : undefined;
  };

  const ways: Way[] = [];
  for (const task of pool) {
    const ids: Array<string | undefined> = [undefined, ...(task.variations ?? []).map((v) => v.id)];
    let latest: number | undefined = seenTasks[task.id];
    const own = ids.map((variationId, order): Way => {
      const at = playedAt(task, variationId);
      if (at !== undefined && (latest === undefined || at > latest)) latest = at;
      return { task, variationId, playedAt: at, order };
    });
    for (const way of own) way.taskPlayedAt = latest;
    ways.push(...own);
  }

  // What was played lately, newest first: one entry per task, by its last conversation.
  const kindById = new Map(input.tasks.map((task) => [task.id, taskKindOf(task)]));
  const lately = Object.entries(seenTasks)
    .filter(([id]) => kindById.has(id))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([id]) => kindById.get(id)!);
  const sincePersonal = lately.indexOf('personal') < 0 ? lately.length : lately.indexOf('personal');
  const personalDue = level >= PERSONAL_MIN_LEVEL && sincePersonal >= PERSONAL_EVERY - 1;

  /** Narrow to the ways that pass, unless that would leave nothing. */
  const prefer = (list: Way[], test: (way: Way) => boolean): Way[] => {
    const kept = list.filter(test);
    return kept.length > 0 ? kept : list;
  };

  // Closest to just above the learner's level, with a nudge towards their interests.
  const rank = (task: TaskScenario): number =>
    Math.abs(cefrToB(task.cefr) - (level + TASK_STRETCH)) -
    0.05 *
      interestScore(
        `${task.title} ${task.goal} ${task.setting.place} ${task.setting.scene}`,
        interests,
      ) +
    0.01 * hash01(task.id);

  const unplayed = ways.filter((way) => way.playedAt === undefined);
  let candidates = unplayed.length > 0 ? unplayed : ways;
  if (lately[0] === 'discussion')
    candidates = prefer(candidates, (way) => taskKindOf(way.task) !== 'discussion');

  if (unplayed.length > 0) {
    // A task never played comes before a new variation of one that has been.
    candidates = prefer(candidates, (way) => way.taskPlayedAt === undefined && way.order === 0);
    if (personalDue) candidates = prefer(candidates, (way) => taskKindOf(way.task) === 'personal');
    const best = [...candidates].sort(
      (a, b) =>
        (a.taskPlayedAt ?? -1) - (b.taskPlayedAt ?? -1) || // the task left alone longest
        rank(a.task) - rank(b.task) ||
        a.order - b.order,
    )[0]!;
    return pick(best, best.taskPlayedAt === undefined ? 'new' : 'variation');
  }

  if (personalDue) candidates = prefer(candidates, (way) => taskKindOf(way.task) === 'personal');
  const oldest = [...candidates].sort(
    (a, b) =>
      (a.taskPlayedAt ?? 0) - (b.taskPlayedAt ?? 0) ||
      (a.playedAt ?? 0) - (b.playedAt ?? 0) ||
      rank(a.task) - rank(b.task) ||
      a.order - b.order,
  )[0]!;
  return pick(oldest, 'again');
}

function pick(way: Way, how: TaskChoice['how']): TaskChoice {
  const choice: TaskChoice = { task: way.task, how };
  if (way.variationId !== undefined) choice.variationId = way.variationId;
  return choice;
}
