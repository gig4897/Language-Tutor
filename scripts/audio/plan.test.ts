import { describe, expect, it } from 'vitest';
import { zAudioManifest } from '../../src/contracts/content';
import { audioKey } from '../../src/contracts/dict-key';
import { AUDIO_CONFIG, CHARACTER_CAP, type VoiceConfig } from './lib/config';
import { loadAuthored } from './lib/content';
import { buildManifest } from './lib/manifest';
import { arabicVariety, clipFile, planLanguage, primaryCategory, sendText, type AuthoredAudioInput } from './lib/plan';

const VOICES: VoiceConfig[] = [
  { id: 'a', name: 'Ana', gender: 'female', accent: 'x' },
  { id: 'b', name: 'Beto', gender: 'male', accent: 'x' },
  { id: 'c', name: 'Caro', gender: 'female', accent: 'x' },
];
const AR_VOICES: VoiceConfig[] = [
  { id: 'm1', name: 'M1', gender: 'male', accent: 'msa', variety: 'msa' },
  { id: 'm2', name: 'M2', gender: 'female', accent: 'msa', variety: 'msa' },
  { id: 'm3', name: 'M3', gender: 'male', accent: 'msa', variety: 'msa' },
  { id: 'e1', name: 'E1', gender: 'male', accent: 'egy', variety: 'egy' },
  { id: 'e2', name: 'E2', gender: 'female', accent: 'egy', variety: 'egy' },
];

const t = (text: string, extra: Record<string, string> = {}) => ({ text, en: 'x', ...extra });
const unit = (order: number, kind: string, symbol: string, examples: string[], extra: Record<string, unknown> = {}) =>
  ({ id: `script:xx:${order}`, symbol, kind, rom: 'r', order, group: 'g', examples: examples.map((e) => t(e)), confusables: [], ...extra }) as never;
const chunk = (text: string, extra: Record<string, unknown> = {}) =>
  ({ id: `chunk:xx:${text}`, text, en: 'x', cefr: 'A1', register: 'neutral', function: 'f', ...extra }) as never;

function input(partial: Partial<AuthoredAudioInput> = {}): AuthoredAudioInput {
  return { sounds: [], script: [], chunks: [], checkpoint: { imitation: [] }, ...partial };
}
const contrast = (id: string, order: number, pairs: Array<[string, string]>) =>
  ({ id, title: 't', tip: 'tip', order, pairs: pairs.map(([a, b]) => ({ a: t(a), b: t(b) })) }) as never;

describe('sendText', () => {
  it('strips the dotted-circle carrier and reads " / " as a pause, leaving the rest alone', () => {
    expect(sendText('◌ा')).toBe('ा');
    expect(sendText('bon / bonne')).toBe('bon, bonne');
    expect(sendText('  ¿Cómo   estás? ')).toBe('¿Cómo estás?');
    expect(sendText('cafe\u0301')).toBe('café');
    expect(sendText('◌')).toBe('');
  });
});

