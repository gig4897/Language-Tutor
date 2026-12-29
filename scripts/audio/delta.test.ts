import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audioKey } from '../../src/contracts/dict-key';
import { keptFromManifest } from './build';
import type { VoiceConfig } from './lib/config';
import { CONTENT_COMMIT, RECORDED_COMMIT } from './lib/content';
import { recordedVoices } from './lib/current';
import { inRecordingOrder, planDelta, recordingOrder } from './lib/delta';
import { clipFile, planLanguage, type AuthoredAudioInput, type Category, type PlanOptions } from './lib/plan';

const VOICES: VoiceConfig[] = [
  { id: 'a', name: 'Ana', gender: 'female', accent: 'x' },
  { id: 'b', name: 'Beto', gender: 'male', accent: 'x' },
  { id: 'c', name: 'Caro', gender: 'female', accent: 'x' },
];
const t = (text: string) => ({ text, en: 'x' });
const chunk = (id: string, text: string) => ({ id: `chunk:es:${id}`, text, en: 'x', cefr: 'A1', register: 'neutral', function: 'f' }) as never;
const unit = (order: number, symbol: string, examples: string[]) =>
  ({ id: `script:es:${order}`, symbol, kind: 'letter', rom: 'r', order, group: 'g', examples: examples.map(t), confusables: [] }) as never;
const contrast = (id: string, pairs: Array<[string, string]>) => ({ id, title: 't', tip: 'tip', order: 1, pairs: pairs.map(([a, b]) => ({ a: t(a), b: t(b) })) }) as never;
const sentence = (text: string) => ({ text, en: 'x', cefr: 'A1' as const });
function input(partial: Partial<AuthoredAudioInput> = {}): AuthoredAudioInput {
  return { sounds: [], script: [], chunks: [], checkpoint: { imitation: [] }, ...partial };
}

/** A first round planned plainly; a second round planned knowing what the first recorded. */
function rounds(first: AuthoredAudioInput, second: AuthoredAudioInput, closed: Category[] = ['imitation'], lang: 'es' | 'fr' = 'es') {
  const before = { input: first, plan: planLanguage(lang, first, VOICES) };
  const recorded = new Map(before.plan.clips.map((clip) => [clip.key, clip.voices]));
  const options: PlanOptions = { recorded: (key) => recorded.get(key), noNew: closed };
  const after = { input: second, plan: planLanguage(lang, second, VOICES, options) };
  return planDelta(before, after, closed);
}

