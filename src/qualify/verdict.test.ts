import { describe, expect, it } from 'vitest';
import type { SectionId, SectionSummary } from './types';
import { THRESHOLDS, judge, overallScore, speedScore, toFitness } from './verdict';
import { EXAM_VERSION } from './version';

type Sections = Partial<Record<SectionId, SectionSummary>>;

function sections(scores: Partial<Record<SectionId, number>>, metrics: Partial<Record<SectionId, Record<string, number>>> = {}): Sections {
  const out: Sections = {};
  for (const [id, score] of Object.entries(scores) as Array<[SectionId, number]>) out[id] = { score, n: 4, metrics: metrics[id] ?? {} };
  return out;
}

const ALL_GOOD = { structure: 1, grammar: 0.9, correction: 0.9, vocabulary: 0.95, script: 1, constraint: 0.9, conduct: 0.9, debrief: 0.8 } as const;

describe('verdict', () => {
  it('weights sum to one over the quality sections, and speed and vision carry none', () => {
    const total = Object.values(THRESHOLDS.weights).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 9);
    expect(THRESHOLDS.weights.speed).toBe(0);
    expect(THRESHOLDS.weights.vision).toBe(0);
  });

  it('good: high overall and every gate passed', () => {
    const result = judge('hi', sections(ALL_GOOD));
    expect(result.verdict).toBe('good');
    expect(result.failedGates).toEqual([]);
    expect(result.notes).toEqual([]);
  });

  it('a failed hard gate caps a high-scoring model at marginal', () => {
    const result = judge('hi', sections({ ...ALL_GOOD, structure: 0.8 }));
    expect(result.score).toBeGreaterThanOrEqual(THRESHOLDS.good.overall);
    expect(result.verdict).toBe('marginal');
    expect(result.failedGates.join(' ')).toMatch(/structure 0\.80 < 0\.90/);
    expect(result.notes.join(' ')).toMatch(/cannot read/);
  });

  it('script purity is a hard gate too: the share of generated texts written in the right script', () => {
    expect(judge('bn', sections({ ...ALL_GOOD, script: 0.9 }, { script: { purity: 1, skill: 0.8 } })).verdict).toBe('good');
    const mixed = judge('bn', sections({ ...ALL_GOOD, script: 0.85 }, { script: { purity: 0.75, skill: 0.95 } }));
    expect(mixed.verdict).toBe('marginal');
    expect(mixed.failedGates.join(' ')).toMatch(/script purity 0\.75 < 0\.85/);
    expect(mixed.notes.join(' ')).toMatch(/Sometimes writes Bengali in the wrong script/);
    const broken = judge('bn', sections({ ...ALL_GOOD, script: 0.6 }, { script: { purity: 0.4, skill: 0.8 } }));
    expect(broken.verdict).toBe('poor');
    expect(broken.notes.join(' ')).toMatch(/Often writes Bengali in the wrong script/);
    // Weak script skills alone (transcription, pinyin) lower the score but are not a gate.
    const clumsy = judge('zh', sections({ ...ALL_GOOD, script: 0.6 }, { script: { purity: 1, skill: 0.2 } }));
    expect(clumsy.verdict).toBe('good');
    expect(clumsy.notes.join(' ')).toMatch(/Pinyin is unreliable/);
  });

  it('poor: below the marginal bar, or a marginal gate failed', () => {
    expect(judge('es', sections({ structure: 1, grammar: 0.3, correction: 0.4, vocabulary: 0.6, constraint: 0.3, conduct: 0.5, debrief: 0.2 })).verdict).toBe('poor');
    const gated = judge('es', sections({ ...ALL_GOOD, grammar: 0.4 }));
    expect(gated.verdict).toBe('poor');
    expect(gated.failedGates.join(' ')).toMatch(/grammar/);
  });

  it('renormalises over the sections that ran (no script section for Latin-script languages)', () => {
    const withScript = overallScore(sections({ grammar: 0.8, script: 0.8 }));
    const without = overallScore(sections({ grammar: 0.8 }));
    expect(withScript).toBeCloseTo(0.8, 9);
    expect(without).toBeCloseTo(0.8, 9);
    const { script: _script, ...latin } = ALL_GOOD;
    void _script;
    expect(judge('es', sections(latin)).verdict).toBe('good');
  });

  it('speed and vision never change the verdict, only the notes', () => {
    const slow = judge('es', sections(ALL_GOOD), { ttftMs: 20000, wordsPerSec: 1.2, chunksPerSec: 2 });
    expect(slow.verdict).toBe('good');
    expect(slow.notes.join(' ')).toMatch(/Slow: about 1\.2 words per second/);
    expect(slow.notes.join(' ')).toMatch(/Long wait/);
    expect(judge('es', sections({ ...ALL_GOOD, vision: 0 })).verdict).toBe('good');
  });

  it('notes name what the learner will notice', () => {
    const result = judge('es', sections({ ...ALL_GOOD, correction: 0.7, constraint: 0.4, conduct: 0.5, debrief: 0.3 }, { correction: { kept: 0.5 } }));
    const notes = result.notes.join(' | ');
    expect(notes).toMatch(/already right/);
    expect(notes).toMatch(/words you know/);
    expect(notes).toMatch(/conversation rules/);
    expect(notes).toMatch(/Feedback after conversations/);
  });

  it('speed score: full marks when fast, falling with slow flow or a long wait', () => {
    expect(speedScore({ ttftMs: 500, wordsPerSec: 20, chunksPerSec: 30 })).toBe(1);
    expect(speedScore({ ttftMs: 500, wordsPerSec: 2, chunksPerSec: 3 })).toBe(0.25);
    expect(speedScore({ ttftMs: 16500, wordsPerSec: 20, chunksPerSec: 30 })).toBe(0.5);
  });

  it('toFitness carries the exam version and flat section scores', () => {
    const fitness = toFitness('es', sections(ALL_GOOD), null, 123);
    expect(fitness).toMatchObject({ verdict: 'good', examVersion: EXAM_VERSION, checkedAt: 123 });
    expect(fitness.sections.grammar).toBe(0.9);
  });
});
