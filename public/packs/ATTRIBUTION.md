# Content packs: licence, sources and credits

**Everything under `public/packs/` is licensed under
[Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/).**
That covers the generated packs (`<lang>/lexicon.json`, `<lang>/dict/*.json`, `<lang>/manifest.json`) and the
authored packs (`<lang>/authored/*.json`). The application source code is licensed separately, under AGPL-3.0;
the packs are a dataset that the application loads, not part of the program.

If you redistribute or adapt these files you must give credit as set out below, link to the licence, say
what you changed, and share your version under CC BY-SA 4.0 (or a compatible licence).

The generated packs are built by `scripts/packs` from the openly licensed sources listed per language:

- **Headwords, glosses, pronunciations, inflected forms** come from the English Wiktionary (CC BY-SA 4.0 and
  GFDL) and, for Mandarin, from CC-CEDICT (CC BY-SA 4.0). This is why the packs are share-alike.
- **Example sentences** come from Tatoeba (CC BY 2.0 FR) and from Wiktionary usage examples; each example
  records its `source`.
- **Frequency ranks** are computed from the word-count sources listed per language.
- **Emoji** names and groups come from Unicode CLDR (Unicode License v3).
- **Romanisations** follow the scheme of the authored content (see `content/<lang>/README.md`).

Images referenced by the authored packs are not covered by this notice: each carries its own licence and
author in `authored/images.json`.

## Mandarin Chinese (`zh`)

5,000 lexicon entries · 52,137 dictionary entries in 147 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [CC-CEDICT, published by MDBG](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) | CC BY-SA 4.0 | 2026-12-27 |
| [English Wiktionary (Chinese entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Chinese/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (zh_cn)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/zh_cn) | CC BY-SA 4.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (cmn)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Word counts from Simplified-Chinese OpenSubtitles2018 (already word-segmented); a word is its own lemma.

## Hindi (`hi`)

5,000 lexicon entries · 37,120 dictionary entries in 130 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [English Wiktionary (Hindi entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Hindi/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (hi)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/hi) | CC BY-SA 4.0 | 2026-12-27 |
| [AI4Bharat IndicCorp v2 (a 256 MiB sample: eight evenly spaced 32 MiB slices)](https://huggingface.co/datasets/ai4bharat/IndicCorpV2) | CC0 1.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (hin)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Hindi subtitles are thin (0.74 M tokens), so frequency is a 60/40 log-linear blend of OpenSubtitles2018 (spoken register) and a 256 MiB sample of IndicCorp v2 (news and web text, CC0). Forms written without the nuqta or with anusvara for candrabindu are matched to the full spelling.

## Spanish (`es`)

5,000 lexicon entries · 53,651 dictionary entries in 134 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [English Wiktionary (Spanish entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Spanish/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (es)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/es) | CC BY-SA 4.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (spa)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Surface counts from OpenSubtitles2018, mapped to lemmas with Wiktionary form-of data.

## Arabic (`ar`)

5,000 lexicon entries · 53,799 dictionary entries in 167 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [English Wiktionary (Arabic entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Arabic/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [English Wiktionary (Egyptian Arabic entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Egyptian%20Arabic/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (ar)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/ar) | CC BY-SA 4.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (ara)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Surface counts from OpenSubtitles2018 (Arabic subtitles are written in Modern Standard Arabic), matched without vowel marks; attached clitics (wa-, fa-, bi-, li-, al-, pronoun suffixes) are stripped when the remainder is a known form.

## French (`fr`)

5,000 lexicon entries · 50,150 dictionary entries in 128 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [English Wiktionary (French entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/French/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (fr)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/fr) | CC BY-SA 4.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (fra)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Surface counts from OpenSubtitles2018, mapped to lemmas with Wiktionary form-of data.

## Bengali (`bn`)

4,231 lexicon entries · 47,024 dictionary entries in 143 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [English Wiktionary (Bengali entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Bengali/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (bn)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/bn) | CC BY-SA 4.0 | 2026-12-27 |
| [AI4Bharat IndicCorp v2 (a 256 MiB sample: eight evenly spaced 32 MiB slices)](https://huggingface.co/datasets/ai4bharat/IndicCorpV2) | CC0 1.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (ben)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Bengali subtitles are thin and noisy (2.6 M tokens), so frequency is a 50/50 log-linear blend of OpenSubtitles2018 (spoken register) and a 256 MiB sample of IndicCorp v2 (news and web text, CC0). Case and definiteness suffixes are stripped when the remainder is a known noun.

## Portuguese (`pt`)

5,000 lexicon entries · 52,955 dictionary entries in 131 shards · built 2026-12-28

| Source | Licence | Retrieved |
| --- | --- | --- |
| [English Wiktionary (Portuguese entries), extracted by wiktextract / kaikki.org](https://kaikki.org/dictionary/Portuguese/index.html) | CC BY-SA 4.0 and GFDL (dual-licensed, same as Wiktionary) | 2026-12-27 |
| [FrequencyWords by Hermit Dave — OpenSubtitles2018 word counts (pt_br)](https://github.com/hermitdave/FrequencyWords/tree/master/content/2018/pt_br) | CC BY-SA 4.0 | 2026-12-27 |
| [Tatoeba sentences and English translations (por)](https://tatoeba.org/en/downloads) | CC BY 2.0 FR (part of the corpus is also CC0 1.0) | 2026-12-27 |
| [Unicode CLDR English annotations and emoji-test.txt (emoji names and groups)](https://github.com/unicode-org/cldr-json/tree/main/cldr-json/cldr-annotations-full) | Unicode License v3 | 2026-12-27 |

Frequency: Surface counts from Brazilian-Portuguese OpenSubtitles2018, mapped to lemmas with Wiktionary form-of data.

## Credits

- Wiktionary contributors — https://en.wiktionary.org/ — text available under CC BY-SA 4.0 and the GFDL.
  Machine-readable extraction by Tatu Ylonen's wiktextract (https://kaikki.org/): Tatu Ylonen, "Wiktextract:
  Wiktionary as Machine-Readable Structured Data", LREC 2022.
- CC-CEDICT — https://cc-cedict.org/ — published by MDBG, CC BY-SA 4.0.
- Tatoeba — https://tatoeba.org/ — sentences by Tatoeba contributors, CC BY 2.0 FR.
- FrequencyWords by Hermit Dave — https://github.com/hermitdave/FrequencyWords — CC BY-SA 4.0, computed from the
  OpenSubtitles2018 corpus (P. Lison and J. Tiedemann, OPUS; subtitles from https://www.opensubtitles.org/).
- IndicCorp v2 — AI4Bharat — https://huggingface.co/datasets/ai4bharat/IndicCorpV2 — CC0 1.0.
- Unicode CLDR and emoji data — © Unicode, Inc. — https://www.unicode.org/license.txt

## Considered and not used

- wordfreq — its README restricts use with generative AI
- Leipzig Corpora Collection — the terms of usage mention both CC BY (downloadable corpora) and CC BY-NC (data and applications), and the site was unreachable on 2026-12-27, so commercial use could not be confirmed
