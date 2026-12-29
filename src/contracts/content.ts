/**
 * Content pack schemas.
 *
 * Two kinds of content ship with the app, both as static JSON under public/packs/<lang>/:
 *
 *  1. GENERATED packs (scripts/packs) — lexicon, dictionary shards, form index. Built from
 *     openly licensed data (Wiktionary via kaikki.org, CC-CEDICT, OpenSubtitles frequency lists).
 *  2. AUTHORED packs (content/<lang>/*.json) — grammar reference, script & sound units, task
 *     scenarios, culture notes, slang store, chunks, checkpoint material, image manifest.
 *
 * The runtime tutor may only TEACH grammar explanations, slang and cultural claims that come
 * from these packs. It never invents them. (See docs/PLAN.md, product rules 11 and 14.)
 *
 * Every schema here is the single source of truth: `pnpm validate:content` checks all authored
 * files against them, and the TypeScript types are inferred from them.
 */
import { z } from 'zod';
import { CEFR_LEVELS, LANG_CODES } from './languages';

export const zLang = z.enum(LANG_CODES);
export const zCefr = z.enum(CEFR_LEVELS);

/** Calendar date, YYYY-MM-DD. */
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
export const zUrl = z.string().url();

/**
 * Stable item identifiers. These are stored in the learner's event log forever, so they must
 * never be renamed once shipped.
 *
 *   lex:<lang>:<lemma>|<pos>      a word              lex:es:comer|verb
 *   gram:<lang>:<slug>            a grammar point     gram:es:ser-vs-estar
 *   script:<lang>:<slug>          a script unit       script:hi:ka
 *   sound:<lang>:<slug>           a sound contrast    sound:zh:tone2-vs-tone3
 *   chunk:<lang>:<slug>           a formulaic phrase  chunk:es:mucho-gusto
 *   task:<lang>:<slug>            a task scenario     task:es:order-coffee
 *   cult:<lang>:<slug>            a culture note      cult:es:sobremesa
 *   slang:<lang>:<slug>           a slang entry       slang:es:que-padre
 *   img:<lang>:<slug>             an image            img:es:mercado-coyoacan
 */
const slug = '[a-z0-9]+(?:-[a-z0-9]+)*';
const idOf = (kind: string) => z.string().regex(new RegExp(`^${kind}:(${LANG_CODES.join('|')}):${slug}$`));
export const zGrammarId = idOf('gram');
export const zScriptId = idOf('script');
export const zSoundId = idOf('sound');
export const zChunkId = idOf('chunk');
export const zTaskId = idOf('task');
export const zCultureId = idOf('cult');
export const zSlangId = idOf('slang');
export const zImageId = idOf('img');
/** Lexical ids keep the lemma verbatim (any script), so they are validated loosely. */
export const zLexId = z.string().regex(new RegExp(`^lex:(${LANG_CODES.join('|')}):.+\\|[a-z]+$`));

export const POS = [
  'noun', 'verb', 'adj', 'adv', 'pron', 'det', 'prep', 'conj', 'num', 'part', 'intj', 'classifier',
  'phrase', 'name', 'other',
] as const;
export const zPos = z.enum(POS);
export type Pos = z.infer<typeof zPos>;

/** Register / variety labels shown to the learner next to an item. */
export const REGISTERS = ['formal', 'neutral', 'informal', 'colloquial', 'slang', 'internet', 'vulgar'] as const;
export const zRegister = z.enum(REGISTERS);
export type Register = z.infer<typeof zRegister>;

/**
 * A target-language string with its supports. `rom` is REQUIRED by convention for zh (pinyin
 * with tone marks), hi, bn and ar (ar: romanisation of the fully vowelled form); omit for
 * es/fr/pt. `variety` labels Arabic items: 'msa' or 'egy'.
 */
export const zText = z.object({
  text: z.string().min(1),
  rom: z.string().min(1).optional(),
  en: z.string().min(1),
  variety: z.string().optional(),
});
export type Text = z.infer<typeof zText>;