describe('planDelta', () => {
  const first = input({
    sounds: [contrast('sound:es:r', [['pero', 'perro']])],
    script: [unit(1, 'a', ['casa', 'gato'])],
    chunks: [chunk('hola', 'Hola'), chunk('adios', 'Adios')],
    checkpoint: { imitation: [sentence('Vivo aquí.'), sentence('Me voy.')] },
  });

  it('finds nothing to record and nothing to remove when the content has not changed', () => {
    const delta = rounds(first, first);
    expect(delta).toMatchObject({ clips: [], requests: [], characters: 0, orphans: [], withheld: [] });
  });

  it('records only the phrases that were added, in their turn of the voice rotation', () => {
    const delta = rounds(first, { ...first, chunks: [...first.chunks, chunk('b1', 'Depende de ti.'), chunk('b2', 'Me da igual.')] });
    expect(delta.clips.map((c) => [c.text, c.category, c.reason, c.voices])).toEqual([
      ['Depende de ti.', 'chunk', 'new', [2]],
      ['Me da igual.', 'chunk', 'new', [0]],
    ]);
    expect(delta.requests.map((r) => clipFile(r.key, r.voice))).toEqual([clipFile(audioKey('Depende de ti.'), 2), clipFile(audioKey('Me da igual.'), 0)]);
    expect(delta.characters).toBe('Depende de ti.'.length + 'Me da igual.'.length);
    expect(delta.orphans).toEqual([]);
  });

  it('tells a corrected text from a new one, and leaves the text it replaced as an orphan', () => {
    const second = input({
      sounds: [contrast('sound:es:r', [['pero', 'perro'], ['caro', 'carro']])],
      script: [unit(1, 'a', ['casa', 'gata'])],
      chunks: [chunk('hola', 'Hola'), chunk('adios', 'Adiós'), chunk('nuevo', 'Buenas')],
      checkpoint: first.checkpoint,
    });
    const delta = rounds(first, second);
    const by = new Map(delta.clips.map((c) => [c.text, c]));
    expect(by.get('Buenas')).toMatchObject({ category: 'chunk', reason: 'new', order: 0 });
    expect(by.get('Adiós')).toMatchObject({ category: 'chunk', reason: 'corrected', order: 1 });
    expect(by.get('gata')).toMatchObject({ category: 'example', reason: 'corrected', order: 2 });
    expect(by.get('caro')).toMatchObject({ category: 'pair', reason: 'new', order: 3, voices: [0, 1, 2] });
    // (a) new phrases, (b) corrected phrases, (c) examples and symbols, (d) pairs.
    expect(delta.clips.map((c) => c.text)).toEqual(['Buenas', 'Adiós', 'gata', 'caro', 'carro']);
    expect(delta.requests.map((r) => r.order)).toEqual([0, 1, 2, 3, 3, 3, 3, 3, 3]);
    expect(delta.orphans.map((o) => [o.text, o.kept]).sort()).toEqual([
      ['Adios', false],
      ['gato', false],
    ]);
  });

  it('asks for the missing voices when a recorded word becomes a pair word', () => {
    const delta = rounds(first, { ...first, sounds: [contrast('sound:es:r', [['pero', 'perro'], ['casa', 'caza']])] });
    const by = new Map(delta.clips.map((c) => [c.text, c]));
    // "casa" was an example in voice 0; as a pair word it needs the other two.
    expect(by.get('casa')).toMatchObject({ category: 'pair', reason: 'voice', voices: [1, 2], characters: 8 });
    expect(by.get('caza')).toMatchObject({ category: 'pair', reason: 'new', voices: [0, 1, 2] });
  });

  it('records no new sentence of a closed category, and never offers its clips for removal', () => {
    const second = { ...first, checkpoint: { imitation: [sentence('Vivo aquí.'), sentence('Una frase nueva.')] } };
    const delta = rounds(first, second);
    expect(delta.clips).toEqual([]);
    expect(delta.requests).toEqual([]);
    expect(delta.withheld.map((item) => item.text)).toEqual(['Una frase nueva.']);
    // "Me voy." is gone from the content: an orphan, but one that is kept.
    expect(delta.orphans).toEqual([{ lang: 'es', key: audioKey('Me voy.'), text: 'Me voy.', categories: ['imitation'], voices: [2], kept: true }]);
    // With the category open, the same change would record one sentence and remove one clip.
    const open = rounds(first, second, []);
    expect(open.clips.map((c) => [c.text, c.category])).toEqual([['Una frase nueva.', 'imitation']]);
    expect(open.orphans.map((o) => o.kept)).toEqual([false]);
  });

  it('keeps an orphan that was used by a closed category as well as an open one', () => {
    const shared = input({ chunks: [chunk('x', 'Me voy.')], checkpoint: { imitation: [sentence('Me voy.')] } });
    const delta = rounds(shared, input());
    expect(delta.orphans).toMatchObject([{ text: 'Me voy.', categories: ['chunk', 'imitation'], kept: true }]);
  });

  it('puts several languages in one order of recording', () => {
    const es = rounds(input(), input({ sounds: [contrast('sound:es:r', [['pero', 'perro']])], chunks: [chunk('a', 'Hola')] }));
    const fr = rounds(input(), input({ script: [unit(1, 'é', ['été'])], chunks: [chunk('b', 'Salut')] }), ['imitation'], 'fr');
    expect(inRecordingOrder([es, fr]).map((r) => `${r.lang}:${r.send}`)).toEqual([
      'es:Hola',
      'fr:Salut',
      'fr:é',
      'fr:été',
      'es:pero',
      'es:pero',
      'es:pero',
      'es:perro',
      'es:perro',
      'es:perro',
    ]);
    expect([recordingOrder('chunk', 'new'), recordingOrder('chunk', 'corrected'), recordingOrder('symbol', 'new'), recordingOrder('example', 'corrected'), recordingOrder('pair', 'new')]).toEqual([0, 1, 2, 2, 3]);
  });
});

describe('what is already recorded', () => {
  it('is read from the take cache and from the published manifest', () => {
    const root = mkdtempSync(join(tmpdir(), 'audio-'));
    const cacheDir = join(root, 'cache');
    const outDir = join(root, 'out');
    mkdirSync(join(cacheDir, 'clips', 'es', 'rejected'), { recursive: true });
    mkdirSync(join(outDir, 'es'), { recursive: true });
    for (const name of ['k1-0.mp3', 'k1-2.mp3', 'k2-1.mp3', 'takes.jsonl']) writeFileSync(join(cacheDir, 'clips', 'es', name), 'x');
    // A rejected take is not a recording.
    writeFileSync(join(cacheDir, 'clips', 'es', 'rejected', 'k9-0.take1.mp3'), 'x');
    writeFileSync(join(outDir, 'es', 'manifest.json'), JSON.stringify({ clips: { k2: [null, 'k2-1.mp3', null], k3: ['k3-0.mp3', null, null] } }));
    expect(Object.fromEntries(recordedVoices('es', { cacheDir, outDir }))).toEqual({ k1: [0, 2], k2: [1], k3: [0] });
    expect(recordedVoices('fr', { cacheDir, outDir }).size).toBe(0);
  });

  it('records from the present commit and compares with the one before', () => {
    expect(CONTENT_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(RECORDED_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    expect(CONTENT_COMMIT).not.toBe(RECORDED_COMMIT);
  });
});

describe('keptFromManifest', () => {
  it('keeps the published files of the given clips, and only those still on disk', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'audio-'));
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ clips: { k1: ['k1-0.mp3', null, 'k1-2.mp3'], k2: [null, 'k2-1.mp3', null] } }));
    writeFileSync(join(outDir, 'k1-0.mp3'), 'abcd');
    writeFileSync(join(outDir, 'k2-1.mp3'), 'ab');
    expect(keptFromManifest(outDir, new Map([['k1', 'Me  voy.'], ['k7', 'x']]))).toEqual([{ key: 'k1', voice: 0, file: 'k1-0.mp3', bytes: 4, characters: 7 }]);
    expect(keptFromManifest(mkdtempSync(join(tmpdir(), 'audio-')), new Map([['k1', 'x']]))).toEqual([]);
  });
});
