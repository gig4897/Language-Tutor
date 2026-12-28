/**
 * Per-language source configuration for the pack builder.
 *
 * Every source here was checked on 2026-12-27 to be free for commercial use with attribution
 * (see public/packs/ATTRIBUTION.md, which is generated from this file). Sources that were
 * considered and rejected are listed at the bottom with the reason.
 */
import { join } from 'node:path';
import type { PackSource } from '../../../src/contracts/content';
import type { LangCode } from '../../../src/contracts/languages';

export const USER_AGENT = 'LanguageTutorPackBuilder/0.1';
export const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');
export const CACHE_DIR = join(REPO_ROOT, '.cache', 'packs');
export const OUT_DIR = join(REPO_ROOT, 'public', 'packs');
export const CONTENT_DIR = join(REPO_ROOT, 'content');

/** Date the raw files in .cache were fetched; stamped into manifests when a download happens. */
export const DEFAULT_RETRIEVED = '2026-12-27';

export interface Download {
  /** Path relative to CACHE_DIR. */
  file: string;
  url: string;
  /** Fetch only this byte range (used to sample very large corpora). */
  range?: { start: number; length: number };
}

export interface FreqSource {
  kind: 'wordlist' | 'corpus';
  /** Short label used in logs and in the blend description. */
  label: string;
  files: Download[];
  /** Weight in the log-linear blend when a language has more than one source. */
  weight: number;
}

export interface LangConfig {
  lang: LangCode;
  /** Wiktionary (kaikki.org) per-language extracts: the first is the main variety. */
  kaikki: Array<{ name: string; variety?: string; download: Download }>;
  freq: FreqSource[];
  /** Tatoeba ISO 639-3 code. */
  tatoeba: string;
  /** A frequency-list token must match this entirely to be considered a word of the language. */
  token: RegExp;
  /** Region labels on Wiktionary senses that are the taught variety (never demoted). */
  preferRegions: string[];
  /**
   * Wiktionary has a page for (nearly) every inflected form of this language. When a form's own
   * page names its lemma, lemmas that merely list the spelling in a table are ignored for it.
   */
  formPages: boolean;
  /**
   * Where the word that marks a noun stands: 'before' it (determiners and prepositions: es, fr,
   * pt) or 'after' it (postpositions: hi). Used to split noun/verb homographs by sentence context.
   */
  nounContext?: 'before' | 'after';
  /** Tag added to every lexicon entry (Arabic: 'msa'). */
  varietyTag?: string;
  /** Smallest summed lemma count (per million tokens of the blend) that earns a lexicon slot. */
  minPerMillion: number;
  sources: PackSource[];
  /** How frequency was derived, for the manifest / attribution text. */
  freqNote: string;
}

const kaikki = (name: string): Download => {
  const compact = name.replace(/ /g, '');
  return {
    file: `kaikki/kaikki.org-dictionary-${compact}.jsonl.gz`,
    url: `https://kaikki.org/dictionary/${encodeURIComponent(name)}/kaikki.org-dictionary-${compact}.jsonl.gz`,
  };
};

const subtitles = (code: string): FreqSource => ({
  kind: 'wordlist',
  label: `OpenSubtitles2018 (${code})`,
  weight: 1,
  files: [
    {
      file: `freq/${code}_full.txt`,
      url: `https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/${code}/${code}_full.txt`,
    },
  ],
});

/** IndicCorp v2 files are 16–27 GB; we read eight evenly spaced 32 MiB slices (≈ 256 MiB). */
const INDICCORP_SLICES = 8;
const INDICCORP_SLICE_BYTES = 32 * 1024 * 1024;
const indicCorp = (lang: 'hi' | 'bn', remote: string, size: number): FreqSource => ({
  kind: 'corpus',
  label: 'IndicCorp v2 sample',
  weight: 1,
  files: Array.from({ length: INDICCORP_SLICES }, (_, k) => ({
    file: `indiccorp/${lang}.s${k}.txt`,
    url: `https://huggingface.co/datasets/ai4bharat/IndicCorpV2/resolve/main/data/${remote}`,
    range: {
      start: Math.floor((size * (2 * k + 1)) / (2 * INDICCORP_SLICES)),
      length: INDICCORP_SLICE_BYTES,
    },
  })),
});

const tatoeba = (code: string): Download[] => [
  { file: `tatoeba/${code}_sentences.tsv.bz2`, url: `https://downloads.tatoeba.org/exports/per_language/${code}/${code}_sentences.tsv.bz2` },
  { file: `tatoeba/${code}-eng_links.tsv.bz2`, url: `https://downloads.tatoeba.org/exports/per_language/${code}/${code}-eng_links.tsv.bz2` },
];
export const TATOEBA_ENG: Download = {
  file: 'tatoeba/eng_sentences.tsv.bz2',
  url: 'https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2',
};
export const tatoebaDownloads = (code: string): Download[] => [...tatoeba(code), TATOEBA_ENG];