/* ───────────────────────────── generated packs ───────────────────────────── */

export const zLexExample = z.object({
  text: z.string(),
  rom: z.string().optional(),
  en: z.string(),
  source: z.enum(['tatoeba', 'wiktionary', 'authored']),
});
export type LexExample = z.infer<typeof zLexExample>;

export const zLexEntry = z.object({
  id: zLexId,
  lemma: z.string().min(1),
  pos: zPos,
  /** 1-based frequency rank among lemmas of this language (spoken/subtitle frequency). */
  rank: z.number().int().positive(),
  /** Difficulty on the engine's ability scale (0 … 6+), derived from rank. */
  b: z.number(),
  /** English glosses, most common first (max 4, each short). */
  glosses: z.array(z.string().min(1)).min(1).max(4),
  rom: z.string().optional(),
  ipa: z.string().optional(),
  gender: z.enum(['m', 'f', 'n', 'c', 'mf']).optional(),
  /** Mandarin measure word, Bengali classifier, etc. */
  classifier: z.string().optional(),
  /** Inflected / variant surface forms that should lemmatise to this entry. */
  forms: z.array(z.string()).optional(),
  examples: z.array(zLexExample).max(3).optional(),
  /** A single emoji that depicts the meaning, for concrete imageable words only. */
  emoji: z.string().optional(),
  imageId: zImageId.optional(),
  /** e.g. 'colloquial', 'formal', 'msa', 'egy', 'cognate'. */
  tags: z.array(z.string()).optional(),
});
export type LexEntry = z.infer<typeof zLexEntry>;

export const zPackSource = z.object({
  name: z.string(),
  url: zUrl,
  license: z.string(),
  retrieved: zDate,
});
export type PackSource = z.infer<typeof zPackSource>;

/** public/packs/<lang>/lexicon.json — the frequency-ordered core vocabulary (top ~5,000 lemmas). */
/** Licence of a generated pack as a whole (CC BY-SA 4.0), with the attribution line to show. */
const packLicence = {
  license: z.string().optional(),
  licenseUrl: zUrl.optional(),
  attribution: z.string().optional(),
};

export const zLexiconPack = z.object({
  lang: zLang,
  version: z.string(),
  generatedAt: z.string(),
  sources: z.array(zPackSource),
  entries: z.array(zLexEntry),
  /**
   * For surface forms that belong to more than one lexicon entry: `dictKey(form)` → entry ids,
   * most frequent reading first (es "sé" → saber, ser).
   */
  readings: z.record(z.string(), z.array(zLexId)).optional(),
  ...packLicence,
});
export type LexiconPack = z.infer<typeof zLexiconPack>;

/** One sense group in the wider lookup dictionary (lazy-loaded shards). */
export const zDictEntry = z.object({
  headword: z.string(),
  pos: zPos,
  glosses: z.array(z.string()).min(1),
  rom: z.string().optional(),
  ipa: z.string().optional(),
  gender: z.string().optional(),
  /** If this headword is an inflected form, the lemma it belongs to. */
  formOf: z.string().optional(),
  rank: z.number().int().positive().optional(),
  tags: z.array(z.string()).optional(),
});
export type DictEntry = z.infer<typeof zDictEntry>;

/** public/packs/<lang>/dict/<shard>.json — headword → entries. Sharding scheme lives in the manifest. */
export const zDictShard = z.record(z.string(), z.array(zDictEntry));
export type DictShard = z.infer<typeof zDictShard>;

/** public/packs/<lang>/manifest.json — what exists for a language and how to find it. */
export const zPackManifest = z.object({
  lang: zLang,
  version: z.string(),
  generatedAt: z.string(),
  lexicon: z.object({ file: z.string(), entries: z.number().int() }),
  dict: z.object({
    /** Number of shards; a headword lives in shard `fnv1a32(normalised headword) % shards`. */
    shards: z.number().int().positive(),
    dir: z.string(),
    entries: z.number().int(),
  }),
  /**
   * Optional English → target reverse index over the whole dictionary: shard files map an
   * `englishKey` word to the best entries (by frequency) whose glosses contain it. A key lives
   * in shard `fnv1a32(key) % shards`.
   */
  enIndex: z.object({ shards: z.number().int().positive(), dir: z.string(), keys: z.number().int() }).optional(),
  authored: z.record(z.string(), z.string()),
  sources: z.array(zPackSource),
  ...packLicence,
});
export type PackManifest = z.infer<typeof zPackManifest>;

