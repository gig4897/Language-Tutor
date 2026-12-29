# Content-pack pipeline (`scripts/packs`)

Turns openly licensed data into the static packs the app loads from `public/packs/<lang>/`:

| File | What |
| --- | --- |
| `lexicon.json` | The ~5,000 most frequent lemmas, in rank order (`zLexiconPack`), plus `readings`: ambiguous surface form (`dictKey`) → lexicon ids, most frequent first. `readings` is not in the contract schema (zod ignores it); `src/content` reads it. |
| `dict/<n>.json` | The wider lookup dictionary, sharded by `shardOf(dictKey(lang, form), shards)` (`zDictShard`). Every reading of a surface form is listed, the most frequent first; inflected forms point at their lemma with `formOf`. |
| `en/<n>.json` | English → target reverse index: `englishKey` word → at most 12 lemmas, most frequent first, sharded by `shardOf(key, shards)` (`zDictShard`). Keyed by the content words of each lemma's first two glosses; capped at 2.9 MB, so the rarest lemmas are left out. |
| `manifest.json` | What exists, the shard count, every source with licence and retrieval date (`zPackManifest`). |
| `authored/<name>.json` | Validated copies of `content/<lang>/<name>.json`. |

`public/packs/ATTRIBUTION.md` is generated too. The packs are CC BY-SA 4.0; the code is AGPL-3.0.

## Commands

```
pnpm packs:build [lang ...] [--no-download] [--sample]   # download (cached), build, validate, write, print stats
pnpm packs:authored [lang ...]                           # validate and publish content/<lang>/*.json
pnpm exec tsx scripts/packs/inspect.ts <lang> [1-40 | --find <text> | --random 15 | --emoji]
PACKS_DEBUG=casa,vino,lemma:ser\|verb pnpm packs:build es --no-download   # how a form / a lemma is resolved
pnpm exec vitest run scripts/packs
```

Raw downloads go to `.cache/packs` (git-ignored, ~1 GB): fetched one at a time with a generic
User-Agent, resumable, never re-fetched. Derived counts and sentence pairs are cached under
`.cache/packs/derived`; delete that folder after changing a tokeniser. A full rebuild of all seven
languages takes about 3.5 minutes on 4 cores with a warm cache. Reading the Tatoeba exports
needs the `bzip2` command.

## How a lexicon is built

1. **Frequency** (`lib/freq.ts`): spoken-register word counts from OpenSubtitles2018
   (hermitdave/FrequencyWords). Hindi and Bengali subtitles are thin, so they are blended
   log-linearly, at lemma level, with a 256 MiB sample of IndicCorp v2 (CC0).
2. **Dictionary** (`lib/wiktionary.ts`): each kaikki.org entry becomes a lemma (it has real
   senses) and/or a pointer ("plural of X"). Lemma entries bring their inflection tables.
   Mandarin uses CC-CEDICT for headwords, pinyin and glosses and Wiktionary for part of speech
   (`lib/zh.ts`, `lib/cedict.ts`).
3. **Forms → lemmas** (`lib/lemmatize.ts`, rule documented at the top of the file): unambiguous
   forms go to their lemma; headwords keep their spelling unless a much stronger lemma inflects
   to it; shared forms are split by lemma size × paradigm-cell prior. Two kinds of evidence from
   Tatoeba sentence pairs refine this:
   - *translations* (`lib/evidence.ts`): a lemma whose English gloss shows up in the translations
     of sentences containing the form gets that share (Spanish *sé* → saber 90%, ser 10%);
   - *context* (`lib/build-lang.ts`): how often a form sits in a noun slot separates noun/verb and
     noun/adjective homographs (es, fr, pt: after a determiner or preposition; hi: before a
     postposition).
   Arabic clitics and Bengali case endings are stripped when the stem is a known form
   (`lib/affix.ts`). A short list of reviewed exceptions lives in `lib/overrides.ts`.
4. **Glosses** (`lib/gloss.ts`): up to four short glosses, everyday sense first; obsolete senses
   dropped, regional / slang / specialist ones pushed back, grammar descriptions used only when
   there is nothing better.
5. **Romanisation** (`lib/romanize.ts`): converted to the scheme of the authored content
   (`content/<lang>/README.md`); a word the authored content romanises keeps that rendering.
6. **Examples** (`lib/examples.ts`): Tatoeba sentences of at most 12 tokens whose other words are
   no rarer than the word illustrated. A form with several readings (*suis*: être, suivre) only
   illustrates a reading whose gloss shows up in the translation; otherwise no example is attached; Wiktionary usage examples for Hindi, Bengali and Arabic.
7. **Emoji** (`lib/emoji.ts`): only for nouns whose primary gloss is exactly an emoji's CLDR name
   (or a reviewed synonym) in a concrete group.
8. **Names** (`lib/names.ts`): proper nouns are left out, except countries, languages, major
   cities, months and weekdays.
9. **Write** (`lib/pack.ts`): every file is validated against `src/contracts/content.ts`; form
   lists are trimmed until the lexicon fits 2.5 MB; the dictionary is capped at 8 MB.

## Adding or correcting things

- A wrong lemma for a frequent form → `SURFACE_OVERRIDES`; a misleading gloss or a vague one
  → `GLOSS_OVERRIDES`; a rare lemma that steals an everyday word's forms → `RARE_LEMMAS`; a bad example → `EXAMPLE_BLOCKLIST`; an artefact in the lexicon → `LEXICON_BLOCKLIST` (all in `lib/overrides.ts`).
  Say why in a comment.
- A new source → `lib/config.ts`, with its licence. Only data that is free for commercial use
  with attribution; `wordfreq` and the Leipzig corpora are deliberately not used (see the file).