export const CEDICT: Download = {
  file: 'cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz',
  url: 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz',
};
export const CLDR_ANNOTATIONS: Download = {
  file: 'cldr/annotations-en.json',
  url: 'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-annotations-full/annotations/en/annotations.json',
};
export const EMOJI_TEST: Download = {
  file: 'cldr/emoji-test.txt',
  url: 'https://unicode.org/Public/emoji/latest/emoji-test.txt',
};

/* ───────────────────────────── licences ───────────────────────────── */

const src = (name: string, url: string, license: string): PackSource => ({ name, url, license, retrieved: DEFAULT_RETRIEVED });

const WIKTIONARY = (langName: string) =>
  src(
    `English Wiktionary (${langName} entries), extracted by wiktextract / kaikki.org`,
    `https://kaikki.org/dictionary/${encodeURIComponent(langName)}/index.html`,
    'CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary)',
  );
const OPENSUBS = (code: string) =>
  src(
    `FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (${code})`,
    `https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/${code}`,
    'CC BY-SA 4.0',
  );
const TATOEBA = (code: string) =>
  src(
    `Tatoeba sentences and English translations (${code})`,
    'https://tatoeba.org/en/downloads',
    'CC BY 2.0 FR (part of the corpus is also CC0 1.0)',
  );
const INDICCORP = src(
  'AI4Bharat IndicCorp v2 (a 256 MiB sample: eight evenly spaced 32 MiB slices)',
  'https://huggingface.co/datasets/ai4bharat/IndicCorpV2',
  'CC0 1.0',
);
const CEDICT_SRC = src('CC-CEDICT, published by MDBG', 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict', 'CC BY-SA 4.0');
const CLDR_SRC = src(
  'Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)',
  'https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full',
  'Unicode License v3',
);

const LATIN = /^[a-zà-öø-ÿœšžæ]+(?:['-][a-zà-öø-ÿœšžæ]+)*'?$/;

export const LANG_CONFIG: Record<LangCode, LangConfig> = {
  zh: {
    lang: 'zh',
    formPages: false,
    kaikki: [{ name: 'Chinese', download: kaikki('Chinese') }],
    freq: [subtitles('zh_cn')],
    tatoeba: 'cmn',
    token: /^[\u3400-\u4dbf\u4e00-\u9fff]+$/,
    preferRegions: ['Mainland-China', 'Mandarin'],
    minPerMillion: 0.6,
    sources: [CEDICT_SRC, WIKTIONARY('Chinese'), OPENSUBS('zh_cn'), TATOEBA('cmn'), CLDR_SRC],
    freqNote: 'Word counts from Simplified-Chinese OpenSubtitles2018 (already word-segmented); a word is its own lemma.',
  },
  hi: {
    lang: 'hi',
    formPages: false,
    nounContext: 'after',
    kaikki: [{ name: 'Hindi', download: kaikki('Hindi') }],
    freq: [{ ...subtitles('hi'), weight: 0.6 }, { ...indicCorp('hi', 'hi-1.txt', 26661096882), weight: 0.4 }],
    tatoeba: 'hin',
    token: /^[\u0900-\u0963\u0971-\u097f]+$/, // letters and signs; no danda, no digits
    preferRegions: ['India', 'Delhi', 'Hindi'],
    minPerMillion: 1.5,
    sources: [WIKTIONARY('Hindi'), OPENSUBS('hi'), INDICCORP, TATOEBA('hin'), CLDR_SRC],
    freqNote:
      'Hindi subtitles are thin (0.74 M tokens), so frequency is a 60/40 log-linear blend of OpenSubtitles2018 (spoken register) and a 256 MiB sample of IndicCorp v2 (news and web text, CC0). Forms written without the nuqta or with anusvara for candrabindu are matched to the full spelling.',
  },
  es: {
    lang: 'es',
    formPages: true,
    nounContext: 'before',
    kaikki: [{ name: 'Spanish', download: kaikki('Spanish') }],
    freq: [subtitles('es')],
    tatoeba: 'spa',
    token: LATIN,
    preferRegions: ['Latin-America', 'Mexico', 'Americas'],
    minPerMillion: 0.6,
    sources: [WIKTIONARY('Spanish'), OPENSUBS('es'), TATOEBA('spa'), CLDR_SRC],
    freqNote: 'Surface counts from OpenSubtitles2018, mapped to lemmas with Wiktionary form-of data.',
  },
  ar: {
    lang: 'ar',
    formPages: false,
    kaikki: [
      { name: 'Arabic', variety: 'msa', download: kaikki('Arabic') },
      { name: 'Egyptian Arabic', variety: 'egy', download: kaikki('Egyptian Arabic') },
    ],
    freq: [subtitles('ar')],
    tatoeba: 'ara',
    token: /^[\u0621-\u063a\u0641-\u064a\u064b-\u0652\u0670\u0671]+$/,
    preferRegions: ['Modern', 'Standard', 'Arabic', 'MSA'],
    varietyTag: 'msa',
    minPerMillion: 0.8,
    sources: [WIKTIONARY('Arabic'), WIKTIONARY('Egyptian Arabic'), OPENSUBS('ar'), TATOEBA('ara'), CLDR_SRC],
    freqNote:
      'Surface counts from OpenSubtitles2018 (Arabic subtitles are written in Modern Standard Arabic), matched without vowel marks; attached clitics (wa-, fa-, bi-, li-, al-, pronoun suffixes) are stripped when the remainder is a known form.',
  },
  fr: {
    lang: 'fr',
    formPages: true,
    nounContext: 'before',
    kaikki: [{ name: 'French', download: kaikki('French') }],
    freq: [subtitles('fr')],
    tatoeba: 'fra',
    token: LATIN,
    preferRegions: ['France', 'Europe'],
    minPerMillion: 0.6,
    sources: [WIKTIONARY('French'), OPENSUBS('fr'), TATOEBA('fra'), CLDR_SRC],
    freqNote: 'Surface counts from OpenSubtitles2018, mapped to lemmas with Wiktionary form-of data.',
  },
  bn: {
    lang: 'bn',
    formPages: false,
    kaikki: [{ name: 'Bengali', download: kaikki('Bengali') }],
    freq: [subtitles('bn'), indicCorp('bn', 'bn.txt', 15992871652)],
    tatoeba: 'ben',
    token: /^[\u0980-\u09e3]+$/, // letters and signs; no digits or currency marks
    preferRegions: ['Bangladesh', 'India', 'West-Bengal', 'Bengali'],
    minPerMillion: 1.5,
    sources: [WIKTIONARY('Bengali'), OPENSUBS('bn'), INDICCORP, TATOEBA('ben'), CLDR_SRC],
    freqNote:
      'Bengali subtitles are thin and noisy (2.6 M tokens), so frequency is a 50/50 log-linear blend of OpenSubtitles2018 (spoken register) and a 256 MiB sample of IndicCorp v2 (news and web text, CC0). Case and definiteness suffixes are stripped when the remainder is a known noun.',
  },
  pt: {
    lang: 'pt',
    formPages: true,
    nounContext: 'before',
    kaikki: [{ name: 'Portuguese', download: kaikki('Portuguese') }],
    freq: [subtitles('pt_br')],
    tatoeba: 'por',
    token: LATIN,
    preferRegions: ['Brazil', 'South-America'],
    minPerMillion: 0.6,
    sources: [WIKTIONARY('Portuguese'), OPENSUBS('pt_br'), TATOEBA('por'), CLDR_SRC],
    freqNote: 'Surface counts from Brazilian-Portuguese OpenSubtitles2018, mapped to lemmas with Wiktionary form-of data.',
  },
};

/** Everything a language needs on disk before it can build. */
export function downloadsFor(lang: LangCode): Download[] {
  const cfg = LANG_CONFIG[lang];
  const out: Download[] = [
    ...cfg.kaikki.map((k) => k.download),
    ...cfg.freq.flatMap((f) => f.files),
    ...tatoebaDownloads(cfg.tatoeba),
    CLDR_ANNOTATIONS,
    EMOJI_TEST,
  ];
  if (lang === 'zh') out.push(CEDICT);
  return out;
}

/**
 * Sources that were evaluated and NOT used:
 *  - wordfreq (Robyn Speer): its README restricts use with generative AI.
 *  - Leipzig Corpora Collection: the terms of usage mix "CC BY" (downloadable corpora) with
 *    "CC BY-NC" (data and applications), and both the site and the download host were
 *    unreachable on the build date, so the licence could not be confirmed.
 */
export const REJECTED_SOURCES = [
  'wordfreq — its README restricts use with generative AI',
  'Leipzig Corpora Collection — the terms of usage mention both CC BY (downloadable corpora) and CC BY-NC (data and applications), and the site was unreachable on 2026-12-27, so commercial use could not be confirmed',
];
