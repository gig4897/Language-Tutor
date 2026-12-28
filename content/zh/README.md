# Mandarin Chinese content (`content/zh`)

Authored reference content for English-speaking adult learners. AI-drafted and AI-cross-checked,
not yet reviewed by a human native speaker: corrections by pull request are welcome.
The independent second review of 2026-12-27 is recorded in `REVIEW.md`.

## Variety

- **Standard Mandarin (Putonghua) in Simplified characters**, mainland usage by default.
- Regional usage is labelled where it matters: tasks set in Taiwan, Singapore, Malaysia and
  Hong Kong carry a `variety` field, and their notes point out Traditional characters and local
  words (for example 华语 / 国语 for the language itself, 捷运 for the metro in Taiwan).
- Northern r-forms are used where they are the textbook standard (哪儿, 这儿, 一点儿, 有点儿);
  `script:zh:rule-erhua` explains the southern equivalents (哪里, 这里, 一点).

## Romanisation (`rom`)

Hanyu Pinyin with tone marks, on every target-language string.

- **Citation tones are written; tone sandhi is not.** 你好 is `nǐ hǎo`, and 一 and 不 are always
  `yī` and `bù` (the spoken changes are taught in `script:zh:rule-third-tone-sandhi` and
  `script:zh:rule-yi-bu-sandhi`).
- **Neutral tone is unmarked** and follows 《现代汉语词典》 / CC-CEDICT for everyday words:
  `péngyou`, `xièxie`, `dōngxi`, `shíhou`, `xuésheng`, `piányi`. Words the dictionary marks as only
  optionally neutral keep their tone (`zhīdào`, `tàiyáng`, `zhèlǐ`).
- **Spaced by word**, broadly following GB/T 16159: compounds are joined (`Zhōngguórén`,
  `xǐshǒujiān`), verb + one-syllable result is joined (`tīngdǒng`, `zuòwán`), and directional
  complements are joined with a neutral second syllable (`jìnlai`, `chūqu`, `huílai`).
- **Particles stand alone**, including the aspect particles, so that each one can be matched to its
  character: `chī le`, `qù guo`, `kāi zhe`, `wǒ de`, `shuō de hǎo`. Measure words are separate
  from numerals (`yī gè`, `liǎng běn`), but 这个 / 那个 / 哪个 are `zhège`, `nàge`, `nǎge`.
- **Potential and A-not-A forms** are spaced with neutral `bu`: `tīng bu dǒng`, `hǎo bu hǎo`;
  lexicalised ones are joined (`duìbuqǐ`, `láidejí`).
- 谁 is `shéi`; 这 / 那 are `zhè` / `nà`.
- Lower case throughout, with capitals only for proper nouns (`Běijīng`, `Wáng lǎoshī`).
  Punctuation mirrors the Chinese in ASCII. Apostrophes divide syllables where pinyin requires
  them (`Xī'ān`, `shí'èr`).
- In cloze drills the gap `____` appears in both `text` and `rom`. Where several words would be
  correct, part of the word is left visible so that only one answer fits (如____ → 果).
- Verb + compound directional complement is written as two words (`zhàn qǐlai`, `ná chūlai`,
  `shuō xiàqu`). When an object splits the complement, the final 来 / 去 is written with its tone
  (`huí jiā qù`, `shuō bu chū huà lái`).
- A position word after a noun is a separate, neutral-tone word (`zhuōzi shang`, `bāo li`);
  里面, 上面, 楼上 and 网上 are single words with their full tone.

## Files

| File | Notes |
| --- | --- |
| `grammar.json` | 66 points, A1 → B2, with prerequisites. |
| `script.json` | 225 units in teaching order: tones, finals and initials with spelling rules, 28 components, 123 high-frequency characters. `components` is given only where the breakdown is clean. |
| `sounds.json` | 8 contrasts × 8 minimal pairs. |
| `chunks.json` | 100 formulaic phrases, fillers and discourse markers. |
| `tasks.json` | 40 tasks (A1 ×12, A2 ×12, B1 ×10, B2 ×6) in mainland China, Taiwan, Hong Kong, Singapore and Malaysia. Prices and times in `tutorFacts` are realistic scenario data, not quotations. |
| `culture.json` | 50 sourced notes. Every source URL was opened on 2026-12-27. |
| `slang.json` | 31 entries, each with at least two sources from different sites. `regions: ["CN"]` marks mainland usage. |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences (4 → 18 syllables), 10 prompts. |

## Main references

- 《现代汉语词典》 (7th edition) conventions for readings and neutral tones.
- CC-CEDICT (https://www.mdbg.net/chinese/dictionary?page=cc-cedict), used to cross-check every
  word reading and to screen the pseudowords.
- GB/T 16159-2012, Basic rules of the Chinese phonetic alphabet orthography.
- HSK 3.0 syllabus (《国际中文教育中文水平等级标准》, 2021) for the ordering of grammar points.
- English Wiktionary (https://en.wiktionary.org) for slang senses and character notes.
- 《咬文嚼字》 annual “ten buzzwords” lists (2020–2026) and the 汉语盘点 review, via the news
  reports cited in `slang.json` and `culture.json`.
- UNESCO World Heritage and Intangible Cultural Heritage listings; English Wikipedia articles as
  cited per note.
