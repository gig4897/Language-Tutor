import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { zDictShard, zLexiconPack, zPackManifest, type DictEntry, type LexEntry } from '../../src/contracts/content';
import { dictKey, shardOf } from '../../src/contracts/dict-key';
import { rankToB } from '../../src/contracts/difficulty';
import { publishAuthored } from './authored';
import { buildEnglishIndex, buildShards, compactDictEntry, compactLexEntry, fitLexicon, englishWords, formatStats, writePack } from './lib/pack';

const lex = (rank: number, lemma: string, extra: Partial<LexEntry> = {}): LexEntry => ({
  id: `lex:es:${lemma}|noun`, lemma, pos: 'noun', rank, b: rankToB(rank), glosses: ['thing'], ...extra,
});
const dictEntry = (headword: string, extra: Partial<DictEntry> = {}): DictEntry => ({ headword, pos: 'noun', glosses: ['thing'], ...extra });

describe('shards', () => {
  const byKey = new Map<string, DictEntry[]>();
  for (let i = 0; i < 3000; i++) byKey.set(`palabra${i}`, [dictEntry(`palabra${i}`, { glosses: ['a fairly long gloss number ' + i] })]);

  it('puts every headword in the shard the shared hash names, within the size limit', () => {
    const set = buildShards(byKey, 8_000, 12_000);
    expect(set.shards.length).toBeGreaterThan(10);
    expect(set.maxBytes).toBeLessThanOrEqual(12_000);
    for (const [i, shard] of set.shards.entries()) {
      for (const key of Object.keys(shard)) expect(shardOf(key, set.shards.length)).toBe(i);
      expect(zDictShard.safeParse(shard).success).toBe(true);
    }
    expect(set.shards.reduce((n, s) => n + Object.keys(s).length, 0)).toBe(3000);
  });

  it('uses one shard for a tiny dictionary', () => {
    expect(buildShards(new Map([['a', [dictEntry('a')]]])).shards).toHaveLength(1);
  });
});

