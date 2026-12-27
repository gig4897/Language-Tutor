/**
 * Read-through cache and indexes over the content packs. Everything the tutor teaches about
 * grammar, slang and culture comes out of here (product rules 11 and 14) — never from the model.
 */
import { dictKey, LANGUAGES, rankToB } from '@/contracts';
import type {
  CheckpointPack,
  Chunk,
  ContentRepo,
  CultureNote,
  DictEntry,
  GrammarPoint,
  ImageAsset,
  LangCode,
  LexEntry,
  ScriptUnit,
  SlangEntry,
  SoundContrast,
  TaskScenario,
} from '@/contracts';

export interface LexIndex {
  entries: LexEntry[];
  byId: Map<string, LexEntry>;
  /** Normalised lemma or listed form → entries, best (most frequent) first. */
  byForm: Map<string, LexEntry[]>;
}

/** Difficulty assumed for a word that is in neither the lexicon nor the learner's captures. */
export const OFF_LIST_RANK = 9000;

export function lexId(lang: LangCode, lemma: string, pos: string): string {
  return `lex:${lang}:${lemma}|${pos}`;
}

export class Packs {
  private lex = new Map<LangCode, Promise<LexIndex>>();
  private memo = new Map<string, Promise<unknown>>();
  private dict = new Map<string, Promise<DictEntry[]>>();

  constructor(private readonly content: ContentRepo) {}

  lexicon(lang: LangCode): Promise<LexIndex> {
    let p = this.lex.get(lang);
    if (!p) {
      p = this.content.lexicon(lang).then((entries) => buildLexIndex(lang, entries));
      p.catch(() => this.lex.delete(lang));
      this.lex.set(lang, p);
    }
    return p;
  }

  private once<T>(key: string, load: () => Promise<T>, empty: T): Promise<T> {
    let p = this.memo.get(key) as Promise<T> | undefined;
    if (!p) {
      // A missing authored pack must not break activities that do not need it.
      p = load().catch(() => {
        this.memo.delete(key);
        return empty;
      });
      this.memo.set(key, p);
    }
    return p;
  }

  grammar(lang: LangCode): Promise<GrammarPoint[]> {
    return this.once(`grammar:${lang}`, () => this.content.grammar(lang), []);
  }
  script(lang: LangCode): Promise<ScriptUnit[]> {
    return this.once(`script:${lang}`, () => this.content.script(lang), []);
  }
  sounds(lang: LangCode): Promise<SoundContrast[]> {
    return this.once(`sounds:${lang}`, () => this.content.sounds(lang), []);
  }
  chunks(lang: LangCode): Promise<Chunk[]> {
    return this.once(`chunks:${lang}`, () => this.content.chunks(lang), []);
  }
  tasks(lang: LangCode): Promise<TaskScenario[]> {
    return this.once(`tasks:${lang}`, () => this.content.tasks(lang), []);
  }
  culture(lang: LangCode): Promise<CultureNote[]> {
    return this.once(`culture:${lang}`, () => this.content.culture(lang), []);
  }
  slang(lang: LangCode): Promise<SlangEntry[]> {
    return this.once(`slang:${lang}`, () => this.content.slang(lang), []);
  }
  images(lang: LangCode): Promise<ImageAsset[]> {
    return this.once(`images:${lang}`, () => this.content.images(lang), []);
  }
  checkpoint(lang: LangCode): Promise<CheckpointPack | null> {
    return this.once<CheckpointPack | null>(
      `checkpoint:${lang}`,
      () => this.content.checkpoint(lang),
      null,
    );
  }

  /** Wider dictionary lookup, cached per normalised form. Never throws. */
  lookup(lang: LangCode, form: string): Promise<DictEntry[]> {
    const key = `${lang}:${dictKey(lang, form)}`;
    let p = this.dict.get(key);
    if (!p) {
      p = this.content.lookup(lang, form).catch(() => []);
      this.dict.set(key, p);
      if (this.dict.size > 4000) this.dict.delete(this.dict.keys().next().value as string);
    }
    return p;
  }

  /**
   * An image may only illustrate content from the same country (rule 14). `country` is the
   * country of the content; pass null for country-less vocabulary, which may use any image from
   * the language's own culture area.
   */
  async image(
    lang: LangCode,
    imageId: string | undefined,
    country: string | null,
  ): Promise<ImageAsset | undefined> {
    if (!imageId) return undefined;
    const image = (await this.images(lang)).find((i) => i.id === imageId);
    if (!image) return undefined;
    if (country) return image.country.toUpperCase() === country.toUpperCase() ? image : undefined;
    return LANGUAGES[lang].cultureCountries.includes(image.country.toUpperCase())
      ? image
      : undefined;
  }
}

function buildLexIndex(lang: LangCode, entries: LexEntry[]): LexIndex {
  const byId = new Map<string, LexEntry>();
  const byForm = new Map<string, LexEntry[]>();
  const add = (form: string, entry: LexEntry) => {
    const key = dictKey(lang, form);
    if (!key) return;
    const list = byForm.get(key);
    if (!list) byForm.set(key, [entry]);
    else if (!list.includes(entry)) list.push(entry);
  };
  const sorted = entries.slice().sort((a, b) => a.rank - b.rank);
  for (const entry of sorted) {
    byId.set(entry.id, entry);
    add(entry.lemma, entry);
  }
  // Listed forms come after lemmas so an exact lemma match always wins.
  for (const entry of sorted) for (const form of entry.forms ?? []) add(form, entry);
  return { entries: sorted, byId, byForm };
}

/** Best single-line gloss for a lexicon entry. */
export function glossOf(entry: Pick<LexEntry, 'glosses'> | undefined): string | undefined {
  return entry?.glosses[0];
}

export function bOfDict(entry: DictEntry): number {
  return rankToB(entry.rank ?? OFF_LIST_RANK);
}
