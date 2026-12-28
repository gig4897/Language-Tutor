import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TaskScenario } from '@/contracts/content';
import { zTaskScenario } from '@/contracts/content';
import { cefrToB } from '@/contracts/difficulty';
import { LANG_CODES, type LangCode } from '@/contracts/languages';
import { variationKey } from './ids';
import { PERSONAL_EVERY, TASK_MAX_ABOVE } from './params';
import { chooseTask, taskKindOf, tasksAtLevel, type TaskChoice } from './task-choice';
import { makePacks } from './testkit';

const root = resolve(__dirname, '../..');

/** The tasks the content teams wrote, as published. */
function authored(lang: LangCode): TaskScenario[] {
  const raw = JSON.parse(readFileSync(resolve(root, `content/${lang}/tasks.json`), 'utf8'));
  return zTaskScenario.array().parse(raw);
}

interface Played {
  seenTasks: Record<string, number>;
  seenVariations: Record<string, number>;
}

/** Choose, play, record — as the reducer records it — `count` times at a fixed level. */
function run(tasks: TaskScenario[], level: number, count: number, interests: string[] = []) {
  const played: Played = { seenTasks: {}, seenVariations: {} };
  const choices: TaskChoice[] = [];
  for (let i = 0; i < count; i++) {
    const choice = chooseTask({ tasks, level, interests, ...played });
    if (!choice) break;
    choices.push(choice);
    const at = 1000 + i;
    played.seenTasks[choice.task.id] = at;
    played.seenVariations[variationKey(choice.task.id, choice.variationId)] = at;
  }
  return { choices, played };
}

const waysOf = (tasks: TaskScenario[]): number =>
  tasks.reduce((n, task) => n + 1 + (task.variations?.length ?? 0), 0);

const LEVELS: Array<[name: string, level: number]> = [
  ['A1', 0.3],
  ['A2', 1.3],
  ['B1', 2.3],
  ['B2', 3.3],
];

describe.each(LANG_CODES)('300 conversations in a row from the authored tasks (%s)', (lang) => {
  const tasks = authored(lang);

  it.each(LEVELS)(
    'working towards %s: nothing is played twice while anything at that level is left',
    (_name, level) => {
      const pool = tasksAtLevel(tasks, level);
      const total = waysOf(pool);
      expect(pool.length).toBeGreaterThanOrEqual(10);
      const { choices } = run(tasks, level, 300);
      expect(choices).toHaveLength(300);

      const seen = new Set<string>();
      const playedTasks = new Set<string>();
      choices.forEach((choice, i) => {
        const key = variationKey(choice.task.id, choice.variationId);
        const step = `conversation ${i + 1}: ${key}`;
        // Never from outside the learner's level.
        expect(pool, step).toContain(choice.task);
        expect(cefrToB(choice.task.cefr), step).toBeLessThanOrEqual(level + TASK_MAX_ABOVE);
        if (seen.size < total) {
          expect(seen.has(key), step).toBe(false);
          // A task never played comes before any variation of one that has been — except that
          // a discussion never follows a discussion: then a variation of something else comes
          // in between.
          const fresh = pool.filter((task) => !playedTasks.has(task.id));
          const previous = choices[i - 1];
          const onlyDiscussionsLeft =
            fresh.every((task) => taskKindOf(task) === 'discussion') &&
            !!previous &&
            taskKindOf(previous.task) === 'discussion';
          if (fresh.length > 0 && !onlyDiscussionsLeft) {
            expect(playedTasks.has(choice.task.id), step).toBe(false);
            expect(choice.variationId, step).toBeUndefined();
            expect(choice.how, step).toBe('new');
          } else if (fresh.length > 0) {
            expect(taskKindOf(choice.task), step).not.toBe('discussion');
            expect(choice.how, step).toBe('variation');
          } else {
            expect(choice.how, step).toBe('variation');
          }
        } else {
          expect(choice.how, step).toBe('again');
        }
        // A variation that is served is one the task really has.
        if (choice.variationId !== undefined)
          expect(
            (choice.task.variations ?? []).map((v) => v.id),
            step,
          ).toContain(choice.variationId);
        seen.add(key);
        playedTasks.add(choice.task.id);
      });
      // Everything at the level gets played before the repeats begin (or the run ends first).
      expect(seen.size).toBe(Math.min(300, total));
    },
  );

  it.each(LEVELS)('working towards %s: a healthy mix of kinds', (name, level) => {
    const pool = tasksAtLevel(tasks, level);
    const total = waysOf(pool);
    const { choices } = run(tasks, level, 300);
    const kinds = choices.map((choice) => taskKindOf(choice.task));

    // Never two discussions running, as long as anything else could have been played.
    const others = pool.some((task) => taskKindOf(task) !== 'discussion');
    expect(others).toBe(true);
    const unplayedLeft = (i: number, test: (task: TaskScenario) => boolean): boolean => {
      const before = new Set(
        choices.slice(0, i).map((c) => variationKey(c.task.id, c.variationId)),
      );
      return pool.some(
        (task) =>
          test(task) &&
          [undefined, ...(task.variations ?? []).map((v) => v.id)].some(
            (id) => !before.has(variationKey(task.id, id)),
          ),
      );
    };
    for (let i = 1; i < kinds.length; i++) {
      if (kinds[i] !== 'discussion' || kinds[i - 1] !== 'discussion') continue;
      // Only allowed when every way of playing the other kinds is used up and discussions are not.
      expect(i, `two discussions running at ${i}`).toBeLessThan(total);
      expect(
        unplayedLeft(i, (task) => taskKindOf(task) !== 'discussion'),
        `two discussions running at ${i}`,
      ).toBe(false);
    }

    // From A2, personal conversations come round regularly: never more than a few tasks apart
    // while there is a personal one to play.
    const personal = pool.filter((task) => taskKindOf(task) === 'personal');
    if (level >= 1) {
      expect(personal.length, name).toBeGreaterThan(0);
      let gap = 0;
      kinds.forEach((kind, i) => {
        if (kind === 'personal') gap = 0;
        else gap++;
        // While tasks never played are left, a personal one has to be among them; after that,
        // a personal variation has to be left; once everything has been played, one always is.
        const before = new Set(choices.slice(0, i).map((c) => c.task.id));
        const fresh = pool.filter((task) => !before.has(task.id));
        const available =
          fresh.length > 0
            ? fresh.some((task) => taskKindOf(task) === 'personal')
            : i >= total || unplayedLeft(i, (task) => taskKindOf(task) === 'personal');
        if (available) expect(gap, `conversation ${i + 1}`).toBeLessThan(PERSONAL_EVERY);
      });
      const share = kinds.filter((kind) => kind === 'personal').length / kinds.length;
      expect(share).toBeGreaterThan(0.15);
      expect(share).toBeLessThan(0.45);
    }
    if (pool.some((task) => taskKindOf(task) === 'discussion'))
      expect(kinds.filter((kind) => kind === 'discussion').length).toBeGreaterThan(10);
  });

  it('is deterministic', () => {
    const key = (c: TaskChoice) => variationKey(c.task.id, c.variationId);
    expect(run(tasks, 2.3, 60).choices.map(key)).toEqual(run(tasks, 2.3, 60).choices.map(key));
  });
});

