import { describe, expect, it } from 'vitest';
import { SKILLS, type AbilityEvidenceEvent, type LearnEvent } from '@/contracts/learner';
import { createEngine } from './engine';
import { PLACEMENT_ANCHOR_EVENTS, PLACEMENT_LEVEL, PLACEMENT_PROBE_ITEMS } from './params';
import { nextProbeRank, placementTargets, type ProbeAnswer } from './placement';
import { Log, T0, mulberry32, shuffled } from './testkit';
import { lexicalLevel, vocabularyAt } from './vocabulary';

const engine = createEngine({ timeZone: 'UTC' });

function place(selfReport: string, probe?: ProbeAnswer[]) {
  const log = new Log();
  log.append(engine.placementEvents({ lang: 'fr', selfReport, probe }), T0);
  return { log, state: engine.reduce('fr', log.events, [], T0 + 1000) };
}

/** The probe as a learner who knows exactly the `size` most frequent words would answer it. */
function probeOf(selfReport: string, size: number): ProbeAnswer[] {
  const answers: ProbeAnswer[] = [];
  for (;;) {
    const rank = nextProbeRank(selfReport, answers);
    if (rank === null) return answers;
    answers.push({ rank, known: rank <= size });
  }
}

describe('placementEvents', () => {
  it('records the self-report and ability evidence with origin "placement" for each skill', () => {
    const events = engine.placementEvents({ lang: 'fr', selfReport: 'B1' });
    expect(events[0]).toEqual({
      type: 'profile.set',
      lang: 'fr',
      key: 'startedLevel',
      value: 'B1',
    });
    const evidence = events.slice(1) as Array<AbilityEvidenceEvent>;
    expect(evidence).toHaveLength(4 * PLACEMENT_ANCHOR_EVENTS);
    expect(
      evidence.every(
        (e) => e.type === 'ability.evidence' && e.origin === 'placement' && e.lang === 'fr',
      ),
    ).toBe(true);
    for (const skill of SKILLS)
      expect(evidence.filter((e) => e.skill === skill)).toHaveLength(PLACEMENT_ANCHOR_EVENTS);
    expect(engine.profile(new Log().append(events, T0)).startedLevel).toEqual({ fr: 'B1' });
  });

  it('a new learner starts at zero, with the uncertainty narrowed (we know they are a beginner)', () => {
    const { state } = place('new');
    for (const skill of SKILLS) {
      expect(state.abilities[skill].theta).toBe(0);
      expect(state.abilities[skill].sigma).toBeCloseTo(0.5, 6);
    }
    expect(state.fluency.score).toBe(0);
    expect(state.fluency.cefr).toBe('pre-A1');
    expect(state.engine.startedLevel).toBe('new');
    // A self-report is a prior, not an observation.
    for (const skill of SKILLS) expect(state.abilities[skill].n).toBe(0);
    expect(state.fluency.vocabEstimate).toBeNull();
    expect(state.engine.vocabulary.theta).toBe(0);
  });

  it.each(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const)(
    'a self-reported %s means that level achieved, lands a little below it, and stays uncertain',
    (level) => {
      const { state } = place(level);
      // "I am A2" = A2 achieved = 2.0 on the ability scale.
      const claimed = PLACEMENT_LEVEL[level]!;
      expect(claimed).toBe(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].indexOf(level) + 1);
      for (const skill of ['reading', 'listening'] as const) {
        expect(state.abilities[skill].theta).toBeLessThan(claimed);
        expect(state.abilities[skill].theta).toBeGreaterThan(claimed * 0.88);
        expect(state.abilities[skill].sigma).toBeGreaterThanOrEqual(0.5);
      }
      // Productive skills are assumed to trail receptive ones.
      expect(state.abilities.speaking.theta).toBeLessThan(state.abilities.listening.theta);
      expect(state.abilities.writing.theta).toBeLessThan(state.abilities.reading.theta);
      expect(state.fluency.score).toBeLessThan(claimed * 100);
      expect(state.fluency.hi - state.fluency.lo).toBeGreaterThan(50);
      // The reading placement is also the vocabulary credited to the learner outside our records.
      expect(state.engine.vocabulary.theta).toBeCloseTo(state.abilities.reading.theta, 6);
      expect(state.engine.vocabulary.sigma).toBeGreaterThanOrEqual(0.5);
    },
  );

  it('levels are ordered, and an unknown self-report is treated as new', () => {
    const scores = ['new', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map(
      (level) => place(level).state.fluency.score,
    );
    for (let i = 1; i < scores.length; i++) expect(scores[i]!).toBeGreaterThan(scores[i - 1]!);
    const odd = engine.placementEvents({ lang: 'fr', selfReport: 'pretty good' });
    expect(odd[0]).toMatchObject({ key: 'startedLevel', value: 'new' });
    expect(place('pretty good').state.fluency.score).toBe(0);
  });

  it('does not depend on the order in which its events are replayed', () => {
    const events = new Log().append(
      engine.placementEvents({
        lang: 'fr',
        selfReport: 'B2',
        probe: [
          { rank: 2000, known: true },
          { rank: 6000, known: false },
        ],
      }),
      T0,
    );
    const snapshot = (list: LearnEvent[]): string => {
      const state = engine.reduce('fr', list, [], T0 + 1);
      return JSON.stringify([state.abilities, state.engine.vocabulary]);
    };
    const reference = snapshot(events);
    const rng = mulberry32(8);
    for (let i = 0; i < 5; i++) {
      // Same timestamp, ids reassigned at random: replay order among them changes.
      const relabelled = shuffled(events, rng).map(
        (e, j) => ({ ...e, id: `id-${String(j).padStart(3, '0')}` }) as LearnEvent,
      );
      expect(snapshot(relabelled)).toBe(reference);
    }
  });

  it('later evidence corrects a wrong placement quickly', () => {
    const { log, state } = place('C1');
    expect(state.abilities.reading.theta).toBeGreaterThan(4);
    // A checkpoint shows the learner does not know words well below C1.
    for (let i = 0; i < 20; i++) {
      log.append(
        [
          {
            type: 'ability.evidence',
            lang: 'fr',
            skill: 'reading',
            b: 2 + i * 0.1,
            score: 0,
            weight: 0.5,
            origin: 'checkpoint',
          },
        ],
        T0 + 5000 + i,
      );
    }
    const after = engine.reduce('fr', log.events, [], T0 + 10_000);
    expect(after.abilities.reading.theta).toBeLessThan(2.6);
  });
});