/* ───────────────────────────── authored packs ────────────────────────────── */

/** content/<lang>/grammar.json */
export const zGrammarPoint = z.object({
  id: zGrammarId,
  title: z.string(),
  cefr: zCefr,
  /** One or two plain-English sentences: what it is and when to use it. */
  summary: z.string().max(320),
  /** Short markdown explanation in English (≤ 120 words). No tables wider than 3 columns. */
  explanation: z.string(),
  examples: z.array(zText).min(3).max(8),
  /** Typical English-speaker mistakes with the fix; drives the tutor's corrective prompts. */
  commonErrors: z
    .array(z.object({ wrong: z.string(), right: z.string(), note: z.string() }))
    .max(5)
    .default([]),
  /** Other grammar ids that should be met first. */
  prerequisites: z.array(zGrammarId).default([]),
  /** Surface cues that suggest this point is in play (used to match learner errors to points). */
  cues: z.array(z.string()).default([]),
  /** Ready-made cloze items: `text` contains exactly one "____" gap. */
  drills: z
    .array(z.object({ text: z.string(), rom: z.string().optional(), answer: z.string(), en: z.string() }))
    .max(8)
    .default([]),
  variety: z.string().optional(),
});
export type GrammarPoint = z.infer<typeof zGrammarPoint>;

/** content/<lang>/script.json — letters, signs, characters, tones; taught in `order`. */
export const SCRIPT_UNIT_KINDS = [
  'letter', 'vowel', 'vowel-sign', 'consonant', 'conjunct', 'diacritic', 'tone', 'initial', 'final',
  'character', 'component', 'numeral', 'spelling-rule',
] as const;
export const zScriptUnit = z.object({
  id: zScriptId,
  symbol: z.string().min(1),
  kind: z.enum(SCRIPT_UNIT_KINDS),
  /** Romanisation / how it is read. */
  rom: z.string(),
  ipa: z.string().optional(),
  /** Conventional name of the symbol, if any. */
  name: z.string().optional(),
  /** Teaching order (1 = first). Group related symbols by giving them adjacent numbers. */
  order: z.number().int().positive(),
  /** A lesson-sized group label, e.g. "Vowels 1" — purely for sequencing, never shown as a chapter. */
  group: z.string(),
  /** Arabic positional forms, where relevant. */
  forms: z
    .object({ isolated: z.string(), initial: z.string(), medial: z.string(), final: z.string() })
    .optional(),
  /** For Han characters: component breakdown, e.g. ["女", "子"]. */
  components: z.array(z.string()).optional(),
  examples: z.array(zText).min(1).max(4),
  /** Symbols easily confused with this one (by symbol, not id). */
  confusables: z.array(z.string()).default([]),
  /** A short English note: how to say it, a memory hook, or a rule. */
  note: z.string().optional(),
});
export type ScriptUnit = z.infer<typeof zScriptUnit>;

/** content/<lang>/sounds.json — hard perceptual contrasts for English speakers (HVPT drills). */
export const zSoundContrast = z.object({
  id: zSoundId,
  title: z.string(),
  /** Plain-English description of the difference and how to produce it. */
  tip: z.string(),
  order: z.number().int().positive(),
  /** Minimal (or near-minimal) pairs. Each side must be a real word. */
  pairs: z.array(z.object({ a: zText, b: zText })).min(4).max(12),
});
export type SoundContrast = z.infer<typeof zSoundContrast>;