describe('planLanguage', () => {
  it('records both words of every pair in every voice', () => {
    const plan = planLanguage('es', input({ sounds: [contrast('sound:es:r', 1, [['pero', 'perro'], ['caro', 'carro']])] }), VOICES);
    expect(plan.pairs).toHaveLength(2);
    expect(plan.clips).toHaveLength(4);
    for (const clip of plan.clips) expect(clip.voices).toEqual([0, 1, 2]);
    expect(plan.requests).toHaveLength(12);
    expect(plan.byCategory.pair).toEqual({ clips: 4, requests: 12, characters: 3 * (4 + 5 + 4 + 5) });
    expect(plan.pairs[0]).toMatchObject({ contrast: 'sound:es:r', aText: 'pero', bText: 'perro', voices: [0, 1, 2] });
  });

  it('keys every clip with audioKey(text) and names files <key>-<voice>.mp3', () => {
    const plan = planLanguage('es', input({ chunks: [chunk('¿Sí?'), chunk('sí')] }), VOICES);
    expect(plan.clips.map((c) => c.key)).toEqual([audioKey('¿Sí?'), audioKey('sí')]);
    expect(new Set(plan.clips.map((c) => c.key)).size).toBe(2);
    expect(clipFile('abc', 2)).toBe('abc-2.mp3');
  });

  it('records a text once per voice however many places use it', () => {
    const plan = planLanguage(
      'es',
      input({
        sounds: [contrast('sound:es:r', 1, [['pero', 'perro']])],
        script: [unit(1, 'letter', 'r', ['pero', 'caro']), unit(2, 'letter', 'a', ['caro', 'casa'])],
        chunks: [chunk('casa'), chunk('Hola')],
        checkpoint: { imitation: [{ text: 'Hola', en: 'x', cefr: 'A1' }] },
      }),
      VOICES,
    );
    const by = new Map(plan.clips.map((c) => [c.text, c]));
    // A pair word that is also an example keeps its three voices and gains nothing.
    expect(by.get('pero')).toMatchObject({ categories: ['pair', 'example'], voices: [0, 1, 2] });
    // Two units and a chunk share words: one clip, one voice — the first use decides.
    expect(by.get('caro')?.voices).toEqual([0]);
    expect(by.get('casa')).toMatchObject({ categories: ['example', 'chunk'], voices: [1] });
    expect(by.get('Hola')?.categories).toEqual(['chunk', 'imitation']);
    expect(plan.requests).toHaveLength(3 + 3 + 1 + 1 + 1 + 1 + 1);
    expect(new Set(plan.requests.map((r) => `${r.key}-${r.voice}`)).size).toBe(plan.requests.length);
    expect(primaryCategory(by.get('pero')!)).toBe('pair');
  });

  it('rotates the single voice from unit to unit and phrase to phrase', () => {
    const plan = planLanguage(
      'es',
      input({
        script: [unit(3, 'letter', 'c', ['tres']), unit(1, 'letter', 'a', ['uno']), unit(2, 'letter', 'b', ['dos'])],
        chunks: ['w', 'x', 'y', 'z'].map((text) => chunk(text)),
      }),
      VOICES,
    );
    const voiceOf = (text: string) => plan.clips.find((c) => c.text === text)?.voices;
    // Units are taken in teaching order, not file order.
    expect([voiceOf('uno'), voiceOf('dos'), voiceOf('tres')]).toEqual([[0], [1], [2]]);
    expect(['w', 'x', 'y', 'z'].map(voiceOf)).toEqual([[0], [1], [2], [0]]);
  });

  it('records a symbol only where saying it alone means something', () => {
    const plan = planLanguage(
      'hi',
      input({
        script: [
          unit(1, 'vowel', 'अ', ['अब']),
          unit(2, 'consonant', 'क', ['कल']),
          unit(3, 'vowel-sign', '◌ा', ['काम']),
          unit(4, 'diacritic', '◌ं', ['रंग']),
          unit(5, 'conjunct', 'क्य', ['क्या']),
          unit(6, 'spelling-rule', 'रु रू', ['गुरु']),
          unit(7, 'numeral', '१', ['एक']),
          unit(8, 'tone', 'ā', ['妈']),
          unit(9, 'initial', 'b', ['爸爸']),
          unit(10, 'final', 'ai', ['爱']),
          unit(11, 'component', '亻', ['你']),
          unit(12, 'character', '一', ['一个']),
          unit(13, 'letter', 'a, be', ['x']),
        ],
      }),
      VOICES,
    );
    const symbols = plan.clips.filter((c) => c.categories.includes('symbol')).map((c) => c.text);
    expect(symbols).toEqual(['अ', 'क', '१', '一']);
    expect(plan.symbolsSkipped).toEqual({ 'vowel-sign': 1, diacritic: 1, conjunct: 1, 'spelling-rule': 1, tone: 1, initial: 1, final: 1, component: 1, letter: 1 });
    // The examples of every unit are recorded all the same.
    expect(plan.byCategory.example.clips).toBe(13);
    // A numeral may be heard as its word.
    expect(plan.clips.find((c) => c.text === '१')?.accept).toEqual(['एक']);
  });

  it('never sends a dotted circle, and still keys by the text as the app passes it', () => {
    const plan = planLanguage('hi', input({ chunks: [chunk('◌ा काम')] }), VOICES);
    expect(plan.clips[0]).toMatchObject({ key: audioKey('◌ा काम'), send: 'ा काम' });
    expect(plan.requests.every((r) => !r.send.includes('\u25CC'))).toBe(true);
  });

  it('chooses Arabic voices by variety: standard voices for msa, Egyptian voices for egy', () => {
    const plan = planLanguage(
      'ar',
      input({
        sounds: [contrast('sound:ar:k-q', 1, [['كَلْب', 'قَلْب']])],
        script: [unit(1, 'letter', 'ب', ['بَيْت']), unit(2, 'spelling-rule', 'ج', ['جميل'])],
        chunks: [chunk('السلام عليكم', { variety: 'egy' }), chunk('أَهْلًا', { variety: 'msa' }), chunk('ازيك')],
      }),
      AR_VOICES,
    );
    const by = new Map(plan.clips.map((c) => [c.text, c]));
    expect(by.get('كَلْب')).toMatchObject({ variety: 'msa', voices: [0, 1, 2] });
    expect(by.get('ب')).toMatchObject({ variety: 'msa', voices: [0] });
    expect(by.get('ب')?.accept).toContain('باء');
    expect(by.get('جميل')).toMatchObject({ variety: 'egy', voices: [4] }); // unit 2 → second Egyptian voice
    expect(by.get('السلام عليكم')).toMatchObject({ variety: 'egy', voices: [3] });
    expect(by.get('أَهْلًا')).toMatchObject({ variety: 'msa', voices: [1] });
    expect(by.get('ازيك')).toMatchObject({ variety: 'egy', voices: [3] }); // unlabelled, unvowelled
    for (const clip of plan.clips) for (const voice of clip.voices) expect(AR_VOICES[voice]?.variety).toBe(clip.variety);
    expect(arabicVariety('مَرْحَبًا')).toBe('msa');
    expect(arabicVariety('ازيك')).toBe('egy');
    expect(arabicVariety('ازيك', 'msa')).toBe('msa');
  });

  it('counts characters as sent, per request', () => {
    const plan = planLanguage('fr', input({ chunks: [chunk('bon / bonne')] }), VOICES);
    expect(plan.requests).toEqual([{ lang: 'fr', key: audioKey('bon / bonne'), voice: 0, send: 'bon, bonne', characters: 10, category: 'chunk' }]);
    expect(plan.characters).toBe(10);
  });

  it('is deterministic', () => {
    const data = input({ sounds: [contrast('sound:es:r', 1, [['pero', 'perro']])], chunks: [chunk('Hola')] });
    expect(planLanguage('es', data, VOICES)).toEqual(planLanguage('es', data, VOICES));
  });
});

