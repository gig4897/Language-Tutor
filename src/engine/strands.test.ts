import { describe, expect, it } from 'vitest';
import type { NewEvent } from '@/contracts/learner';
import { createEngine } from './engine';
import { DAY_MS, HOUR_MS, MINUTE_MS } from './params';
import { strandTargets } from './state';
import { Log, T0, make } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });

describe('strand balance (rule 1)', () => {
  it('sums active time per strand over the trailing 7 days', () => {
    const log = new Log();
    const now = T0 + 10 * DAY_MS;
    log.append([make.activity('es', 'story', 60, { activityId: 'old' })], now - 8 * DAY_MS); // outside the window
    log.append([make.activity('es', 'story', 10, { activityId: 'a' })], now - 6 * DAY_MS);
    log.append([make.activity('es', 'culture', 5, { activityId: 'b' })], now - 5 * DAY_MS);
    log.append([make.activity('es', 'task', 15, { activityId: 'c' })], now - 4 * DAY_MS);
    log.append(
      [
        make.activity('es', 'review', 6, { activityId: 'd' }),
        make.activity('es', 'feedback', 2, { activityId: 'e' }),
        make.activity('es', 'perception', 2, { activityId: 'f' }),
      ],
      now - 3 * DAY_MS,
    );
    log.append(
      [
        make.activity('es', 'shadow', 5, { activityId: 'g' }),
        make.activity('es', 'retell', 5, { activityId: 'h' }),
      ],
      now - DAY_MS,
    );
    const { strands, fluency, engine: extras } = engine.reduce('es', log.events, [], now);
    expect(strands.ms).toEqual({
      input: 15 * MINUTE_MS,
      output: 15 * MINUTE_MS,
      language: 10 * MINUTE_MS,
      fluency: 10 * MINUTE_MS,
    });
    expect(strands.share).toEqual({ input: 0.3, output: 0.3, language: 0.2, fluency: 0.2 });
    expect(Object.values(strands.share).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(fluency.studyMs).toBe(110 * MINUTE_MS); // study time is all-time
    expect(extras.windowMs).toBe(50 * MINUTE_MS);
    expect(extras.kindMs).toMatchObject({ story: 10 * MINUTE_MS, review: 6 * MINUTE_MS });
  });

  it('names the strand furthest below its target; ties go to input (context first)', () => {
    const log = new Log();
    // Past the first ten hours, so the standard 25 % targets apply.
    log.append([make.activity('es', 'story', 120, { activityId: 'x1' })], T0 - 60 * DAY_MS);
    for (let i = 0; i < 6; i++)
      log.append(
        [make.activity('es', 'story', 120, { activityId: `x${i + 2}` })],
        T0 - 59 * DAY_MS + i * 3 * HOUR_MS,
      );
    const now = T0;
    expect(engine.reduce('es', log.events, [], now).strands.mostNeeded).toBe('input');

    log.append(
      [
        make.activity('es', 'story', 20, { activityId: 'a' }),
        make.activity('es', 'review', 10, { activityId: 'b' }),
        make.activity('es', 'shadow', 12, { activityId: 'c' }),
        make.activity('es', 'task', 4, { activityId: 'd' }),
      ],
      now - HOUR_MS,
    );
    const state = engine.reduce('es', log.events, [], now);
    expect(state.engine.targets).toEqual({
      input: 0.25,
      output: 0.25,
      language: 0.25,
      fluency: 0.25,
    });
    expect(state.strands.target).toEqual(state.engine.targets);
    expect(state.strands.mostNeeded).toBe('output');
  });

  it('checkpoints count as study time but belong to no strand', () => {
    const log = new Log();
    log.append(
      [
        make.activity('es', 'story', 10, { activityId: 'a' }),
        make.activity('es', 'checkpoint', 3, { activityId: 'b' }),
      ],
      T0,
    );
    const state = engine.reduce('es', log.events, [], T0 + HOUR_MS);
    expect(state.fluency.studyMs).toBe(13 * MINUTE_MS);
    expect(state.strands.ms).toEqual({ input: 10 * MINUTE_MS, output: 0, language: 0, fluency: 0 });
    expect(state.strands.share.input).toBe(1);
  });

  it('the first ~10 hours allow more language-focused work, fading into 25 % / 30 %', () => {
    const start = strandTargets('hi', 0);
    expect(start.targets.language).toBeCloseTo(0.32, 10);
    expect(start.cap).toBeCloseTo(0.4, 10);
    expect(start.bootstrap).toBe(true);
    for (const share of Object.values(start.targets)) {
      expect(share).toBeGreaterThanOrEqual(0.15);
      expect(share).toBeLessThanOrEqual(0.35);
    }
    expect(Object.values(start.targets).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);

    const latin = strandTargets('es', 0);
    expect(latin.targets.language).toBeLessThan(start.targets.language);
    expect(latin.cap).toBeCloseTo(0.4, 10);

    const fading = strandTargets('hi', 8 * HOUR_MS);
    expect(fading.cap).toBeCloseTo(0.35, 10);
    expect(fading.targets.language).toBeCloseTo(0.285, 10);

    const after = strandTargets('hi', 10 * HOUR_MS);
    expect(after).toEqual({
      targets: { input: 0.25, output: 0.25, language: 0.25, fluency: 0.25 },
      cap: 0.3,
      bootstrap: false,
    });

    // A learner who placed themselves above "new" has no bootstrap allowance.
    expect(strandTargets('hi', 0, true).cap).toBe(0.3);
  });
});

describe('week progress (rule 12: forgiving, no streak)', () => {
  const monday = Date.UTC(2026, 0, 5); // Monday 5 January 2026, 00:00 UTC

  it('counts distinct local days studied in the current Mon–Sun week', () => {
    const log = new Log();
    log.append([make.activity('es', 'story', 10, { activityId: 'prev' })], monday - 2 * HOUR_MS); // Sunday: last week
    log.append([make.activity('es', 'story', 10, { activityId: 'mon' })], monday + 9 * HOUR_MS);
    log.append([make.activity('es', 'task', 5, { activityId: 'mon2' })], monday + 20 * HOUR_MS);
    log.append(
      [make.activity('es', 'review', 4, { activityId: 'wed' })],
      monday + 2 * DAY_MS + 12 * HOUR_MS,
    );
    log.append(
      [make.activity('es', 'review', 0.5, { activityId: 'thu' })],
      monday + 3 * DAY_MS + 12 * HOUR_MS,
    ); // 30 s: not a study day
    const friday = monday + 4 * DAY_MS + 10 * HOUR_MS;
    const week = engine.reduce('es', log.events, [], friday).week;
    expect(week).toEqual({ daysThisWeek: 2, goalDays: 4, days: ['2026-01-05', '2026-01-07'] });

    // The following Monday starts a clean week; nothing is "lost".
    const next = engine.reduce('es', log.events, [], monday + 7 * DAY_MS + HOUR_MS).week;
    expect(next).toEqual({ daysThisWeek: 0, goalDays: 4, days: [] });
  });

  it("uses the learner's time zone for the day and the week boundary", () => {
    const log = new Log();
    log.append([make.activity('es', 'story', 10)], monday - 2 * HOUR_MS); // Sunday 22:00 UTC
    const now = monday + HOUR_MS;
    expect(createEngine({ timeZone: 'UTC' }).reduce('es', log.events, [], now).week.days).toEqual(
      [],
    );
    // In Tokyo it was already Monday morning.
    expect(
      createEngine({ timeZone: 'Asia/Tokyo' }).reduce('es', log.events, [], now).week.days,
    ).toEqual(['2026-01-05']);
    // In Los Angeles "now" is still Sunday, and the activity belongs to that Sunday's week.
    expect(
      createEngine({ timeZone: 'America/Los_Angeles' }).reduce('es', log.events, [], now).week.days,
    ).toEqual(['2026-01-04']);
  });

  it('takes the weekly goal from the profile (last write wins, clamped to 3–7)', () => {
    const log = new Log();
    const set = (value: unknown): NewEvent => ({
      type: 'profile.set',
      lang: null,
      key: 'weeklyGoalDays',
      value,
    });
    log.append([set(6)], T0);
    expect(engine.reduce('es', log.events, [], T0 + 1).week.goalDays).toBe(6);
    log.append([set(1)], T0 + 5);
    expect(engine.reduce('es', log.events, [], T0 + 10).week.goalDays).toBe(3);
    log.append([set('lots')], T0 + 20);
    expect(engine.reduce('es', log.events, [], T0 + 30).week.goalDays).toBe(3);
  });
});

describe('errors, seen content and checkpoints', () => {
  it("lists the learner's errors and counts later unassisted self-repairs", () => {
    const log = new Log();
    const itemId = 'gram:es:ser-vs-estar';
    log.append([make.review('es', itemId, 3)], T0); // before the error: not a repair
    log.append(
      [
        {
          type: 'error.logged',
          lang: 'es',
          said: 'soy cansado',
          corrected: 'estoy cansado',
          note: 'Use estar for states.',
          category: 'grammar',
          itemId,
          skill: 'speaking',
          activityId: 'task-1',
        },
      ],
      T0 + HOUR_MS,
    );
    let state = engine.reduce('es', log.events, [], T0 + 2 * HOUR_MS);
    expect(state.errors).toHaveLength(1);
    expect(state.errors[0]).toMatchObject({
      said: 'soy cansado',
      corrected: 'estoy cansado',
      category: 'grammar',
      itemId,
      repaired: 0,
      skill: 'speaking',
      activityId: 'task-1',
    });
    expect(state.errors[0]!.id).toBe(log.events[1]!.id);
    expect(state.errors[0]!.ts).toBe(T0 + HOUR_MS);

    log.append([make.review('es', itemId, 3, { assisted: true })], T0 + 3 * HOUR_MS); // after the form was modelled
    log.append([make.review('es', itemId, 1)], T0 + 4 * HOUR_MS); // failed
    state = engine.reduce('es', log.events, [], T0 + 5 * HOUR_MS);
    expect(state.errors[0]!.repaired).toBe(0);

    log.append([make.review('es', itemId, 3)], T0 + 6 * HOUR_MS);
    log.append([make.review('es', itemId, 3)], T0 + 3 * DAY_MS);
    state = engine.reduce('es', log.events, [], T0 + 4 * DAY_MS);
    expect(state.errors[0]!.repaired).toBe(2);
  });

  it('remembers which tasks and culture notes were used, and when last', () => {
    const log = new Log();
    log.append(
      [make.activity('es', 'task', 6, { taskId: 'task:es:order-coffee', activityId: 'a' })],
      T0,
    );
    log.append(
      [make.activity('es', 'culture', 4, { cultureId: 'cult:es:sobremesa', activityId: 'b' })],
      T0 + HOUR_MS,
    );
    log.append(
      [make.activity('es', 'retell', 4, { taskId: 'task:es:order-coffee', activityId: 'c' })],
      T0 + DAY_MS,
    );
    const state = engine.reduce('es', log.events, [], T0 + 2 * DAY_MS);
    expect(state.seenTasks).toEqual({ 'task:es:order-coffee': T0 + DAY_MS });
    expect(state.seenCulture).toEqual({ 'cult:es:sobremesa': T0 + HOUR_MS });
    expect(state.engine.recent.map((a) => a.kind)).toEqual(['task', 'culture', 'retell']);
    expect(state.engine.kindCount).toEqual({ task: 1, culture: 1, retell: 1 });
  });

  it('lists can-do milestones: tasks whose goal was met, with the first date (rule 12)', () => {
    const log = new Log();
    const task = (taskId: string, goalMet: boolean | undefined, activityId: string): NewEvent =>
      ({ ...make.activity('es', 'task', 6, { taskId, activityId }), goalMet }) as NewEvent;
    log.append([task('task:es:order-coffee', false, 'a')], T0);
    log.append([task('task:es:ask-directions', true, 'b')], T0 + HOUR_MS);
    log.append([task('task:es:order-coffee', true, 'c')], T0 + DAY_MS);
    log.append([task('task:es:order-coffee', true, 'd')], T0 + 2 * DAY_MS); // again: the first date stands
    log.append([task('task:es:buy-ticket', undefined, 'e')], T0 + 3 * DAY_MS); // left before the end
    const state = engine.reduce('es', log.events, [], T0 + 4 * DAY_MS);
    expect(state.canDo).toEqual([
      { taskId: 'task:es:ask-directions', achievedAt: T0 + HOUR_MS },
      { taskId: 'task:es:order-coffee', achievedAt: T0 + DAY_MS },
    ]);
    expect(engine.reduce('es', [], [], T0).canDo).toEqual([]);
  });

  it('tracks the study clock at the last checkpoint', () => {
    const log = new Log();
    for (let i = 0; i < 5; i++)
      log.append([make.activity('es', 'story', 60, { activityId: `s${i}` })], T0 + i * HOUR_MS);
    expect(engine.reduce('es', log.events, [], T0 + DAY_MS).lastCheckpointAtStudyMs).toBe(0);
    log.append(
      [
        {
          type: 'checkpoint.completed',
          lang: 'es',
          vocabEstimate: 300,
          falseAlarmRate: 0,
          atStudyMs: 123,
        },
      ],
      T0 + 6 * HOUR_MS,
    );
    log.append([make.activity('es', 'story', 60, { activityId: 'later' })], T0 + 7 * HOUR_MS);
    const state = engine.reduce('es', log.events, [], T0 + DAY_MS);
    // The replayed study clock is authoritative, not the device's own count in the event.
    expect(state.lastCheckpointAtStudyMs).toBe(5 * HOUR_MS);
    expect(state.fluency.studyMs).toBe(6 * HOUR_MS);
    expect(state.engine.checkpoints).toBe(1);
  });
});
