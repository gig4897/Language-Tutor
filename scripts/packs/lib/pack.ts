/**
 * Writing a language's packs: lexicon.json, dict/<n>.json shards and manifest.json — every file
 * validated against the contract schemas before it touches disk.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  zDictShard, zLexiconPack, zPackManifest, type DictEntry, type LexEntry, type PackManifest, type PackSource,
} from '../../../src/contracts/content';
import { dictKey, englishKey, shardOf } from '../../../src/contracts/dict-key';
import type { LangCode } from '../../../src/contracts/languages';
import { OUT_DIR } from './config';
import { STOP } from './evidence';

/** Licence of the generated packs (the dataset), as distinct from the application code (AGPL-3.0). */
export const PACK_LICENSE = { license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', attribution: '/packs/ATTRIBUTION.md' } as const;

export const LEXICON_MAX_BYTES = 2_500_000;
export const DICT_MAX_BYTES = 8_000_000;
/** The English → target reverse index of one language ("~3 MB"). */
export const EN_INDEX_MAX_BYTES = 2_900_000;
export const EN_INDEX_PER_KEY = 12;
/** The ambiguous-form reading index inside lexicon.json. */
export const READINGS_MAX_BYTES = 450_000;
export const SHARD_TARGET_BYTES = 44 * 1024;
export const SHARD_MAX_BYTES = 62 * 1024;

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** Approximate serialised size of one headword's entries inside a shard. */
export const dictEntryBytes = (key: string, entries: DictEntry[]): number => bytes(key) + bytes(entries) + 2;

export interface ShardSet {
  shards: Array<Record<string, DictEntry[]>>;
  totalBytes: number;
  maxBytes: number;
}

/**
 * Distribute headwords over shards with the shared `shardOf` hash. The shard count is the
 * smallest that keeps the average near SHARD_TARGET_BYTES and every shard under SHARD_MAX_BYTES.
 */
export function buildShards(byKey: ReadonlyMap<string, DictEntry[]>, target = SHARD_TARGET_BYTES, max = SHARD_MAX_BYTES): ShardSet {
  let total = 2;
  for (const [key, entries] of byKey) total += dictEntryBytes(key, entries);
  let count = Math.max(1, Math.ceil(total / target));
  for (;;) {
    const shards: Array<Record<string, DictEntry[]>> = Array.from({ length: count }, () => ({}));
    for (const [key, entries] of byKey) shards[shardOf(key, count)]![key] = entries;
    const sizes = shards.map(bytes);
    const maxBytes = Math.max(...sizes);
    if (maxBytes <= max || count >= byKey.size) {
      return { shards, totalBytes: sizes.reduce((a, b) => a + b, 0), maxBytes };
    }
    count = Math.ceil(count * 1.08) + 1;
  }
}

/** The single content words of an entry's first two glosses — what the English index is keyed by. */
export function englishWords(glosses: readonly string[]): string[] {
  const out: string[] = [];
  for (const gloss of glosses.slice(0, 2)) {
    for (const m of gloss.toLowerCase().matchAll(/[a-z]+(?:'[a-z]+)?/g)) {
      const word = englishKey(m[0]);
      if (word.length < 2 || STOP.has(word) || word === 'to' || out.includes(word)) continue;
      out.push(word);
    }
  }
  return out;
}

/**
 * English → target reverse index: every content word of a lemma's first two glosses points at
 * the lemma. `entries` must come most frequent first; each word keeps at most `perKey` lemmas
 * (so the best by frequency), each with the gloss that contains the word first. Stops adding
 * when the byte budget is reached, so the rarest lemmas are the ones left out.
 */
export function buildEnglishIndex(entries: Iterable<DictEntry>, maxBytes = EN_INDEX_MAX_BYTES, perKey = EN_INDEX_PER_KEY): Map<string, DictEntry[]> {
  const index = new Map<string, DictEntry[]>();
  let total = 2;
  for (const entry of entries) {
    for (const word of englishWords(entry.glosses)) {
      const list = index.get(word);
      if (list && list.length >= perKey) continue;
      const hit = new RegExp(`(^|[^a-z'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z'])`, 'i');
      const first = entry.glosses.findIndex((g) => hit.test(g));
      const glosses = first > 0 ? [entry.glosses[first]!, ...entry.glosses.filter((_, i) => i !== first)] : entry.glosses;
      const variant = compactDictEntry({ ...entry, glosses: glosses.slice(0, 3) });
      const size = bytes(variant) + 1 + (list ? 0 : bytes(word) + 3);
      if (total + size > maxBytes) return index;
      total += size;
      if (list) list.push(variant);
      else index.set(word, [variant]);
    }
  }
  return index;
}

/** Order the keys of a dictionary entry so files are stable and compact (no undefined fields). */
export function compactDictEntry(e: DictEntry): DictEntry {
  const out: DictEntry = { headword: e.headword, pos: e.pos, glosses: e.glosses };
  if (e.rom) out.rom = e.rom;
  if (e.ipa) out.ipa = e.ipa;
  if (e.gender) out.gender = e.gender;
  if (e.formOf) out.formOf = e.formOf;
  if (e.rank) out.rank = e.rank;
  if (e.tags?.length) out.tags = e.tags;
  return out;
}

export function compactLexEntry(e: LexEntry): LexEntry {
  const out: LexEntry = { id: e.id, lemma: e.lemma, pos: e.pos, rank: e.rank, b: e.b, glosses: e.glosses };
  if (e.rom) out.rom = e.rom;
  if (e.ipa) out.ipa = e.ipa;
  if (e.gender) out.gender = e.gender;
  if (e.classifier) out.classifier = e.classifier;
  if (e.forms?.length) out.forms = e.forms;
  if (e.examples?.length) out.examples = e.examples;
  if (e.emoji) out.emoji = e.emoji;
  if (e.tags?.length) out.tags = e.tags;
  return out;
}

/** Trim the per-entry form lists until the lexicon fits its byte budget. */
export function fitLexicon(entries: LexEntry[], maxBytes = LEXICON_MAX_BYTES, overhead = 2048): { entries: LexEntry[]; formCap: number } {
  for (const cap of [40, 32, 24, 18, 14, 10, 8, 6, 4, 2, 0]) {
    const trimmed = entries.map((e) => (e.forms && e.forms.length > cap ? { ...e, forms: cap ? e.forms.slice(0, cap) : undefined } : e)).map(compactLexEntry);
    if (bytes(trimmed) + overhead <= maxBytes) return { entries: trimmed, formCap: cap };
  }
  throw new Error('lexicon does not fit its size budget even without forms');
}

export interface PackStats {
  lang: LangCode;
  entries: number;
  withExamples: number;
  withRom: number;
  withEmoji: number;
  withIpa: number;
  lexiconBytes: number;
  dictHeadwords: number;
  dictEntries: number;
  dictShards: number;
  dictBytes: number;
  maxShardBytes: number;
  formCap: number;
  /** Ambiguous surface forms in the lexicon's `readings` index. */
  readings: number;
  enKeys: number;
  enShards: number;
  enBytes: number;
}

export interface WritePackInput {
  lang: LangCode;
  entries: LexEntry[];
  dict: ReadonlyMap<string, DictEntry[]>;
  sources: PackSource[];
  generatedAt: string;
  outDir?: string;
  /**
   * Ordered readings of ambiguous surface forms: dictKey → lexicon ids, most frequent first
   * (only keys with two or more lexicon lemmas). Written as top-level `readings` in lexicon.json.
   */
  readings?: Record<string, string[]>;
  /** English → target reverse index (see buildEnglishIndex); written to en/<n>.json. */
  english?: ReadonlyMap<string, DictEntry[]>;
}

function assertValid<T>(what: string, result: { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } }): T {
  if (result.success) return result.data;
  const lines = result.error.issues.slice(0, 12).map((i) => `  ${i.path.map(String).join('.')}: ${i.message}`);
  throw new Error(`${what} failed schema validation:\n${lines.join('\n')}`);
}

export function writePack(input: WritePackInput): PackStats {
  const { lang, sources, generatedAt } = input;
  const dir = join(input.outDir ?? OUT_DIR, lang);
  mkdirSync(dir, { recursive: true });

  /* lexicon */
  const readings = input.readings ?? {};
  const readingKeys = Object.keys(readings).length;
  const fitted = fitLexicon(input.entries, LEXICON_MAX_BYTES, 2048 + (readingKeys ? bytes(readings) : 0));
  for (const [key, ids] of Object.entries(readings)) {
    if (ids.length < 2) throw new Error(`readings[${key}] has fewer than two lemmas`);
  }
  const lexIds = new Set<string>();
  for (const e of fitted.entries) {
    if (lexIds.has(e.id)) throw new Error(`duplicate lexicon id ${e.id}`);
    lexIds.add(e.id);
  }

  /* dictionary shards */
  for (const [key, entries] of input.dict) {
    for (const e of entries) if (dictKey(lang, e.headword) !== key) throw new Error(`dictionary key mismatch: ${key} vs ${e.headword}`);
  }
  const set = buildShards(input.dict);
  if (set.totalBytes > DICT_MAX_BYTES) throw new Error(`${lang} dictionary is ${set.totalBytes} bytes, over the ${DICT_MAX_BYTES} budget`);
  for (const [i, shard] of set.shards.entries()) assertValid(`${lang}/dict/${i}.json`, zDictShard.safeParse(shard));

  const hash = createHash('sha256');
  hash.update(JSON.stringify(fitted.entries));
  for (const shard of set.shards) hash.update(JSON.stringify(shard));
  const version = `${generatedAt.slice(0, 10)}.${hash.digest('hex').slice(0, 8)}`;

  const lexicon = assertValid(
    `${lang}/lexicon.json`,
    zLexiconPack.safeParse({ ...PACK_LICENSE, lang, version, generatedAt, sources, entries: fitted.entries }),
  );
  for (const ids of Object.values(readings)) for (const id of ids) if (!lexIds.has(id)) throw new Error(`readings names ${id}, which is not in the lexicon`);
  // `readings` is not in the contract schema yet (zod drops unknown keys): see the pipeline README.
  const lexiconText = JSON.stringify(readingKeys ? { ...lexicon, readings } : lexicon);
  if (Buffer.byteLength(lexiconText) > LEXICON_MAX_BYTES) throw new Error(`${lang} lexicon is over its size budget`);
  writeFileSync(join(dir, 'lexicon.json'), lexiconText);

  const dictDir = join(dir, 'dict');
  if (existsSync(dictDir)) for (const f of readdirSync(dictDir)) if (/^\d+\.json$/.test(f)) rmSync(join(dictDir, f));
  mkdirSync(dictDir, { recursive: true });
  for (const [i, shard] of set.shards.entries()) writeFileSync(join(dictDir, `${i}.json`), JSON.stringify(shard));

  /* English reverse index */
  const enDir = join(dir, 'en');
  if (existsSync(enDir)) for (const f of readdirSync(enDir)) if (/^\d+\.json$/.test(f)) rmSync(join(enDir, f));
  let en: ShardSet | undefined;
  if (input.english && input.english.size > 0) {
    for (const [key, list] of input.english) {
      if (englishKey(key) !== key || list.length === 0 || list.length > EN_INDEX_PER_KEY) throw new Error(`bad English index key ${key}`);
      if (list.some((e) => e.formOf)) throw new Error(`English index for ${key} holds an inflected form`);
    }
    en = buildShards(input.english);
    if (en.totalBytes > EN_INDEX_MAX_BYTES + 100_000) throw new Error(`${lang} English index is ${en.totalBytes} bytes, over budget`);
    for (const [i, shard] of en.shards.entries()) assertValid(`${lang}/en/${i}.json`, zDictShard.safeParse(shard));
    mkdirSync(enDir, { recursive: true });
    for (const [i, shard] of en.shards.entries()) writeFileSync(join(enDir, `${i}.json`), JSON.stringify(shard));
  }

  /* manifest — keep whatever `pnpm packs:authored` recorded earlier */
  const manifestPath = join(dir, 'manifest.json');
  let authored: Record<string, string> = {};
  if (existsSync(manifestPath)) {
    try {
      authored = (JSON.parse(readFileSync(manifestPath, 'utf8')) as PackManifest).authored ?? {};
    } catch {
      authored = {};
    }
  }
  let dictEntries = 0;
  for (const entries of input.dict.values()) dictEntries += entries.length;
  const manifest = assertValid(
    `${lang}/manifest.json`,
    zPackManifest.safeParse({
      lang,
      version,
      generatedAt,
      lexicon: { file: 'lexicon.json', entries: fitted.entries.length },
      dict: { shards: set.shards.length, dir: 'dict', entries: dictEntries },
      ...(en ? { enIndex: { shards: en.shards.length, dir: 'en', keys: input.english!.size } } : {}),
      authored,
      sources,
      ...PACK_LICENSE,
    }),
  );
  writeFileSync(manifestPath, JSON.stringify(manifest));

  return {
    lang,
    entries: fitted.entries.length,
    withExamples: fitted.entries.filter((e) => e.examples?.length).length,
    withRom: fitted.entries.filter((e) => e.rom).length,
    withEmoji: fitted.entries.filter((e) => e.emoji).length,
    withIpa: fitted.entries.filter((e) => e.ipa).length,
    lexiconBytes: Buffer.byteLength(lexiconText),
    dictHeadwords: input.dict.size,
    dictEntries,
    dictShards: set.shards.length,
    dictBytes: set.totalBytes,
    maxShardBytes: set.maxBytes,
    formCap: fitted.formCap,
    readings: readingKeys,
    enKeys: input.english?.size ?? 0,
    enShards: en?.shards.length ?? 0,
    enBytes: en?.totalBytes ?? 0,
  };
}

export function formatStats(rows: PackStats[]): string {
  const head = ['lang', 'lexicon', 'examples', 'rom', 'ipa', 'emoji', 'readings', 'lex bytes', 'dict heads', 'dict entries', 'shards', 'dict bytes', 'max shard', 'en keys', 'en bytes'];
  const body = rows.map((r) => [
    r.lang, r.entries, r.withExamples, r.withRom, r.withIpa, r.withEmoji, r.readings, r.lexiconBytes, r.dictHeadwords, r.dictEntries, r.dictShards,
    r.dictBytes, r.maxShardBytes, r.enKeys, r.enBytes,
  ]);
  const table = [head, ...body.map((row) => row.map(String))];
  const widths = head.map((_, i) => Math.max(...table.map((row) => row[i]!.length)));
  return table.map((row) => row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join('  ')).join('\n');
}
