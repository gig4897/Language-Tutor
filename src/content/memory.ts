/**
 * An in-memory `ContentRepo` for tests (any team's). It runs the same lookup, search and
 * authored-file policies as the fetch-backed repo; only the source of the data differs.
 *
 *   const content = createMemoryContentRepo({
 *     es: { lexicon: [makeLexEntry('es', 'comer', 'verb', 300, 'to eat', { forms: ['como', 'comió'] })] },
 *   });
 */
import type {
  AuthoredFileName, CheckpointPack, Chunk, ContentRepo, CultureNote, DictEntry, GrammarPoint, ImageAsset, LexEntry, Pos,
  ScriptUnit, SlangEntry, SoundContrast, TaskScenario,
} from '@/contracts/content';
import { dictKey } from '@/contracts/dict-key';
import { rankToB } from '@/contracts/difficulty';
import type { LangCode } from '@/contracts/languages';
import { createRepo, type PackSource } from './core';

export interface MemoryPack {
  lexicon?: LexEntry[];
  /**
   * The wider dictionary: a headword → entries record (as in a shard file; keys need not be
   * normalised), or simply a flat list of entries.
   */
  dict?: Record<string, DictEntry[]> | DictEntry[];
  grammar?: GrammarPoint[];
  script?: ScriptUnit[];
  sounds?: SoundContrast[];
  chunks?: Chunk[];
  tasks?: TaskScenario[];
  culture?: CultureNote[];
  slang?: SlangEntry[];
  checkpoint?: CheckpointPack;
  images?: ImageAsset[];
}

export type MemoryContent = Partial<Record<LangCode, MemoryPack>>;

export function createMemoryContentRepo(data: MemoryContent = {}, opts: { now?: () => number } = {}): ContentRepo {
  const lexicons = new Map<LangCode, LexEntry[]>();
  const dicts = new Map<LangCode, Map<string, DictEntry[]>>();

  const dictFor = (lang: LangCode): Map<string, DictEntry[]> => {
    let map = dicts.get(lang);
    if (map) return map;
    map = new Map();
    const raw = data[lang]?.dict;
    const add = (headword: string, entry: DictEntry) => {
      const key = dictKey(lang, headword);
      const list = (map as Map<string, DictEntry[]>).get(key);
      if (list) list.push(entry);
      else (map as Map<string, DictEntry[]>).set(key, [entry]);
    };
    if (Array.isArray(raw)) for (const entry of raw) add(entry.headword, entry);
    else if (raw) for (const [headword, entries] of Object.entries(raw)) for (const entry of entries) add(headword, entry);
    dicts.set(lang, map);
    return map;
  };

  const source: PackSource = {
    async lexicon(lang) {
      // One stable array per language, so indexes built over it are built once.
      let entries = lexicons.get(lang);
      if (!entries) {
        entries = data[lang]?.lexicon ?? [];
        lexicons.set(lang, entries);
      }
      return entries;
    },
    async authored(lang, name: AuthoredFileName) {
      return data[lang]?.[name];
    },
    async dict(lang, key) {
      return dictFor(lang).get(key) ?? [];
    },
  };
  return createRepo(source, opts.now);
}

/** Build a schema-valid lexicon entry for a fixture: id and difficulty are derived for you. */
export function makeLexEntry(
  lang: LangCode,
  lemma: string,
  pos: Pos,
  rank: number,
  glosses: string | string[],
  extra: Partial<Omit<LexEntry, 'id' | 'lemma' | 'pos' | 'rank' | 'glosses'>> = {},
): LexEntry {
  return {
    id: `lex:${lang}:${lemma}|${pos}`,
    lemma,
    pos,
    rank,
    b: rankToB(rank),
    glosses: Array.isArray(glosses) ? glosses : [glosses],
    ...extra,
  };
}
