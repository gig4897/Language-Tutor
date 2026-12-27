/**
 * Content packs at runtime.
 *
 *   createContentRepo(opts?)        fetch-backed `ContentRepo` over /packs/<lang>/…
 *   createMemoryContentRepo(data)   the same behaviour over in-memory data, for tests
 *   makeLexEntry(...)               fixture helper
 *   ContentError / isContentError   typed failures (`lexicon()` and `checkpoint()` can throw them)
 *   getLexIndex / LexIndex          the per-language form + search index (shared with src/lang)
 */
export { createContentRepo } from './repo';
export type { ContentRepoOptions, PackContentRepo } from './repo';
export { createMemoryContentRepo, makeLexEntry } from './memory';
export type { MemoryContent, MemoryPack } from './memory';
export { ContentError, isContentError } from './errors';
export type { ContentErrorCode } from './errors';
export { getLexIndex, lexToDict, LexIndex } from './lex-index';
export type { LexHit, LexSearchResult } from './lex-index';