describe('loadAuthored', () => {
  it('reads the four files through the reader it is given and keeps the Arabic variety on imitation sentences', () => {
    const files: Record<string, unknown> = {
      sounds: [],
      script: [],
      chunks: [],
      checkpoint: {
        pseudowords: Array.from({ length: 40 }, (_, i) => `p${i}`),
        imitation: Array.from({ length: 24 }, (_, i) => ({ text: `s${i}`, en: 'x', cefr: 'A1', variety: i % 2 ? 'msa' : 'egy' })),
        prompts: Array.from({ length: 6 }, () => ({ cefr: 'A1', en: 'x' })),
      },
    };
    const asked: string[] = [];
    const loaded = loadAuthored('ar', (lang, name) => {
      asked.push(`${lang}/${name}`);
      return JSON.stringify(files[name]);
    });
    expect(asked.sort()).toEqual(['ar/checkpoint', 'ar/chunks', 'ar/script', 'ar/sounds']);
    expect(loaded.checkpoint.imitation[1]).toMatchObject({ text: 's1', variety: 'msa' });
  });
});

describe('the configured voices', () => {
  it('has three drill voices per language, of more than one gender, with ids and accents', () => {
    for (const [lang, config] of Object.entries(AUDIO_CONFIG)) {
      const drill = config.voices.filter((v) => lang !== 'ar' || v.variety === 'msa');
      expect(drill, lang).toHaveLength(3);
      expect(new Set(drill.map((v) => v.gender)).size, lang).toBe(2);
      expect(new Set(config.voices.map((v) => v.id)).size, lang).toBe(config.voices.length);
      for (const voice of config.voices) expect(voice.id, lang).toMatch(/^[A-Za-z0-9]{20}$/);
      expect(config.model).toBe('eleven_v4');
    }
    expect(AUDIO_CONFIG.ar.voices.filter((v) => v.variety === 'egy').length).toBeGreaterThanOrEqual(1);
    expect(CHARACTER_CAP).toBe(40_000);
  });
});

describe('buildManifest', () => {
  const files = [
    { key: 'k1', voice: 0, file: 'k1-0.mp3', bytes: 100, characters: 4 },
    { key: 'k1', voice: 2, file: 'k1-2.mp3', bytes: 120, characters: 4 },
    { key: 'k2', voice: 1, file: 'k2-1.mp3', bytes: 300, characters: 11 },
  ];
  const make = (over: Partial<Parameters<typeof buildManifest>[0]> = {}) =>
    buildManifest({ lang: 'es', version: 'v1', generatedAt: '2026-12-28T00:00:00.000Z', model: 'eleven_v4', voices: VOICES, files, ...over });

  it('lists each clip with one slot per voice, null where that voice has no file', () => {
    const manifest = make();
    expect(manifest.clips).toEqual({ k1: ['k1-0.mp3', null, 'k1-2.mp3'], k2: [null, 'k2-1.mp3', null] });
    expect(manifest.voices.map((v) => v.id)).toEqual(['a', 'b', 'c']);
    expect(manifest.voices[0]).toEqual({ id: 'a', name: 'Ana', gender: 'female', accent: 'x' });
    expect(manifest.stats).toEqual({ clips: 2, files: 3, bytes: 520, characters: 19 });
    expect(zAudioManifest.safeParse(manifest).success).toBe(true);
  });

  it('says where the audio came from and that it is not open-licensed', () => {
    const { source } = make();
    expect(source).toMatchObject({ provider: 'ElevenLabs', model: 'eleven_v4' });
    expect(source.license).toMatch(/Not open-licensed/);
    expect(source.license).toMatch(/NOTICE\.md/);
    expect(source.note).toMatch(/Machine-generated/);
  });

  it('keeps the variety on Arabic voices', () => {
    expect(make({ lang: 'ar', voices: AR_VOICES, files: [] }).voices.map((v) => v.variety)).toEqual(['msa', 'msa', 'msa', 'egy', 'egy']);
  });

  it('lists nothing for a clip with no files, and refuses impossible input', () => {
    expect(make({ files: [] }).clips).toEqual({});
    expect(() => make({ files: [{ key: 'k', voice: 3, file: 'k-3.mp3', bytes: 1, characters: 1 }] })).toThrow(/voice 3/);
    expect(() => make({ files: [files[0]!, files[0]!] })).toThrow(/Two files/);
  });
});