/** content/<lang>/chunks.json — formulaic phrases for early output and politeness routines. */
export const zChunk = z.object({
  id: zChunkId,
  text: z.string(),
  rom: z.string().optional(),
  en: z.string(),
  /** Literal gloss when the idiomatic meaning hides the structure. */
  literal: z.string().optional(),
  cefr: zCefr,
  register: zRegister,
  /** What it is for, e.g. "greeting", "apologising", "buying time". */
  function: z.string(),
  variety: z.string().optional(),
  /** A cultural usage note, if the phrase has one (who says it to whom, when). */
  note: z.string().optional(),
});
export type Chunk = z.infer<typeof zChunk>;

/** content/<lang>/tasks.json — communicative tasks with a real-world (non-linguistic) goal. */
export const zTaskScenario = z.object({
  id: zTaskId,
  /** English title, e.g. "Order street food". */
  title: z.string(),
  cefr: zCefr,
  /** CEFR-style can-do statement, first person: "I can order food and say what I want". */
  canDo: z.string(),
  /** Where this happens — a real, specific place in a country where the language is spoken. */
  setting: z.object({
    country: z.string().length(2),
    place: z.string(),
    /** One or two sentences that set the scene, in English. */
    scene: z.string(),
  }),
  learnerRole: z.string(),
  tutorRole: z.string(),
  /** The outcome the learner must achieve (never "practise X"). */
  goal: z.string(),
  /** Observable checks the tutor uses to decide the task is done. */
  successCriteria: z.array(z.string()).min(1).max(4),
  /** Hidden facts the tutor character knows (prices, times, constraints) — creates an information gap. */
  tutorFacts: z.array(z.string()).default([]),
  usefulChunks: z.array(zText).max(8).default([]),
  targetGrammar: z.array(zGrammarId).default([]),
  register: zRegister,
  /** Cultural behaviour the tutor character should model (e.g. bargaining etiquette). */
  cultureNote: z.string().optional(),
  imageId: zImageId.optional(),
  variety: z.string().optional(),
  /**
   * What kind of conversation this is (absent = 'situation').
   *  - situation: something to get done in a place (order, book, complain, find the way).
   *  - personal: talking about your own life with someone — your work, a trip, your weekend,
   *    a plan. It never runs out, because what the learner has to say is different each time.
   *  - discussion: exchanging and defending opinions on a topic.
   */
  kind: z.enum(['situation', 'personal', 'discussion']).optional(),
  /**
   * Ways to replay this task so that it stays fresh: each is a twist on the same scenario — a
   * complication, a different constraint, a new angle on the topic. When a task comes round
   * again the engine serves a variation the learner has not had. Getting to a conversational
   * level takes hundreds of conversations; variations are what keep forty scenarios from
   * turning into forty scripts learned by heart.
   */
  variations: z
    .array(
      z.object({
        /** Unique within the task, lowercase slug, permanent. */
        id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
        /** One or two sentences in English: what is different this time. */
        twist: z.string().min(10),
        /** Facts for the tutor character: they lead the task's own unless `factsReplace` is set. */
        tutorFacts: z.array(z.string()).optional(),
        /**
         * True when `tutorFacts` are the whole truth for this replay: the task's own facts are
         * dropped. Set it whenever one of the task's facts contradicts the twist.
         */
        factsReplace: z.boolean().optional(),
        /** Who the tutor plays this time, when the twist changes the other person. */
        tutorRole: z.string().optional(),
        /** Who the learner is this time, when the twist makes the task's own description untrue. */
        learnerRole: z.string().optional(),
        /** The outcome to reach this time, when the twist changes it. */
        goal: z.string().optional(),
        /**
         * The steps of this replay's goal: things the LEARNER does that an observer could tick
         * from the transcript. A variation that sets its own `goal` should set these too —
         * without them the steps are cut mechanically out of the goal sentence.
         */
        successCriteria: z.array(z.string()).min(1).max(4).optional(),
        usefulChunks: z.array(zText).max(6).optional(),
      }),
    )
    .max(10)
    .optional(),
});
export type TaskScenario = z.infer<typeof zTaskScenario>;
export type TaskVariation = NonNullable<TaskScenario['variations']>[number];

