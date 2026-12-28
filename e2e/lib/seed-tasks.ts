/**
 * Builds an export file for a learner who has already had many conversations, so that a spec can
 * watch what the engine serves next without playing its way there. Run with tsx:
 *
 *   pnpm exec tsx e2e/lib/seed-tasks.ts <out.json> <lang> variations
 *   pnpm exec tsx e2e/lib/seed-tasks.ts <out.json> <lang> kinds
 *
 * `variations`: a beginner who has played every task at their level as written, and every
 *   variation of every task but one. What is left unplayed are the variations of that one task,
 *   so it is the next conversation — and the one after it.
 * `kinds`: a learner placed at B1 who has played every task at that level but one personal
 *   conversation and one discussion.
 *
 * Every event comes from the engine's own `record.*` helpers and `placementEvents`, stamped in
 * the past; the spec brings the file in through the app's own Import. The last line printed is a
 * JSON summary, including what the engine's own task choice says comes next.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ActivityPlan, LangCode, LearnEvent, NewEvent, TaskScenario } from '../../src/contracts';
import { createEngine, record } from '../../src/engine';
import { overallLevel } from '../../src/engine/ability';
import { chooseTask, taskKindOf, tasksAtLevel } from '../../src/engine/task-choice';

const [out, langArg, mode] = process.argv.slice(2);
const lang = (langArg ?? 'fr') as LangCode;
if (!out || (mode !== 'variations' && mode !== 'kinds')) throw new Error('usage: tsx e2e/lib/seed-tasks.ts <out.json> <lang> variations|kinds');

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const tasks = JSON.parse(readFileSync(path.resolve(`public/packs/${lang}/authored/tasks.json`), 'utf8')) as TaskScenario[];

const engine = createEngine();
const events: LearnEvent[] = [];
const append = (list: NewEvent[], at: number) => {
  list.forEach((event, i) => events.push({ ...event, id: randomUUID(), ts: at + i, device: 'seeded-tasks', v: 1 } as LearnEvent));
};
const stateAt = (now: number) => engine.reduce(lang, events, [], now);

const now = Date.now();
let at = now - 40 * DAY;
append(
  [
    ...record.setActiveLang(lang),
    ...record.setReason('To talk with people'),
    ...record.setInterests(['food', 'travel']),
    ...record.setWeeklyGoalDays(5),
    // A beginner for the variations; someone who placed themselves at B1 for the kinds
    // (discussions start at that level).
    ...(mode === 'kinds' ? engine.placementEvents({ lang, selfReport: 'B1' }) : []),
  ],
  at,
);
const level = overallLevel(stateAt(now).abilities);
const pool = tasksAtLevel(tasks, level);

let n = 0;
const plan = (kind: ActivityPlan['kind'], seed: ActivityPlan['seed'] = {}): ActivityPlan => ({
  id: `seed-${kind}-${++n}`,
  kind,
  strand: kind === 'task' ? 'output' : kind === 'story' ? 'input' : kind === 'speedread' ? 'fluency' : 'language',
  lang,
  reason: 'Seeded history',
  estMinutes: 5,
  level,
  reviewItemIds: [],
  newItemIds: [],
  constraints: { coverage: [0.95, 0.98], maxNewItems: 0, lengthTokens: 60, romanization: 'off', metaLanguage: 'en' },
  seed,
  needsModel: kind === 'task',
  skills: ['writing', 'reading'],
});
/** One conversation, long ago enough to be outside this week's balance. No debrief: nothing is claimed about ability. */
const play = (task: TaskScenario, variationId?: string) => {
  at += 3 * 60 * MINUTE;
  append(
    record.taskFinished({ plan: plan('task', { taskId: task.id, variationId }), state: stateAt(at), task, skill: 'writing', tutorTokens: 60, learnerTokens: 40, ms: 5 * MINUTE, completed: true, now: at }),
    at,
  );
};

let expected: Record<string, unknown>;
if (mode === 'variations') {
  // The one task whose variations are left: the first at this level that has at least two.
  const kept = pool.find((task) => (task.variations?.length ?? 0) >= 2);
  if (!kept) throw new Error(`no task at level ${level} has two variations`);
  play(kept); // played first, so it is the one left alone longest
  for (const task of pool) if (task !== kept) play(task);
  for (const task of pool) if (task !== kept) for (const variation of task.variations ?? []) play(task, variation.id);
  expected = { task: kept.id, title: kept.title, variations: (kept.variations ?? []).map((v) => ({ id: v.id, twist: v.twist })) };
} else {
  const personal = pool.find((task) => taskKindOf(task) === 'personal');
  const discussion = pool.find((task) => taskKindOf(task) === 'discussion');
  if (!personal || !discussion) throw new Error(`level ${level} has no personal task or no discussion`);
  // Everything else, the situations last: with two situations just played, a personal one is due.
  const others = pool.filter((task) => task !== personal && task !== discussion);
  for (const task of [...others.filter((t) => taskKindOf(t) !== 'situation'), ...others.filter((t) => taskKindOf(t) === 'situation')]) play(task);
  expected = { personal: { id: personal.id, title: personal.title }, discussion: { id: discussion.id, title: discussion.title } };
}

// This week: plenty of reading, review and fluency work, so that a conversation is what is
// most needed and comes first. (Plain activity records: they claim nothing about ability.)
at = now - 2 * DAY;
for (const kind of ['story', 'review', 'speedread'] as const) {
  at += 60 * MINUTE;
  append(record.activityFinished({ plan: plan(kind), ms: 30 * MINUTE, completed: true, now: at }), at);
}
// A check-in from before set exams were dropped: old logs hold them, and must still read.
append([{ type: 'checkpoint.completed', lang, vocabEstimate: mode === 'kinds' ? 1500 : 150, falseAlarmRate: 0, atStudyMs: 0 } as NewEvent], at + MINUTE);

const state = stateAt(now);
const next = chooseTask({ tasks, level: overallLevel(state.abilities), seenTasks: state.seenTasks, seenVariations: state.seenVariations, interests: ['food', 'travel'] });

const file = {
  format: 'continuo-export',
  version: 1,
  exportedAt: new Date(now).toISOString(),
  events,
};
writeFileSync(out, JSON.stringify(file));
console.log(
  JSON.stringify({
    events: events.length,
    level: Math.round(level * 100) / 100,
    pool: pool.length,
    played: Object.keys(state.seenVariations ?? {}).length,
    next: next ? { task: next.task.id, variationId: next.variationId ?? null, how: next.how, kind: taskKindOf(next.task) } : null,
    expected,
  }),
);
