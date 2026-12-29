import { describe, expect, it, vi } from 'vitest';
import type { Tutor, TutorDeps } from '@/contracts';
import { createLazyTutor } from './lazy-tutor';

const deps = { model: null } as unknown as TutorDeps;

function fakeTutor(): Tutor {
  return {
    realise: vi.fn(async () => ({ kind: 'review', prompts: [] }) as never),
    taskTurn: vi.fn(async () => ({ reply: { text: 'Hola', en: '', tokens: [] }, goalMet: false, criteriaMet: [] }) as never),
    debrief: vi.fn(async () => ({ goalMet: true }) as never),
    lens: vi.fn(async () => ({ mode: 'text', candidates: [] }) as never),
    gradeProduction: vi.fn(async () => ({ level: 1, confidence: 0, measures: {} }) as never),
    annotate: vi.fn(async () => ({ text: 'x', en: '', tokens: [] }) as never),
    explain: vi.fn(async () => ({ answer: 'because', grammarIds: [], grounded: true })),
  };
}

describe('the tutor is loaded on demand', () => {
  it('loads nothing until it is asked for something, then builds the tutor once with the same deps', async () => {
    const real = fakeTutor();
    const create = vi.fn(() => real);
    const load = vi.fn(async () => create);
    const tutor = createLazyTutor(deps, load);
    expect(load).not.toHaveBeenCalled();

    const plan = { id: 'p' } as never;
    await tutor.realise(plan, {} as never, {} as never);
    await tutor.explain({ lang: 'fr', sentence: 'x', context: {} as never });
    await tutor.annotate('fr', 'x', {} as never, 'en');
    expect(load).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(deps);
    expect(real.realise).toHaveBeenCalledWith(plan, {}, {});
    expect(real.annotate).toHaveBeenCalledWith('fr', 'x', {}, 'en');
  });

  it('passes every call of the contract through, arguments and results untouched', async () => {
    const real = fakeTutor();
    const tutor = createLazyTutor(deps, async () => () => real);
    const onDelta = vi.fn();
    const turn = { task: {} as never, history: [], learnerSaid: 'Hola', state: {} as never, context: {} as never, onDelta };
    expect(await tutor.taskTurn(turn)).toMatchObject({ reply: { text: 'Hola' } });
    expect(real.taskTurn).toHaveBeenCalledWith(turn);
    expect(await tutor.debrief({} as never)).toEqual({ goalMet: true });
    expect(await tutor.lens({} as never)).toMatchObject({ mode: 'text' });
    expect(await tutor.gradeProduction({} as never)).toMatchObject({ level: 1 });
    expect(await tutor.explain({} as never)).toMatchObject({ answer: 'because' });
  });

  it('warm() starts the download early and never rejects; calls made meanwhile share it', async () => {
    const real = fakeTutor();
    let release: (create: (d: TutorDeps) => Tutor) => void = () => undefined;
    const load = vi.fn(() => new Promise<(d: TutorDeps) => Tutor>((resolve) => (release = resolve)));
    const tutor = createLazyTutor(deps, load);
    const warmed = tutor.warm();
    const asked = tutor.explain({} as never);
    expect(load).toHaveBeenCalledTimes(1);
    release(() => real);
    await warmed;
    expect(await asked).toMatchObject({ answer: 'because' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a download that failed (offline) is tried again on the next call, and the error reaches the caller', async () => {
    const real = fakeTutor();
    const load = vi
      .fn<() => Promise<(d: TutorDeps) => Tutor>>()
      .mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'))
      .mockResolvedValue(() => real);
    const tutor = createLazyTutor(deps, load);
    await expect(tutor.warm()).resolves.toBeUndefined();
    await expect(tutor.explain({} as never)).resolves.toMatchObject({ answer: 'because' });
    expect(load).toHaveBeenCalledTimes(2);

    const down = createLazyTutor(deps, async () => {
      throw new Error('offline');
    });
    await expect(down.realise({} as never, {} as never, {} as never)).rejects.toThrow('offline');
  });
});