/** content/<lang>/culture.json — facts, customs, geography, references; the *content* of input texts. */
export const CULTURE_KINDS = [
  'custom', 'etiquette', 'food', 'festival', 'geography', 'history', 'language-fact', 'people',
  'media', 'reference', 'daily-life', 'music', 'sport', 'place',
] as const;
export const zCultureNote = z.object({
  id: zCultureId,
  kind: z.enum(CULTURE_KINDS),
  title: z.string(),
  /** 2–4 sentences in English. Must be factual and sourced. */
  en: z.string().min(40),
  /** Where this applies. Cultural content is never generic: name the country. */
  region: z.object({ country: z.string().length(2), place: z.string().optional() }),
  /** Lowest level at which this is used as reading/listening material. */
  minCefr: zCefr,
  keyTerms: z.array(zText).min(1).max(6),
  imageId: zImageId.optional(),
  /** At least one reliable source URL per note. */
  sources: z.array(zUrl).min(1),
  asOf: zDate,
});
export type CultureNote = z.infer<typeof zCultureNote>;

/**
 * content/<lang>/slang.json — the vetted slang / new-words store. The tutor may only teach
 * slang from this file, and always shows "as of <date>".
 */
export const zSlangEntry = z.object({
  id: zSlangId,
  term: z.string(),
  rom: z.string().optional(),
  /** What it means, in English. */
  meaning: z.string(),
  literal: z.string().optional(),
  register: z.enum(['colloquial', 'slang', 'internet', 'vulgar']),
  /** 0 harmless · 1 cheeky · 2 rude in polite company · 3 offensive (never taught productively). */
  offensiveness: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  /** ISO country codes (or 'online') where it is current. */
  regions: z.array(z.string()).min(1),
  /** Who uses it and when; when NOT to use it. */
  usage: z.string(),
  example: zText,
  /** Year or date it became current, if known. */
  firstSeen: z.string().optional(),
  /** Where it comes from (a meme, a show, a song…) — explained for an outsider. */
  origin: z.string().optional(),
  /** Two independent sources minimum. */
  sources: z.array(zUrl).min(2),
  asOf: zDate,
  /** After this date the entry is hidden until re-verified. */
  reviewBy: zDate,
  minCefr: zCefr,
});
export type SlangEntry = z.infer<typeof zSlangEntry>;

/** content/<lang>/checkpoint.json — material for the periodic 3-minute calibration check. */
export const zCheckpointPack = z.object({
  /** Plausible non-words that follow the language's spelling rules (for the yes/no vocabulary test). */
  pseudowords: z.array(z.string()).min(40),
  /** Sentences for elicited imitation, graded by length and level. */
  imitation: z
    .array(z.object({ text: z.string(), rom: z.string().optional(), en: z.string(), cefr: zCefr }))
    .min(24),
  /** Open speaking / writing prompts (in English), one or more per level. */
  prompts: z.array(z.object({ cefr: zCefr, en: z.string() })).min(6),
});
export type CheckpointPack = z.infer<typeof zCheckpointPack>;

/**
 * content/<lang>/images.json — every image the app shows, with provenance. An image may only be
 * attached to content whose country matches `country` (enforced by validate-content).
 */