describe('English reverse index', () => {
  it('is keyed by the content words of the first two glosses', () => {
    expect(englishWords(['to give up', 'the big dog', 'cat'])).toEqual(['give', 'big', 'dog']);
  });

  it('keeps the most frequent lemmas per word, the matching gloss first, within the byte budget', () => {
    const entries = Array.from({ length: 20 }, (_, i) => dictEntry(`p${i}`, { glosses: ['animal', 'dog'], rank: i + 1 }));
    const index = buildEnglishIndex(entries);
    expect(index.get('dog')!.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(index.get('dog')![0]!.glosses).toEqual(['dog', 'animal']);
    expect(Buffer.byteLength(JSON.stringify(Object.fromEntries(buildEnglishIndex(entries, 600))))).toBeLessThanOrEqual(600);
  });
});

describe('compaction and size budget', () => {
  it('drops empty optional fields', () => {
    expect(compactLexEntry(lex(1, 'casa', { forms: [], tags: [], rom: undefined }))).toEqual(lex(1, 'casa'));
    expect(compactDictEntry(dictEntry('casas', { formOf: 'casa', tags: [] }))).toEqual({ headword: 'casas', pos: 'noun', glosses: ['thing'], formOf: 'casa' });
  });

  it('trims form lists until the lexicon fits', () => {
    const forms = Array.from({ length: 40 }, (_, i) => `forma${i}`);
    const entries = Array.from({ length: 200 }, (_, i) => lex(i + 1, `palabra${i}`, { forms }));
    const fitted = fitLexicon(entries, 60_000, 0);
    expect(fitted.formCap).toBeLessThan(40);
    expect(Buffer.byteLength(JSON.stringify(fitted.entries))).toBeLessThanOrEqual(60_000);
    expect(fitted.entries[0]!.forms![0]).toBe('forma0'); // the most frequent forms survive
  });
});

describe('writePack and publishAuthored', () => {
  const out = mkdtempSync(join(tmpdir(), 'packs-out-'));
  const content = mkdtempSync(join(tmpdir(), 'packs-content-'));
  const sources = [{ name: 'Test source', url: 'https://example.org/', license: 'CC0 1.0', retrieved: '2026-12-27' }];
  const entries = [lex(1, 'casa', { forms: ['casas'], examples: [{ text: 'Mi casa.', en: 'My house.', source: 'tatoeba' }] }), lex(2, 'perro', { emoji: '🐕' })];
  const dict = new Map<string, DictEntry[]>([
    [dictKey('es', 'casa'), [dictEntry('casa', { rank: 1 })]],
    [dictKey('es', 'casas'), [dictEntry('casas', { formOf: 'casa' })]],
  ]);

  it('writes schema-valid files and a stats row', () => {
    const stats = writePack({ lang: 'es', entries, dict, sources, generatedAt: '2026-12-27T00:00:00.000Z', outDir: out });
    expect(stats).toMatchObject({ entries: 2, withExamples: 1, withEmoji: 1, dictHeadwords: 2, dictShards: 1 });
    const lexicon = zLexiconPack.parse(JSON.parse(readFileSync(join(out, 'es', 'lexicon.json'), 'utf8')));
    expect(lexicon.entries.map((e) => e.id)).toEqual(['lex:es:casa|noun', 'lex:es:perro|noun']);
    const manifest = JSON.parse(readFileSync(join(out, 'es', 'manifest.json'), 'utf8'));
    expect(zPackManifest.parse(manifest)).toMatchObject({ lexicon: { entries: 2 }, dict: { shards: 1, entries: 2 }, authored: {} });
    expect(manifest.license).toBe('CC BY-SA 4.0');
    expect(readdirSync(join(out, 'es', 'dict'))).toEqual(['0.json']);
    expect(formatStats([stats])).toContain('es');
  });

  it('writes the ordered readings and the reverse index', () => {
    const dir = mkdtempSync(join(tmpdir(), 'packs-en-'));
    const readings = { casa: ['lex:es:casa|noun', 'lex:es:perro|noun'] };
    const english = new Map([['dog', [dictEntry('perro', { glosses: ['dog'] })]]]);
    const write = (extra: object) => writePack({ lang: 'es', entries, dict, sources, generatedAt: '2026-12-27T00:00:00.000Z', outDir: dir, ...extra });
    write({ readings, english });
    expect(JSON.parse(readFileSync(join(dir, 'es', 'lexicon.json'), 'utf8')).readings).toEqual(readings);
    expect(zPackManifest.parse(JSON.parse(readFileSync(join(dir, 'es', 'manifest.json'), 'utf8'))).enIndex).toEqual({ shards: 1, dir: 'en', keys: 1 });
    expect(zDictShard.parse(JSON.parse(readFileSync(join(dir, 'es', 'en', '0.json'), 'utf8'))).dog![0]!.headword).toBe('perro');
    expect(() => write({ readings: { casa: ['lex:es:casa|noun'] } })).toThrow(/fewer than two/);
    expect(() => write({ readings: { casa: ['lex:es:casa|noun', 'lex:es:nada|noun'] } })).toThrow(/not in the lexicon/);
    expect(() => write({ english: new Map([['dog', [dictEntry('perros', { formOf: 'perro' })]]]) })).toThrow(/inflected/);
  });

  it('rejects a dictionary key that does not match its headword, and duplicate ids', () => {
    const bad = new Map([['otra', [dictEntry('casa')]]]);
    expect(() => writePack({ lang: 'es', entries, dict: bad, sources, generatedAt: '2026-12-27T00:00:00.000Z', outDir: out })).toThrow(/key mismatch/);
    expect(() => writePack({ lang: 'es', entries: [entries[0]!, entries[0]!], dict, sources, generatedAt: '2026-12-27T00:00:00.000Z', outDir: out })).toThrow(/duplicate/);
  });

  it('publishes valid authored files, skips missing ones and refuses invalid ones', () => {
    mkdirSync(join(content, 'es'), { recursive: true });
    const chunk = { id: 'chunk:es:mucho-gusto', text: 'Mucho gusto.', en: 'Nice to meet you.', cefr: 'A1', register: 'neutral', function: 'greeting', extra: 'kept' };
    writeFileSync(join(content, 'es', 'chunks.json'), JSON.stringify([chunk], null, 2));
    writeFileSync(join(content, 'es', 'grammar.json'), JSON.stringify([{ id: 'not-an-id' }]));
    const r = publishAuthored('es', { contentDir: content, outDir: out, today: '2026-12-27' });
    expect(r.published).toEqual(['chunks']);
    expect(r.missing).toContain('slang');
    expect(r.invalid.map((i) => i.name)).toEqual(['grammar']);
    expect(existsSync(join(out, 'es', 'authored', 'grammar.json'))).toBe(false);
    // copied as written (minified), extra keys included
    expect(JSON.parse(readFileSync(join(out, 'es', 'authored', 'chunks.json'), 'utf8'))).toEqual([chunk]);
    const manifest = zPackManifest.parse(JSON.parse(readFileSync(join(out, 'es', 'manifest.json'), 'utf8')));
    expect(manifest.authored).toEqual({ chunks: 'authored/chunks.json' });
    expect(manifest.lexicon.entries).toBe(2); // the generated part of the manifest is untouched
  });

  it('keeps the authored list when the packs are rebuilt, and writes a manifest for a language with no packs yet', () => {
    writePack({ lang: 'es', entries, dict, sources, generatedAt: '2026-12-28T00:00:00.000Z', outDir: out });
    expect(zPackManifest.parse(JSON.parse(readFileSync(join(out, 'es', 'manifest.json'), 'utf8'))).authored).toEqual({ chunks: 'authored/chunks.json' });
    const fr = publishAuthored('fr', { contentDir: content, outDir: out, generatedAt: '2026-12-27T00:00:00.000Z' });
    expect(fr.published).toEqual([]);
    expect(zPackManifest.parse(JSON.parse(readFileSync(join(out, 'fr', 'manifest.json'), 'utf8'))).version).toBe('authored-only');
  });
});