describe('the vocabulary probe', () => {
  it('refines the self-report: knowing more words than claimed raises the placement, knowing fewer lowers it', () => {
    const base = placementTargets('A2');
    expect(base).toEqual({ listening: 2, reading: 2, speaking: 1.7, writing: 1.7 });
    const strong = placementTargets(
      'A2',
      [2000, 2500, 3000, 3500, 4000].map((rank) => ({ rank, known: true })),
    );
    const weak = placementTargets(
      'A2',
      [100, 200, 300, 400, 500].map((rank) => ({ rank, known: false })),
    );
    expect(strong.reading).toBeGreaterThan(base.reading + 0.5);
    expect(weak.reading).toBeLessThan(base.reading - 0.5);
    // It is a written test: reading moves most, speaking and writing least.
    const shift = (skill: (typeof SKILLS)[number]) => strong[skill] - base[skill];
    expect(shift('reading')).toBeGreaterThan(shift('listening'));
    expect(shift('listening')).toBeGreaterThan(shift('speaking'));
    expect(shift('speaking')).toBeGreaterThan(0);
  });

  it('a probe that agrees with the self-report leaves it where it was', () => {
    for (const [level, size] of [
      ['A1', 500],
      ['A2', 1250],
      ['B1', 2500],
    ] as const) {
      const targets = placementTargets(level, probeOf(level, size));
      expect(Math.abs(targets.reading - PLACEMENT_LEVEL[level]!)).toBeLessThan(0.25);
    }
  });

  it('lets a "new" learner who in fact knows some words start above zero', () => {
    const { state } = place('new', probeOf('new', 600));
    expect(state.abilities.reading.theta).toBeGreaterThan(0.7);
    expect(state.abilities.reading.theta).toBeLessThan(lexicalLevel(600) + 0.3);
    expect(state.fluency.score).toBeGreaterThan(40);
    expect(state.engine.vocabulary.theta).toBeGreaterThan(0.7);
  });

  it('brings an over-claimer down', () => {
    const honest = place('B1').state.abilities.reading.theta;
    const checked = place('B1', probeOf('B1', 400)).state.abilities.reading.theta;
    expect(checked).toBeLessThan(honest - 1);
    expect(checked).toBeLessThan(1.5);
  });

  it('ignores malformed probe answers', () => {
    const clean = placementTargets('B1');
    expect(
      placementTargets('B1', [
        { rank: Number.NaN, known: true },
        { rank: -5, known: true },
      ]),
    ).toEqual(clean);
  });

  it('nextProbeRank runs a staircase: harder after "yes", easier after "no", then stops', () => {
    const first = nextProbeRank('A2', [])!;
    expect(first).toBe(vocabularyAt(2)); // starts at the vocabulary the self-report stands for (1,250)
    const afterYes = nextProbeRank('A2', [{ rank: first, known: true }])!;
    const afterNo = nextProbeRank('A2', [{ rank: first, known: false }])!;
    expect(afterYes).toBeGreaterThan(first * 2);
    expect(afterNo).toBeLessThan(first / 2);
    // After a reversal the steps get finer.
    const reversed = nextProbeRank('A2', [
      { rank: first, known: true },
      { rank: afterYes, known: false },
    ])!;
    expect(reversed).toBeGreaterThan(first);
    expect(reversed).toBeLessThan(afterYes);
    expect(nextProbeRank('new', [])).toBe(200); // a "new" learner is probed from common words
    const full = Array.from({ length: PLACEMENT_PROBE_ITEMS }, (_, i) => ({
      rank: 100 + i,
      known: true,
    }));
    expect(nextProbeRank('A2', full)).toBeNull();
  });

  it("the staircase homes in on a simulated learner's vocabulary size and never repeats a rank", () => {
    for (const size of [150, 600, 1200, 4000]) {
      for (const selfReport of ['new', 'A2', 'B2']) {
        const answers: ProbeAnswer[] = [];
        for (;;) {
          const rank = nextProbeRank(selfReport, answers);
          if (rank === null) break;
          expect(answers.map((a) => a.rank)).not.toContain(rank);
          answers.push({ rank, known: rank <= size });
        }
        expect(answers).toHaveLength(PLACEMENT_PROBE_ITEMS);
        const last = answers[answers.length - 1]!.rank;
        expect(last).toBeGreaterThan(size / 2.5);
        expect(last).toBeLessThan(size * 2.5);
        // The placement that results is near the level that vocabulary stands for, whatever the
        // learner said about themselves.
        const { state } = place(selfReport, answers);
        const level = lexicalLevel(size);
        // Never much over it; under it by at most a level when the self-report was far too modest.
        expect(state.abilities.reading.theta).toBeLessThan(level + 0.3);
        expect(state.abilities.reading.theta).toBeGreaterThan(level - 1);
        if (selfReport !== 'new')
          expect(Math.abs(state.abilities.reading.theta - level)).toBeLessThan(0.6);
      }
    }
  });
});