export const IMAGE_LICENSES = ['CC0', 'Public domain', 'CC BY 2.0', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 2.0', 'CC BY-SA 2.5', 'CC BY-SA 3.0', 'CC BY-SA 4.0'] as const;
export const zImageAsset = z.object({
  id: zImageId,
  /** Path under public/, e.g. "media/es/mercado-coyoacan.webp". */
  file: z.string().regex(/^media\/[a-z]{2}\/[a-z0-9-]+\.webp$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** Accessible description in English of what is visible. */
  alt: z.string().min(10),
  /** Short caption naming the place, e.g. "Mercado de Coyoacán, Mexico City". */
  caption: z.string(),
  country: z.string().length(2),
  place: z.string(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  /** The Wikimedia Commons file page. */
  sourceUrl: zUrl,
  author: z.string(),
  license: z.enum(IMAGE_LICENSES),
  licenseUrl: zUrl.optional(),
  /** Date a reviewer looked at the image and confirmed it shows what the caption claims. */
  verifiedAt: zDate,
  /** How the location claim was verified. */
  verifiedBy: z.enum(['coordinates', 'category', 'description', 'visual']).array().min(1),
  /** Free tags for matching to vocabulary and topics, e.g. ["market", "fruit", "street"]. */
  depicts: z.array(z.string()).min(1),
});
export type ImageAsset = z.infer<typeof zImageAsset>;

/**
 * public/audio/<lang>/manifest.json — pre-recorded audio for the FIXED content (sound pairs,
 * script units and their example words, set phrases, checkpoint sentences). Stories and
 * conversations are spoken by the device or the learner's provider; these clips guarantee
 * that the audio-first drills work on every device and in more than one voice.
 */
export const zAudioManifest = z.object({
  lang: zLang,
  version: z.string(),
  generatedAt: z.string(),
  /** How the audio was made and under what terms it is distributed. */
  source: z.object({ provider: z.string(), model: z.string(), license: z.string(), note: z.string().optional() }),
  /** Recorded voices; a clip's file list is index-aligned with this array. */
  voices: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      gender: z.string().optional(),
      accent: z.string().optional(),
      /** Variety this voice is used for, where the language has more than one (ar: msa / egy). */
      variety: z.string().optional(),
    }),
  ),
  /**
   * `audioKey(text)` → one file name per voice (null where that voice did not record it).
   * A clip is listed only if it passed the recorder's checks.
   */
  clips: z.record(z.string(), z.array(z.string().nullable())),
  /** Counts for the report and the About screen. */
  stats: z.object({ clips: z.number().int(), files: z.number().int(), bytes: z.number().int(), characters: z.number().int() }).optional(),
});
export type AudioManifest = z.infer<typeof zAudioManifest>;

export const AUTHORED_FILES = {
  grammar: z.array(zGrammarPoint),
  script: z.array(zScriptUnit),
  sounds: z.array(zSoundContrast),
  chunks: z.array(zChunk),
  tasks: z.array(zTaskScenario),
  culture: z.array(zCultureNote),
  slang: z.array(zSlangEntry),
  checkpoint: zCheckpointPack,
  images: z.array(zImageAsset),
} as const;
export type AuthoredFileName = keyof typeof AUTHORED_FILES;

/**
 * How the app reads content at runtime. Implemented in src/content (fetch + cache); tests use
 * an in-memory implementation.
 */
export interface ContentRepo {
  lexicon(lang: z.infer<typeof zLang>): Promise<LexEntry[]>;
  grammar(lang: z.infer<typeof zLang>): Promise<GrammarPoint[]>;
  script(lang: z.infer<typeof zLang>): Promise<ScriptUnit[]>;
  sounds(lang: z.infer<typeof zLang>): Promise<SoundContrast[]>;
  chunks(lang: z.infer<typeof zLang>): Promise<Chunk[]>;
  tasks(lang: z.infer<typeof zLang>): Promise<TaskScenario[]>;
  culture(lang: z.infer<typeof zLang>): Promise<CultureNote[]>;
  /** Slang entries that are still within their review-by date. */
  slang(lang: z.infer<typeof zLang>): Promise<SlangEntry[]>;
  checkpoint(lang: z.infer<typeof zLang>): Promise<CheckpointPack>;
  images(lang: z.infer<typeof zLang>): Promise<ImageAsset[]>;
  /** Wider dictionary lookup of a surface form (lemmatises via form-of data). */
  lookup(lang: z.infer<typeof zLang>, form: string): Promise<DictEntry[]>;
  /** Prefix / fuzzy search for the dictionary screen. English queries search glosses. */
  search(lang: z.infer<typeof zLang>, query: string, limit?: number): Promise<DictEntry[]>;
  /** The pack manifest (sources and licences, for the attribution screen); null if unavailable. */
  manifest?(lang: z.infer<typeof zLang>): Promise<PackManifest | null>;
}
