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

## Conversational-track expansion (2026-12-28)

Added to take a learner from A2 to a conversational B1–B2. Everything was appended; no existing
entry, id or text was changed, and the only edit to the 40 original tasks is the new `variations`
field. AI-drafted, then cross-checked on 2026-12-28 by a second, independent AI reviewer (see
`REVIEW.md`, last section); not yet seen by a human native speaker.
The table above gives the counts before this expansion.

| File | Added | Now |
| --- | --- | --- |
| `tasks.json` | 36 tasks: 12 `personal` (A2 ×4, B1 ×5, B2 ×3), 14 `situation` (B1 ×8, B2 ×6), 10 `discussion` (B1 ×5, B2 ×5) | 76 tasks: A1 ×12, A2 ×16, B1 ×28, B2 ×20 |
| `tasks.json` | `variations` on every task, old and new: 242 in all (3 or 4 per task), each with its own goal, tutor facts and at least one phrase (341 phrases) | — |
| `grammar.json` | 15 points (B1 ×11, B2 ×4), with 90 examples, 47 common errors and 67 drills | 81 points: A1 ×20, A2 ×26, B1 ×25, B2 ×10 |
| `chunks.json` | 60 set phrases (B1 ×49, B2 ×11) | 160: A1 ×52, A2 ×44, B1 ×53, B2 ×11 |

**New tasks by place.** Mainland China ×21 (Kunming, Harbin, Suzhou, Changsha, Qingdao, Chengdu,
Zhengzhou, Wuhan, Nanjing, Beijing, Chongqing, Yangshuo, Jinan, Xi’an, Ningbo, Hefei, Guangzhou,
Dali, Xiamen, and a Chengdu–Xi’an train), Taiwan ×5 (Taichung, Hualien, Kaohsiung, Hsinchu,
Tainan), Singapore ×4, Hong Kong ×3, Malaysia ×3 (Kuala Lumpur, Malacca). Tasks outside the
mainland carry `variety`, use no r-endings (哪里, 一点, 有点), and label regional words on the
phrase itself (机车, 公车, 计程车, 健保卡, 加值, 取货, 捷运, 安全帽, 冷气, 煮饭, 包房, 小贩, 巴士).

**New grammar points.** `reported-speech`, `yibian-yibian`, `yiwei-renwei`, `dui-laishuo`,
`budebu-zhihao`, `haoburongyi-chadianr`, `zaishuo-lingwai`, `kending-keneng-yexu`,
`zuihao-haishi-advice`, `houlai-jieguo-yuanlai`, `particles-a-ma-ne` (B1);
`yaoshi-jiu-hao-le`, `jinguan-haishi`, `nandao-bushi-ma`, `chufei-fouze` (B2).
Checked first against the existing 66: 连…都, 即使 / 就算, 不管 / 无论, 既然, 不但…而且 and 如果 / 要是…就
were already covered and were not repeated. Drills follow the pack’s rule of leaving part of a
word visible wherever a synonym would otherwise fit (认____ / ____为, 否____, 要____然). Only one drill
has a sentence-final particle as its answer (呢 after 还以为), because 啊 / 嘛 / 吧 / 呢 are too often
interchangeable; the particle point is drilled through 还…呢, 才…呢 and 正…着呢 instead.

**New set phrases** cover taking and holding the floor, buying time, checking understanding,
asking for a rephrasing, getting round a missing word, giving and softening opinions, agreeing
and disagreeing, reacting, telling a story, changing topic, closing a conversation and repairing
a mistake.

**Romanisation.** As above. Conventions met for the first time in this batch:

- Four-character set phrases are spaced by word, as 不见不散 already was: `hǎo bù róngyì`,
  `cháng huà duǎn shuō`, `shuō lái huà cháng`.
- Lexicalised forms with a neutral 不 are joined: `chàbuduō`, `guàibude`, `shěbude`,
  `shuōbudìng`, `láibují`, `chībuxiāo`. Words in which 不 is not a potential infix keep `bù`:
  `bùdébù`, `bùdéliǎo`, `yàobù`, `yàobùrán`, `yàobùshì`.
- 左边 / 右边 are `zuǒbian` / `yòubian` (neutral, as in 《现代汉语词典》); 那边 is `nàbiān`.
- 得 “must” is `děi`; 调 “transfer” is `diào`; 卡 “stuck” is `qiǎ`; 着想 is `zhuóxiǎng`;
  过去 is `guòqù` as “the past” and `guòqu` as a directional complement.

Every new `text` / `rom` pair (840) was aligned character by syllable by script, each reading was
checked against the readings already used in the pack and against pinyin-pro, and every word that
the pack already romanises was checked for the same spelling and spacing.

**Facts.** Prices, times, names of people and the details of each scenario are invented. Stated
as fact, and believed true: black-headed gulls winter at Green Lake in Kunming; pingtan is sung in
Suzhou dialect to pipa and sanxian; Malacca and George Town were inscribed by UNESCO in 2008 and
Singapore’s hawker culture in 2020; the Hualien earthquake of April 2024; 12315 is the consumer
hotline; a standing ticket costs the same as second class; Taiwan’s riding test has a
seven-second straight-line section. None of these was re-opened on the web by the first team; the
cross-check opened sources for the railway’s ticket-change rules and a few other local facts and
corrected or softened the tasks that depended on them (`REVIEW.md`).

## Task variations: goal steps and contradictions (2026-12-29)

Until this date most variations had a goal but no steps, and the app cut the steps out of the goal
sentence. They are now written out. As it stands, of 242 variations:

- **242 have their own `successCriteria`**: things the learner does, which an observer could tick from
  the transcript, in the order they would happen.
- **87 set `factsReplace`**: a fact of the base task contradicted the twist, so the variation’s
  `tutorFacts` are the whole truth for that replay. Otherwise they lead the task’s own facts.
- **12 set `tutorRole`**: somebody else takes the character’s place, two people share it, or the
  twist reverses the person’s attitude.
- **10 set `learnerRole`**: the twist makes the task’s own description of the learner untrue.

A variation’s `usefulChunks` replace the task’s, so they have to stand on their own.