describe('the level of a task', () => {
  const tasks = makePacks('es').tasks; // eight each at A1, A2, B1, B2

  it('is never more than about half a level above the learner, whatever has been played', () => {
    for (let level = 0; level <= 6; level += 0.05) {
      const { choices } = run(tasks, level, 40);
      for (const choice of choices)
        expect(cefrToB(choice.task.cefr), `level ${level.toFixed(2)}`).toBeLessThanOrEqual(
          level + TASK_MAX_ABOVE + 1e-9,
        );
    }
  });

  it("serves the band the learner is working towards, and the next one once it is within reach", () => {
    const bands = (level: number) => [...new Set(tasksAtLevel(tasks, level).map((t) => t.cefr))];
    expect(bands(0)).toEqual(['A1']);
    expect(bands(0.5)).toEqual(['A1']);
    expect(bands(0.95)).toEqual(['A1', 'A2']);
    expect(bands(1.2)).toEqual(['A2']);
    expect(bands(1.95)).toEqual(['A2', 'B1']);
    expect(bands(2)).toEqual(['B1']);
    expect(bands(3.4)).toEqual(['B2']);
    // Beyond the hardest tasks in the pack: its hardest ones, rather than nothing.
    expect(bands(5.2)).toEqual(['B2']);
  });

  it('once the next band is within reach, its unplayed tasks come first', () => {
    const { choices } = run(tasks, 1.95, 4);
    expect(choices.map((c) => c.task.cefr)).toEqual(['B1', 'B1', 'B1', 'B1']);
  });

  it('has nothing to offer when every task in the pack is too hard', () => {
    const hard = tasks.filter((task) => task.cefr === 'B2');
    expect(chooseTask({ tasks: hard, level: 0.4, seenTasks: {}, seenVariations: {} })).toBeNull();
    expect(chooseTask({ tasks: [], level: 2, seenTasks: {} })).toBeNull();
  });
});

