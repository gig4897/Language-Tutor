import { describe, expect, it } from 'vitest';
import { DEFAULT_A11Y, type LearnEvent, type NewEvent } from '@/contracts/learner';
import { createEngine } from './engine';
import * as record from './record';
import { Log, T0, make, mulberry32, shuffled } from './testkit';

const engine = createEngine({ timeZone: 'UTC' });
const set = (key: string, value: unknown, lang: 'es' | 'zh' | null = null): NewEvent =>
  ({ type: 'profile.set', lang, key, value }) as NewEvent;

describe('profile', () => {
  it('has sensible defaults', () => {
    expect(engine.profile([])).toEqual({
      activeLang: null,
      reason: '',
      interests: [],
      // The same five days onboarding writes, so the goal reads the same before and after it is set.
      weeklyGoalDays: 5,
      startedLevel: {},
      a11y: DEFAULT_A11Y,
    });
  });

  it("folds the record helpers' events", () => {
    const log = new Log();
    log.append(
      [
        ...record.setActiveLang('zh'),
        ...record.setReason("My partner's family speaks Mandarin"),
        ...record.setInterests(['food', 'film']),
        ...record.setWeeklyGoalDays(5),
        ...record.setStartedLevel('zh', 'A2'),
        ...record.setStartedLevel('es', 'new'),
        ...record.setA11y(DEFAULT_A11Y, { noMic: true, theme: 'dark' }),
        make.intro('zh', 'lex:zh:你好|intj'), // not a profile event: ignored
      ],
      T0,
    );
    expect(engine.profile(log.events)).toEqual({
      activeLang: 'zh',
      reason: "My partner's family speaks Mandarin",
      interests: ['food', 'film'],
      weeklyGoalDays: 5,
      startedLevel: { zh: 'A2', es: 'new' },
      a11y: { ...DEFAULT_A11Y, noMic: true, theme: 'dark' },
    });
  });

  it('last write wins per key, whatever order the events arrive in, and duplicates are harmless', () => {
    const log = new Log();
    log.append([set('activeLang', 'es')], T0);
    log.append([set('weeklyGoalDays', 3)], T0 + 1);
    log.append([set('activeLang', 'zh')], T0 + 2);
    log.append([set('weeklyGoalDays', 6)], T0 + 3);
    log.append([set('reason', 'first')], T0 + 4);
    log.append([set('reason', 'second')], T0 + 5);
    const expected = engine.profile(log.events);
    expect(expected).toMatchObject({ activeLang: 'zh', weeklyGoalDays: 6, reason: 'second' });
    const rng = mulberry32(3);
    for (let i = 0; i < 5; i++)
      expect(engine.profile(shuffled([...log.events, ...log.events], rng))).toEqual(expected);
  });

  it('ignores invalid values instead of storing them', () => {
    const log = new Log();
    log.append(
      [
        set('activeLang', 'tlh'),
        set('reason', 42),
        set('interests', 'food'),
        set('interests', ['ok', 7, '  ', 'ok']),
        set('weeklyGoalDays', 99),
        set('startedLevel', 'B1', null), // no language: cannot be applied
        set('startedLevel', 'Z9', 'es'),
        set('a11y', { textScale: 3, motion: 'reduced', speechRate: 0.75, bogus: true }),
        set('mystery', 1),
      ],
      T0,
    );
    expect(engine.profile(log.events)).toEqual({
      activeLang: null,
      reason: '',
      interests: ['ok'],
      weeklyGoalDays: 7,
      startedLevel: {},
      a11y: { ...DEFAULT_A11Y, motion: 'reduced', speechRate: 0.75 },
    });
  });

  it('accessibility preferences are kept across partial writes', () => {
    const log = new Log();
    log.append([set('a11y', { ...DEFAULT_A11Y, alwaysRomanize: true })], T0);
    log.append([set('a11y', { contrast: 'high' })], T0 + 1);
    expect(engine.profile(log.events).a11y).toEqual({
      ...DEFAULT_A11Y,
      alwaysRomanize: true,
      contrast: 'high',
    });
  });

  it('skips events of an unknown schema version', () => {
    const log = new Log();
    log.append([set('reason', 'kept')], T0);
    const future = {
      ...log.events[0]!,
      id: 'future',
      ts: T0 + 10,
      v: 2,
      value: 'from the future',
    } as unknown as LearnEvent;
    expect(engine.profile([...log.events, future]).reason).toBe('kept');
  });
});
