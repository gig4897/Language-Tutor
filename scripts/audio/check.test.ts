import { describe, expect, it } from 'vitest';
import { heardInOrder, judgeMechanics, matchHeard, passes, settlePairs, speechBounds, zhSound } from './lib/check';
import { join, measure, wav } from './lib/media';
import type { PlannedPair } from './lib/plan';

const RATE = 16_000;
/** `ms` of a 220 Hz tone at the given amplitude (0 = silence). */
function tone(ms: number, amplitude = 0.5): Int16Array {
  const samples = new Int16Array(Math.round((RATE * ms) / 1000));
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * amplitude * 32767);
  return samples;
}
const concat = (...parts: Int16Array[]): Int16Array => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

describe('measure', () => {
  it('finds the speech and the silence around it', () => {
    const m = measure(concat(tone(200, 0), tone(500), tone(300, 0)));
    expect(m.durationMs).toBe(1000);
    expect(m.leadMs).toBeGreaterThanOrEqual(190);
    expect(m.leadMs).toBeLessThanOrEqual(210);
    expect(m.speechMs).toBeGreaterThanOrEqual(490);
    expect(m.speechMs).toBeLessThanOrEqual(510);
    expect(m.trailMs).toBeGreaterThanOrEqual(290);
    expect(m.peak).toBeCloseTo(0.5, 1);
  });

  it('reports the longest pause inside the speech', () => {
    const m = measure(concat(tone(300), tone(800, 0), tone(300), tone(100, 0), tone(200)));
    expect(m.longestGapMs).toBeGreaterThanOrEqual(780);
    expect(m.longestGapMs).toBeLessThanOrEqual(820);
  });

  it('calls a silent clip silent', () => {
    expect(measure(tone(500, 0))).toMatchObject({ speechMs: 0, leadMs: 500 });
  });
});

describe('join', () => {
  it('lays clips end to end with a gap and says where each one sits', () => {
    const joined = join([tone(400), tone(600)], 500);
    expect(joined.spans).toEqual([
      { start: 0, end: 0.4 },
      { start: 0.9, end: 1.5 },
    ]);
    expect(joined.seconds).toBeCloseTo(1.5);
    expect(joined.audio.subarray(0, 4).toString()).toBe('RIFF');
    expect(joined.audio.length).toBe(44 + 2 * RATE * 1.5);
    expect(wav(tone(10)).readUInt32LE(24)).toBe(RATE);
  });
});

describe('judgeMechanics', () => {
  const clip = (over: Partial<ReturnType<typeof measure>> = {}) => ({ durationMs: 800, leadMs: 40, trailMs: 200, speechMs: 560, longestGapMs: 0, peak: 0.6, ...over });

  it('passes an ordinary clip untouched', () => {
    expect(judgeMechanics('es', 'perro', clip())).toEqual({ ok: true, problems: [], trim: null });
  });

  it('rejects silence, truncation and runaway audio', () => {
    expect(judgeMechanics('es', 'perro', clip({ speechMs: 0 })).problems).toEqual(['silent']);
    expect(judgeMechanics('es', 'perro', clip({ peak: 0.001 })).ok).toBe(false);
    expect(judgeMechanics('es', 'No habríamos reservado ese hotel.', clip({ speechMs: 300 })).problems[0]).toMatch(/too short/);
    expect(judgeMechanics('es', 'no', clip({ speechMs: 4000 })).problems[0]).toMatch(/too long/);
    expect(judgeMechanics('zh', '麻', clip({ speechMs: 2200 })).problems[0]).toMatch(/too long/);
  });

  it('rejects a long hole in a single word but allows a pause where the text has one', () => {
    expect(judgeMechanics('es', 'perro', clip({ speechMs: 1900, longestGapMs: 1600 })).ok).toBe(false);
    expect(judgeMechanics('zh', '去…怎么走？', clip({ speechMs: 2600, longestGapMs: 1600 })).ok).toBe(true);
  });

  it('asks for silence to be trimmed, keeping a little of it', () => {
    expect(judgeMechanics('es', 'perro', clip({ leadMs: 400 })).trim).toEqual({ startMs: 350 });
    expect(judgeMechanics('es', 'perro', clip({ durationMs: 2000, trailMs: 1000, speechMs: 960 })).trim).toEqual({ startMs: 0, endMs: 1250 });
    expect(judgeMechanics('es', 'perro', clip({ speechMs: 0, leadMs: 800 })).trim).toBeNull();
  });

  it('scales its bounds with the text and the script', () => {
    expect(speechBounds('zh', 1).maxMs).toBeGreaterThan(speechBounds('es', 1).maxMs);
    expect(speechBounds('es', 50).minMs).toBeGreaterThan(speechBounds('es', 5).minMs);
  });
});

