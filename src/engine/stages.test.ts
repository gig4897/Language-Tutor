import { describe, expect, it } from 'vitest';
import { createEngine } from './engine';
import { DAY_MS, HOUR_MS, KNOWN_MIN_CREDITS, KNOWN_MIN_STABILITY_DAYS, MINUTE_MS } from './params';
import { Log, T0, make } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const ITEM = 'lex:es:perro|noun';
const at = (log: Log, now: number) => engine.reduce('es', log.events, [], now).items.get(ITEM)!;

/** Introduce, then recall successfully on a realistic schedule until the memory is stable. */
function untilStable(log: Log): number {
  log.append([make.intro('es', ITEM)], T0);
  log.append([make.review('es', ITEM, 3)], T0 + 10 * MINUTE_MS);
  log.append([make.review('es', ITEM, 3)], T0 + 2 * DAY_MS);
  log.append([make.review('es', ITEM, 3)], T0 + 13 * DAY_MS);
  return T0 + 13 * DAY_MS;
}

describe('item stages (rule 3)', () => {
  it('introduced → learning on the first unassisted recall', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    expect(at(log, T0 + 1).stage).toBe('introduced');
    log.append([make.review('es', ITEM, 1)], T0 + MINUTE_MS);
    expect(at(log, T0 + 2 * MINUTE_MS).stage).toBe('introduced'); // a failure is not a recall
    log.append([make.review('es', ITEM, 3)], T0 + 15 * MINUTE_MS);
    expect(at(log, T0 + 16 * MINUTE_MS).stage).toBe('learning');
  });

  it('becomes known only with ~10 spaced meetings, recalls AND a stable memory', () => {
    const log = new Log();
    const last = untilStable(log);
    let item = at(log, last + 1);
    expect(item.stability).toBeGreaterThanOrEqual(KNOWN_MIN_STABILITY_DAYS);
    expect(item.recalls).toBe(3);
    // Introduction (1) + two spaced recalls (2 each); the first recall came 10 minutes after the introduction.
    expect(item.credits).toBe(5);
    expect(item.stage).toBe('learning');

    // Meet it in input on following days: each spaced meeting is one credit.
    let t = last;
    while (item.credits < KNOWN_MIN_CREDITS - 1) {
      t += DAY_MS;
      log.append([make.encounter('es', ITEM)], t);
      item = at(log, t + 1);
      expect(item.stage).toBe('learning');
    }
    t += DAY_MS;
    log.append([make.encounter('es', ITEM)], t);
    item = at(log, t + 1);
    expect(item.credits).toBe(KNOWN_MIN_CREDITS);
    expect(item.stage).toBe('known');
    expect(engine.reduce('es', log.events, [], t + 1).fluency.wordsKnown).toBe(1);
  });

  it('meetings on the same day are not spaced and earn one credit between them', () => {
    const log = new Log();
    const last = untilStable(log);
    const before = at(log, last + 1);
    const credits = before.credits;
    const encounters = before.encounters;
    for (let i = 1; i <= 6; i++)
      log.append([make.encounter('es', ITEM)], last + DAY_MS + i * 20 * MINUTE_MS);
    const item = at(log, last + 2 * DAY_MS);
    expect(item.encounters).toBe(encounters + 6);
    expect(item.credits).toBe(credits + 1);
    expect(item.stage).toBe('learning');
  });

  it('passive meetings alone never make an item known', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    for (let day = 1; day <= 30; day++) log.append([make.encounter('es', ITEM)], T0 + day * DAY_MS);
    const item = at(log, T0 + 31 * DAY_MS);
    expect(item.encounters).toBe(31);
    expect(item.recalls).toBe(0);
    expect(item.stage).toBe('introduced');
  });

  it('assisted successes and recognition-only successes do not count as recall for words', () => {
    const log = new Log();
    log.append([make.intro('es', ITEM)], T0);
    for (let i = 0; i < 6; i++) {
      log.append([make.review('es', ITEM, 3, { assisted: true })], T0 + (1 + i * 9) * DAY_MS);
      log.append(
        [make.review('es', ITEM, 3, { prompt: 'recognize', skill: 'reading' })],
        T0 + (4 + i * 9) * DAY_MS,
      );
    }
    const item = at(log, T0 + 60 * DAY_MS);
    expect(item.stability).toBeGreaterThan(KNOWN_MIN_STABILITY_DAYS);
    expect(item.credits).toBeGreaterThanOrEqual(KNOWN_MIN_CREDITS);
    expect(item.successes).toBe(6); // the unassisted recognitions
    expect(item.recalls).toBe(0);
    expect(item.stage).toBe('introduced');
  });

  it('for script units, recognising the symbol is the skill and counts', () => {
    const log = new Log();
    const unit = 'script:hi:ka';
    log.append([make.intro('hi', unit, 'script')], T0);
    log.append(
      [make.review('hi', unit, 3, { prompt: 'recognize', skill: 'reading' })],
      T0 + MINUTE_MS,
    );
    const item = engine.reduce('hi', log.events, [], T0 + HOUR_MS).items.get(unit)!;
    expect(item.recalls).toBe(1);
    expect(item.stage).toBe('learning');
  });

  it('known → lapsed on a failed review → learning on the next recall → known again when stable', () => {
    const log = new Log();
    let t = untilStable(log);
    for (let i = 0; i < 5; i++) {
      t += DAY_MS;
      log.append([make.encounter('es', ITEM)], t);
    }
    expect(at(log, t + 1).stage).toBe('known');

    t += 40 * DAY_MS;
    log.append([make.review('es', ITEM, 1)], t);
    let item = at(log, t + 1);
    expect(item.stage).toBe('lapsed');
    expect(item.lapses).toBe(1);
    expect(engine.reduce('es', log.events, [], t + 1).fluency.wordsKnown).toBe(0);

    t += 15 * MINUTE_MS;
    log.append([make.review('es', ITEM, 3)], t);
    item = at(log, t + 1);
    expect(item.stage).toBe('learning'); // recalled again, but the memory is not yet stable
    expect(item.stability).toBeLessThan(KNOWN_MIN_STABILITY_DAYS);

    for (let i = 0; i < 6 && item.stage !== 'known'; i++) {
      t = item.dueAt;
      log.append([make.review('es', ITEM, 3)], t);
      item = at(log, t + 1);
    }
    expect(item.stage).toBe('known');
  });

  it('a lookup of a known word casts doubt without demoting it', () => {
    const log = new Log();
    let t = untilStable(log);
    for (let i = 0; i < 5; i++) {
      t += DAY_MS;
      log.append([make.encounter('es', ITEM)], t);
    }
    t += DAY_MS;
    log.append([make.encounter('es', ITEM, true)], t);
    const state = engine.reduce('es', log.events, [], t + 1);
    expect(state.items.get(ITEM)!.stage).toBe('known');
    expect(engine.isKnown(state, ITEM, 1, t + 1)).toBe(false); // …but coverage no longer counts on it
    expect(state.items.get(ITEM)!.dueAt).toBe(t);
  });
});