describe('variations', () => {
  const tasks = makePacks('es').tasks.filter((task) => task.cefr === 'A1');
  const withVariations = tasks.filter((task) => (task.variations?.length ?? 0) > 0);

  it('a task comes round again as a variation not yet played, in the order written', () => {
    expect(withVariations.map((t) => t.id)).toEqual(['task:es:a1-1', 'task:es:a1-6']);
    const { choices } = run(tasks, 0.2, 12);
    expect(choices.slice(0, 8).every((c) => c.how === 'new' && c.variationId === undefined)).toBe(
      true,
    );
    const second = choices.slice(8, 12);
    expect(second.every((c) => c.how === 'variation')).toBe(true);
    // The task left alone longest first, and each task's variations in authored order.
    const firstPlayed = choices.slice(0, 8).map((c) => c.task.id);
    const order = withVariations
      .map((t) => t.id)
      .sort((a, b) => firstPlayed.indexOf(a) - firstPlayed.indexOf(b));
    expect(second.map((c) => `${c.task.id}#${c.variationId}`)).toEqual([
      `${order[0]}#busy`,
      `${order[1]}#busy`,
      `${order[0]}#closing`,
      `${order[1]}#closing`,
    ]);
  });

  it('once every way has been played, the one played longest ago comes back', () => {
    const total = waysOf(tasks); // 8 as written + 4 variations
    expect(total).toBe(12);
    const { choices } = run(tasks, 0.2, 30);
    const again = choices.slice(total);
    expect(again.every((c) => c.how === 'again')).toBe(true);
    // No task twice running, and every task comes back before any comes back twice.
    for (let i = 1; i < again.length; i++) expect(again[i]!.task.id).not.toBe(again[i - 1]!.task.id);
    expect(new Set(again.slice(0, 8).map((c) => c.task.id)).size).toBe(8);
  });

  it('a state from before variations existed counts a played task as played as written', () => {
    const one = withVariations[0]!;
    const seenTasks = Object.fromEntries(tasks.map((task, i) => [task.id, 100 + i]));
    seenTasks[one.id] = 1; // played longest ago
    const choice = chooseTask({ tasks, level: 0.2, seenTasks });
    expect(choice).toMatchObject({ task: one, variationId: 'busy', how: 'variation' });
  });

  it("prefers the learner's interests among tasks never played", () => {
    const { choices } = run(tasks, 0.2, 1, ['football']);
    expect(choices[0]!.task.id).toBe('task:es:a1-3'); // "A1 task 3 about football"
  });
});

describe('kinds', () => {
  const all = makePacks('es').tasks;

  it('personal conversations get no special share below A2', () => {
    const tasks = all.filter((task) => task.cefr === 'A1').map((task, i) => ({
      ...task,
      kind: i < 2 ? ('personal' as const) : ('situation' as const),
    }));
    const { choices } = run(tasks, 0.3, 8);
    // All eight get played once; where the two personal ones fall is left to the ranking.
    expect(new Set(choices.map((c) => c.task.id)).size).toBe(8);
  });

  it('from A2 every third conversation is a personal one while there is one to play', () => {
    const tasks = all.filter((task) => task.cefr === 'A2').map((task, i) => ({
      ...task,
      kind: i % 2 === 0 ? ('personal' as const) : ('situation' as const),
      variations: undefined,
    }));
    const kinds = run(tasks, 1.3, 8).choices.map((c) => taskKindOf(c.task));
    // Four personal and four situations: all played once, and never three situations running
    // while a personal one is left.
    expect(kinds.filter((kind) => kind === 'personal')).toHaveLength(4);
    const lastPersonal = kinds.lastIndexOf('personal');
    for (let i = 2; i <= lastPersonal; i++)
      expect(kinds.slice(i - 2, i + 1), `at ${i}`).toContain('personal');
  });

  it('the share holds when every task has been played', () => {
    const tasks = all.filter((task) => task.cefr === 'A2').map((task, i) => ({
      ...task,
      kind: i === 0 ? ('personal' as const) : ('situation' as const),
      variations: undefined,
    }));
    const kinds = run(tasks, 1.3, 38).choices.map((c) => taskKindOf(c.task)).slice(8);
    // One personal task among eight: it still comes back every third conversation.
    for (let i = 2; i < kinds.length; i++)
      expect(kinds.slice(i - 2, i + 1), `at ${i}`).toContain('personal');
  });

  it('a discussion is never followed by another while something else is left', () => {
    const tasks = all.filter((task) => task.cefr === 'B1').map((task, i) => ({
      ...task,
      kind: i < 5 ? ('discussion' as const) : ('situation' as const),
      variations: undefined,
    }));
    const kinds = run(tasks, 2.3, 8).choices.map((c) => taskKindOf(c.task));
    for (let i = 1; i < 6; i++)
      expect(kinds[i] === 'discussion' && kinds[i - 1] === 'discussion', `at ${i}`).toBe(false);
    // Three situations cannot separate five discussions for ever: the last ones do run together,
    // because an unplayed task still comes before a repeat.
    expect(kinds.filter((kind) => kind === 'discussion')).toHaveLength(5);
  });
});