describe('matchHeard', () => {
  it('ignores case, punctuation and (for Arabic) vowel marks', () => {
    expect(matchHeard('es', ['¿Cómo estás?'], 'Cómo estás')).toBe('exact');
    expect(matchHeard('ar', ['أَيْنَ المَحَطَّةُ؟'], 'أين المحطة؟')).toBe('exact');
    expect(matchHeard('hi', ['आप कैसे हैं?'], 'आप कैसे हैं')).toBe('exact');
  });

  it('counts an accent slip as a spelling variant, and a different word as wrong', () => {
    expect(matchHeard('es', ['¿Cómo estás?'], 'como estas')).toBe('variant');
    // One letter off is 'close' — which a single word is never allowed to pass with.
    expect(passes(matchHeard('es', ['perro'], 'pero'), false)).toBe(false);
    expect(matchHeard('fr', ['vent'], 'vin')).toBe('no');
    expect(matchHeard('es', ['perro'], '')).toBe('no');
  });

  it('accepts a Mandarin homophone but never a different tone or syllable', () => {
    expect(matchHeard('zh', ['四'], '四。')).toBe('exact');
    expect(matchHeard('zh', ['是'], '事')).toBe('homophone');
    expect(matchHeard('zh', ['四'], '是')).toBe('no');
    expect(matchHeard('zh', ['妈'], '骂')).toBe('no');
    expect(zhSound('谢谢你。')).toBe(zhSound('谢谢你'));
  });

  it('accepts the listed alternatives: a numeral as its word, a letter as its name', () => {
    expect(matchHeard('hi', ['१', 'एक'], 'एक')).toBe('exact');
    expect(matchHeard('ar', ['ب', 'باء'], 'باء.')).toBe('exact');
    expect(matchHeard('ar', ['ب', 'باء'], 'دا')).toBe('no');
  });

  it('lets a sentence — never a single word — pass on a near miss', () => {
    const near = matchHeard('es', ['No habríamos reservado ese hotel.'], 'No habríamos reservado este hotel');
    expect(near).toBe('close');
    expect(passes(near, true)).toBe(true);
    expect(passes(near, false)).toBe(false);
    expect(passes('exact', false) && passes('variant', false) && passes('homophone', false)).toBe(true);
    expect(passes('no', true)).toBe(false);
  });
});

describe('heardInOrder (the contrast test)', () => {
  it('passes only when both words come back, in the order played', () => {
    expect(heardInOrder('es', 'pero', 'perro', 'Pero, perro.')).toBe(true);
    expect(heardInOrder('es', 'perro', 'pero', 'Perro, pero.')).toBe(true);
    expect(heardInOrder('es', 'pero', 'perro', 'Perro, pero.')).toBe(false);
    expect(heardInOrder('es', 'pero', 'perro', 'pero, pero.')).toBe(false);
    expect(heardInOrder('es', 'pero', 'perro', 'perro, perro.')).toBe(false);
    expect(heardInOrder('es', 'pero', 'perro', 'pero')).toBe(false);
    expect(heardInOrder('es', 'pero', 'perro', '')).toBe(false);
  });

  it('does not forgive an accent when the accent is the contrast', () => {
    expect(heardInOrder('es', 'papa', 'papá', 'Papa, papá.')).toBe(true);
    expect(heardInOrder('es', 'papa', 'papá', 'papa, papa')).toBe(false);
    expect(heardInOrder('es', 'papa', 'papá', 'papá, papá')).toBe(false);
    expect(heardInOrder('pt', 'avó', 'avô', 'Avó, avô.')).toBe(true);
    expect(heardInOrder('pt', 'avó', 'avô', 'Avô, avô.')).toBe(false);
  });

  it('forgives a spelling slip that could not be the other word', () => {
    expect(heardInOrder('es', 'cana', 'caña', 'Cana, caña.')).toBe(true);
    expect(heardInOrder('fr', 'été', 'était', 'ete, était')).toBe(true);
  });

  it('handles pairs of more than one word', () => {
    expect(heardInOrder('fr', 'ils ont', 'ils sont', 'Ils ont. Ils sont.')).toBe(true);
    expect(heardInOrder('fr', 'ils ont', 'ils sont', 'Ils sont, ils sont.')).toBe(false);
  });

  it('compares Mandarin as sound: a homophone is fine, the other tone is not', () => {
    expect(heardInOrder('zh', '麻', '马', '麻。马。')).toBe(true);
    expect(heardInOrder('zh', '麻', '马', '马。马。')).toBe(false);
    expect(heardInOrder('zh', '四', '是', '四，事。')).toBe(true);
    expect(heardInOrder('zh', '睡觉', '水饺', '睡觉，水饺。')).toBe(true);
    expect(heardInOrder('zh', '睡觉', '水饺', '水饺，水饺。')).toBe(false);
  });

  it('compares as written when the answer checker cannot tell the two apart (Arabic doubling)', () => {
    expect(heardInOrder('ar', 'دَرَسَ', 'دَرَّسَ', 'دَرَسَ. دَرَّسَ.')).toBe(true);
    expect(heardInOrder('ar', 'دَرَسَ', 'دَرَّسَ', 'درس، درس')).toBe(false);
    expect(heardInOrder('ar', 'دَرَسَ', 'دَرَّسَ', 'دَرَّسَ. دَرَسَ.')).toBe(false);
    // Pairs that differ in their letters need no vowel marks from the recogniser.
    expect(heardInOrder('ar', 'كَلْب', 'قَلْب', 'كلب، قلب.')).toBe(true);
  });

  it('keeps Hindi and Bengali contrasts apart', () => {
    expect(heardInOrder('hi', 'दाल', 'डाल', 'दाल, डाल।')).toBe(true);
    expect(heardInOrder('hi', 'दाल', 'डाल', 'दाल, दाल।')).toBe(false);
    expect(heardInOrder('hi', 'है', 'हैं', 'है। हैं।')).toBe(true);
    expect(heardInOrder('hi', 'है', 'हैं', 'है। है।')).toBe(false);
    expect(heardInOrder('bn', 'দান', 'ডান', 'দান, ডান।')).toBe(true);
    expect(heardInOrder('bn', 'কাটা', 'কাঁটা', 'কাটা, কাটা')).toBe(false);
  });
});

