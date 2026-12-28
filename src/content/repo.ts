/**
 * The runtime content repo: reads the static packs under /packs/<lang>/ with plain GET requests
 * to stable URLs (so the service worker can cache them), keeps what it has read in memory, and
 * never issues the same request twice at once.
 *
 * Validation is deliberately light — a shape check per file, not a schema parse per entry. The
 * packs are validated at build time (`pnpm validate:content`, scripts/packs).
 */
import type { AuthoredFileName, ContentRepo, DictEntry, LexEntry, PackManifest } from '@/contracts/content';
import { dictKey, englishKey, PACK_PATHS, shardOf } from '@/contracts/dict-key';
import type { LangCode } from '@/contracts/languages';
import { createRepo, shareReadings, type PackSource } from './core';
import { ContentError } from './errors';
import { setPackReadings } from './lex-index';

export interface ContentRepoOptions {
  /** Where the site is served from, if not the origin root (e.g. "/app"). Default: "". */
  baseUrl?: string;
  /** Inject a fetch for tests or non-browser hosts. Default: the global one. */
  fetch?: typeof fetch;
  /** Clock for slang expiry. Default: `Date.now`. */
  now?: () => number;
  /** Dictionary shards kept in memory at once (least recently used go first). Default: 24. */
  maxShards?: number;
}

/** `ContentRepo` plus what only the pack-backed implementation can tell you. */
export interface PackContentRepo extends ContentRepo {
  /** The language's manifest (sources and licences for attribution), or null if it has none. */
  manifest(lang: LangCode): Promise<PackManifest | null>;
}

const MISSING = Symbol('missing');
type Shard = Map<string, DictEntry[]>;

export function createContentRepo(opts: ContentRepoOptions = {}): PackContentRepo {
  const base = (opts.baseUrl ?? '').replace(/\/+$/, '');
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const maxShards = Math.max(1, opts.maxShards ?? 24);

  /** Resolved and in-flight loads by key. A failed load is forgotten so it can be retried. */
  const loads = new Map<string, Promise<unknown>>();
  function once<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = loads.get(key);
    if (cached) return cached as Promise<T>;
    const started = load();
    loads.set(key, started);
    started.catch(() => {
      if (loads.get(key) === started) loads.delete(key);
    });
    return started;
  }

  /** GET a JSON file. `MISSING` for 404/410 and for the single-page-app HTML fallback. */
  async function getJson(lang: LangCode, resource: string, path: string): Promise<unknown> {
    let response: Response;
    try {
      response = await doFetch(base + path);
    } catch (cause) {
      throw new ContentError('network', lang, resource, undefined, { cause });
    }
    if (response.status === 404 || response.status === 410) return MISSING;
    if (!response.ok) throw new ContentError('network', lang, resource, `Content pack "${resource}" for "${lang}" answered ${response.status}`);
    const type = response.headers?.get?.('content-type') ?? '';
    if (/\bhtml\b/i.test(type)) return MISSING;
    try {
      return await response.json();
    } catch (cause) {
      if (/json/i.test(type)) throw new ContentError('invalid', lang, resource, undefined, { cause });
      return MISSING;
    }
  }

  const manifest = (lang: LangCode): Promise<PackManifest | null> =>
    once(`manifest:${lang}`, async () => {
      const data = await getJson(lang, 'manifest', PACK_PATHS.manifest(lang));
      if (data === MISSING || !data || typeof data !== 'object') return null;
      return data as PackManifest;
    });

  const lexicon = (lang: LangCode): Promise<LexEntry[]> =>
    once(`lexicon:${lang}`, async () => {
      const data = await getJson(lang, 'lexicon', PACK_PATHS.lexicon(lang));
      if (data === MISSING) throw new ContentError('missing', lang, 'lexicon');
      const entries = Array.isArray(data) ? data : (data as { entries?: unknown } | null)?.entries;
      if (!Array.isArray(entries)) throw new ContentError('invalid', lang, 'lexicon');
      const probe = entries[0] as Partial<LexEntry> | undefined;
      if (probe && (typeof probe.id !== 'string' || typeof probe.lemma !== 'string' || !Array.isArray(probe.glosses))) {
        throw new ContentError('invalid', lang, 'lexicon');
      }
      if (!Array.isArray(data)) setPackReadings(entries as LexEntry[], (data as { readings?: unknown }).readings);
      return entries as LexEntry[];
    });

  const authored = (lang: LangCode, name: AuthoredFileName): Promise<unknown> =>
    once(`authored:${lang}:${name}`, async () => {
      const data = await getJson(lang, name, PACK_PATHS.authored(lang, name));
      return data === MISSING ? undefined : data;
    });

  /** Shards live in their own least-recently-used cache: a language has many and each is big. */
  const shards = new Map<string, Promise<Shard>>();
  function shard(lang: LangCode, n: number, kind: 'dict' | 'en' = 'dict'): Promise<Shard> {
    const id = `${kind}:${lang}:${n}`;
    const path = kind === 'en' ? PACK_PATHS.enIndexShard(lang, n) : PACK_PATHS.dictShard(lang, n);
    // Key by the shared key function whatever the pipeline wrote, so both sides agree by construction.
    const keyOf = kind === 'en' ? englishKey : (headword: string) => dictKey(lang, headword);
    const cached = shards.get(id);
    if (cached) {
      shards.delete(id);
      shards.set(id, cached);
      return cached;
    }
    const started = (async (): Promise<Shard> => {
      const data = await getJson(lang, `${kind}/${n}`, path);
      const out: Shard = new Map();
      if (data === MISSING || !data || typeof data !== 'object' || Array.isArray(data)) return out;
      for (const [headword, entries] of Object.entries(data as Record<string, unknown>)) {
        if (!Array.isArray(entries)) continue;
        const key = keyOf(headword);
        const existing = out.get(key);
        if (existing) existing.push(...(entries as DictEntry[]));
        else out.set(key, entries as DictEntry[]);
      }
      return out;
    })();
    shards.set(id, started);
    started.catch(() => {
      if (shards.get(id) === started) shards.delete(id);
    });
    if (shards.size > maxShards) shards.delete(shards.keys().next().value as string);
    return started;
  }

  const source: PackSource = {
    lexicon,
    authored,
    async dict(lang, key) {
      const info = await manifest(lang);
      const count = info?.dict?.shards;
      if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return [];
      return (await shard(lang, shardOf(key, count))).get(key) ?? [];
    },
    async english(lang, key) {
      const count = (await manifest(lang))?.enIndex?.shards;
      if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return [];
      return (await shard(lang, shardOf(key, count), 'en')).get(key) ?? [];
    },
  };

  const repo = createRepo(source, opts.now);
  return shareReadings(repo, { ...repo, manifest: (lang: LangCode) => manifest(lang).catch(() => null) });
}