describe('settlePairs', () => {
  const pair = (a: string, b: string, contrast = 'c'): PlannedPair => ({ contrast, a, b, aText: a, bText: b, voices: [0, 1, 2] });
  const all = () => true;

  it('keeps a pair that passed in two or more voices, in exactly those voices for both words', () => {
    const pairs = [pair('a', 'b')];
    const settled = settlePairs(pairs, [{ a: 'a', b: 'b', passed: [0, 2] }], all);
    expect(settled.kept).toEqual(pairs);
    expect(settled.voices.get('a')).toEqual([0, 2]);
    expect(settled.voices.get('b')).toEqual([0, 2]);
  });

  it('drops a pair that passed in fewer than two voices, and ships neither word', () => {
    const settled = settlePairs([pair('a', 'b')], [{ a: 'a', b: 'b', passed: [1] }], all);
    expect(settled.kept).toEqual([]);
    expect(settled.dropped).toHaveLength(1);
    expect(settled.voices.get('a')).toEqual([]);
    expect(settled.voices.get('b')).toEqual([]);
  });

  it('counts only voices whose clips are mechanically sound', () => {
    const usable = (key: string, voice: number) => !(key === 'b' && voice === 2);
    const settled = settlePairs([pair('a', 'b')], [{ a: 'a', b: 'b', passed: [0, 1, 2] }], usable);
    expect(settled.voices.get('a')).toEqual([0, 1]);
    expect(settled.voices.get('b')).toEqual([0, 1]);
  });

  it('gives a word shared by two pairs the voices that suit both', () => {
    const pairs = [pair('a', 'b'), pair('b', 'c')];
    const settled = settlePairs(
      pairs,
      [
        { a: 'a', b: 'b', passed: [0, 1, 2] },
        { a: 'b', b: 'c', passed: [1, 2] },
      ],
      all,
    );
    expect(settled.kept).toHaveLength(2);
    for (const key of ['a', 'b', 'c']) expect(settled.voices.get(key)).toEqual([1, 2]);
  });

  it('drops every pair that shares a word with a dropped pair, so no drill mixes recorded and device voices', () => {
    const pairs = [pair('a', 'b'), pair('b', 'c'), pair('c', 'd'), pair('x', 'y')];
    const settled = settlePairs(
      pairs,
      [
        { a: 'a', b: 'b', passed: [0] }, // fails
        { a: 'b', b: 'c', passed: [0, 1, 2] },
        { a: 'c', b: 'd', passed: [0, 1, 2] },
        { a: 'x', b: 'y', passed: [0, 1, 2] },
      ],
      all,
    );
    expect(settled.kept.map((p) => `${p.a}${p.b}`)).toEqual(['xy']);
    for (const key of ['a', 'b', 'c', 'd']) expect(settled.voices.get(key)).toEqual([]);
    expect(settled.voices.get('x')).toEqual([0, 1, 2]);
  });

  it('drops a pair whose voices shrink below two once a neighbour is taken into account', () => {
    const settled = settlePairs(
      [pair('a', 'b'), pair('b', 'c')],
      [
        { a: 'a', b: 'b', passed: [0, 1] },
        { a: 'b', b: 'c', passed: [1, 2] },
      ],
      all,
    );
    expect(settled.kept).toEqual([]);
  });

  it('without the cascade, a dropped pair leaves its neighbours alone (for a drill that checks both words itself)', () => {
    const pairs = [pair('a', 'b'), pair('b', 'c'), pair('x', 'y')];
    const settled = settlePairs(
      pairs,
      [
        { a: 'a', b: 'b', passed: [0] },
        { a: 'b', b: 'c', passed: [0, 1, 2] },
        { a: 'x', b: 'y', passed: [1] },
      ],
      all,
      2,
      false,
    );
    expect(settled.kept.map((p) => `${p.a}${p.b}`)).toEqual(['bc']);
    expect(settled.voices.get('a')).toEqual([]);
    expect(settled.voices.get('b')).toEqual([0, 1, 2]);
    expect(settled.voices.get('c')).toEqual([0, 1, 2]);
    expect(settled.voices.get('x')).toEqual([]);
  });

  it('treats a pair with no evidence as failed', () => {
    expect(settlePairs([pair('a', 'b')], [], all).kept).toEqual([]);
  });
});
