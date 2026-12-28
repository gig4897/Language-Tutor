# Mandarin Chinese pack — independent cross-check

Date: 2026-12-27. Reviewer: second, independent AI reviewer (not a human native speaker).
Scope: every JSON file in `content/zh/`. `images.json` and every `imageId` were left untouched.
`pnpm validate:content zh` → 0 errors (1 expected warning: `images.json` missing).

## What was checked

| File | Read line by line | Changed |
| --- | --- | --- |
| `grammar.json` | 61 points: 329 examples, 262 drills, 146 common errors, every explanation | 22 drills, 1 example, 1 explanation, 4 common errors; 5 points added (now 66) |
| `script.json` | 225 units, 598 example words, all component lists and notes | 4 notes |
| `sounds.json` | 8 contrasts, 64 pairs | 0 |
| `chunks.json` | 100 chunks | 0 |
| `tasks.json` | 40 tasks, 257 useful phrases, all tutor facts and culture notes | 7 tasks |
| `culture.json` | 50 notes, 207 key terms; sources opened for 15 notes | 5 notes |
| `slang.json` | 31 entries, each re-checked against at least two sources opened on this pass | 6 entries, none removed |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences, 10 prompts | 5 pseudowords |

Method, beyond reading:

- **Pinyin.** Every `text` / `rom` pair (2,023 after the additions) was aligned syllable to
  character by script. All align except the three numeric or abbreviated slang terms (996, 666,
  YYDS), which is expected. Every character that has more than one reading in the pack was listed
  with its contexts and read by hand (得 de / dé, 地 de / dì, 了 le / liǎo, 行 xíng / háng,
  长 cháng / zhǎng, 还 hái / huán, 都 dōu / dū, 觉 jiào / jué, 乐 lè / yuè, 着 zhe / zháo,
  为 wèi / wéi, 种 zhǒng / zhòng, 重 zhòng / chóng, 教 jiāo / jiào, 调 tiáo / diào, 空 kōng / kòng,
  便 pián / biàn, 论 lùn / lún, 背 bēi / bèi, 待 dāi / dài, 哪 nǎ / né and others). No wrong
  reading was found.
- **Pinyin conventions.** Checked by script and found consistent with the README: directional
  complements are always neutral (`chūqu`, `jìnlai`, `huílai`, `qǐlai`: 28 of 28), and 来 / 去 keep
  their tone only when an object splits the complement (`huí jiā qù`); `bu` is neutral in every
  A-not-A and potential form (45 cases) and `bù` everywhere else; aspect and structural particles
  are always separate words; no word is spaced two ways. Three conventions that the pack already
  followed but did not state were added to the README (verb + compound complement; a complement
  split by an object; position words after nouns).
- **Drills.** Each drill was read as the exam presents it (sentence + English meaning, reply
  with the gap only) and rewritten when a second answer was reasonable.
- **Facts.** Web sources were opened for all flagged culture notes and slang entries and for a
  sample of the rest (list below).

## Changes

### grammar.json — drills rewritten so that one answer fits

The five drills on the first team’s list:

- `gram:zh:hui-neng-keyi` (2nd) — `A：我可以进来吗？ B：____，请进。` also took 能, 行, 好, 当然 → `老师，我可____去一下洗手间吗？` (以).
- `gram:zh:zai-progressive` (1st) — `孩子____睡觉` also took 正在, 要, 想 → `孩子正____睡觉` (在).
- `gram:zh:zhe-continuous` (last) — `你拿____，我来开门` also took 好, 住, 一下 → `她喜欢躺____看书。` (着).
- `gram:zh:que-bing` (both 并 drills) — the gap before 不 / 没 also took 也, 根本, 可, 从来 → the gap is
  now the negative after 并: `其实并____难学` (不), `我并____有说这句话` (没).
- `gram:zh:measure-words` (杯) — `请给我一____水` also took 瓶 → `请给我倒一____水。` (杯).

Others found on this pass:

- `gram:zh:word-order-svo` — `他学____。` (中文) also took 汉语 → `他学中____。` (文).
- `gram:zh:you-have-there-is` — `我现在没有____。` (时间) also took 空 → `没有时____` (间).
- `gram:zh:measure-words` — `二十____学生` (个) also took 名 / 位 → `他有两____姐姐。` (个).
- `gram:zh:zai-location` — `钥匙在包____。` (里) also took 里面 / 里边 → `钥匙在包____面。` (里).
- `gram:zh:xiang-yao` — `你____去哪儿玩？` (想) also took 要 → `我很____去中国，可是没有钱。` (想).
- `gram:zh:hui-neng-keyi` (1st) — `她____说三种语言。` (会) also took 能 → `你____用筷子吗？` (会, “know how to”).
- `gram:zh:zai-progressive` (3rd) — `我____在开车` (正) also took 现 → `我现在____在开车` (正).
- `gram:zh:le-completed` — `我们看____一个很好的电影` (了) also took 过 → `昨天晚上` added.
- `gram:zh:yao-le-about-to` — `____十二点了` (快) also took 快要, 都, 已经 → `火车快____到了，我们去站台吧。` (要).
- `gram:zh:topic-comment` — `我肚子有点儿____。` (疼) also took 痛 → `我们学校学生很____，有三万人。` (多).
- `gram:zh:haishi-huozhe` — `明天____后天都可以。` (或者) also took 和 / 还是 → `明天或____后天` (者).
- `gram:zh:jiu-cai` — `我五分钟____到` (就) also took 后 → `我五分钟后____到` (就).
- `gram:zh:direction-complements` — `他出____了` (去) also took 门 → `电梯坏了，我们走上____吧。` (去).
- `gram:zh:ba-construction` — `请____护照给我看一下。` (把) also took 拿 → `请____你的护照放在这儿。` (把).
- `gram:zh:bei-passive` — `他____公司开除了` (被) also took 让 / 叫, by the point’s own explanation → agentless `他上个月____开除了。`.
- `gram:zh:potential-complements` — `我拿不____` (动) also took 了 / 起来 → `我真的受不____` (了).

### grammar.json — other corrections

- `gram:zh:yao-le-about-to` — the explanation said that after a specific time “only 就要…了 is
  possible”; 他明天要走了 is also correct. Now: use 就要…了 (or plain 要…了), never 快…了 or
  快要…了. The matching common-error note was reworded the same way.
- `gram:zh:measure-words` — common error `三人` is not wrong (三人 is normal in writing) → `三朋友`
  / `三个朋友`. The note on `这书` now says that the measure word is sometimes dropped in casual
  speech, instead of implying that 这书 is impossible.
- `gram:zh:cong-dao-li` — common error `我上班从九点到五点。` is acceptable speech, so it was not a
  safe “wrong” → `我来从英国。` / `我从英国来。`.
- `gram:zh:jiu-cai` — example `她才学了三个月，说得很好。` was stilted → `她才学了三个月，就说得很好了。`

### grammar.json — five points added (new ids, nothing renamed)

The suggested 连…都, 不但…而且, 即使…也, 除了…以外 and the 让 / 叫 passive were already
covered, so the additions are patterns that the B1–B2 tasks and checkpoint sentences already use:

- `gram:zh:jiran-jiu` (B1) — 既然…就…
- `gram:zh:bushi-ershi` (B1) — 不是…而是… and 不是…就是…
- `gram:zh:qilai-xiaqu-chulai` (B2) — non-spatial 起来, 下去, 出来
- `gram:zh:yuqi-buru` (B2) — 与其…不如… (with 不如 alone and 宁可…也不)
- `gram:zh:fan-er` (B2) — 反而, with 不但不 / 不但没…反而

Each has 5–7 examples, 2–3 common errors, 4–5 single-answer drills, cues and prerequisites.
The 反而 word-order error was checked against the Chinese Grammar Wiki.
`task:zh:book-club-ai-in-schools`, whose phrases already use 与其…不如, now lists
`gram:zh:yuqi-buru` in `targetGrammar`.

### script.json

Components and IPA on the “least sure” list were checked: `char-yao` (覀 + 女), `char-de-get`
(彳 + 旦 + 寸), `char-zhen` (十 + 具; the stroke note is right), `char-zhe-state`, and the IPA
of `final-i-retroflex` [ɻ̩] and `final-i-dental` [ɹ̩] (these are the symbols in Wikipedia’s
“Standard Chinese phonology”). No component list was wrong. Four notes were reworded:

- `script:zh:char-ming-name` — “at dusk you call out who you are” was given as fact → now
  labelled as the traditional explanation (it is the one in the Shuowen Jiezi).
- `script:zh:char-you-friend` — “two hands working together” → “in its oldest form, two hands
  side by side” (the accepted origin; the modern shape no longer shows it).
- `script:zh:char-shi-be` — “the sun over a squashed 正” → “traditionally analysed as…”.
- `script:zh:char-shen` — “only met in 什么” overlooked the reading shí (什锦) → “with this reading, only…”.

### tasks.json

- `task:zh:lost-backpack-metro` — Guangzhou Line 3 was extended beyond Panyu Square on
  1 November 2024, so trains no longer run “towards Panyu Square”. The phrase is now
  `是三号线，往海傍方向。` and the bag is found at Haibang (海傍), the present southern terminus.
- `task:zh:plan-taiwan-trip` — a Taiwan task used northern 哪儿 → 哪里.
- `task:zh:yum-cha-order` — 加点儿水 → 加点水 (no r-ending in a Hong Kong setting).
- `task:zh:kopitiam-order`, `task:zh:languages-in-malaysia` — phrases with regional words
  (咖啡乌, 炒粿条, 华语) now carry `variety: "Malaysian Mandarin"`. 茶冰 (teh peng, iced milk tea)
  and 咖啡乌 (kopi-o, black coffee with sugar) were confirmed.
- `task:zh:buy-train-ticket` — “foreign passengers go through the staffed gate” → “usually”,
  since some stations’ gates now read passports.
- Checked and left as they are: `buy-garden-tickets` (real-name ticketing is true; prices and
  hours are scenario data), `send-parcel` (the sender’s ID really is recorded), `yum-cha-order`
  (tea charge, finger tapping, lid ajar), `ask-way-to-mrt` (Exit A of Chinatown MRT is on Pagoda
  Street; Trengganu Street crosses Temple Street), `metro-to-the-bund` (Line 2, one stop).

### culture.json

- `cult:zh:high-speed-rail` — the 50,000 km figure was undated → “passed 50,000 km of line in
  December 2025” (Xi’an–Yan’an line, 26 December 2025); source added.
- `cult:zh:gaokao` — the latest figure was missing → 12.9 million in 2026 added beside 13.35
  million in 2025.
- `cult:zh:eight-cuisines` — “popular since 1980” was more than the source says → “a modern
  grouping, first set out in a newspaper article in 1980”.
- `cult:zh:buzzwords-of-the-year` — “half … connected with artificial intelligence” was not in the
  cited pages; a source that says so was added. 词元 and 智 were confirmed.
- `cult:zh:tea` — the 红茶 gloss is supported by the second cited page; the Wikipedia article on
  black tea, which gives 红茶 itself, was added.
- Confirmed, unchanged: `zodiac` (2026 is a Horse year, from 17 February 2026), `names-surname-first`
  (the cited page has all three claims), `table-tennis`, `hong-kong-languages`, `malaysian-chinese`,
  `chinese-varieties`, `mandarin-speakers`, `ne-zha-2`, `xiaohongshu-cyber-reconciliation`, `su-chao`.

### slang.json

- `slang:zh:hang-bao-le` — the origin named the Spring Festival Gala. The magazine’s own text
  (in the cited 北京日报 report) says it was the 2026 New Year’s Eve gala (跨年晚会) → corrected.
- `slang:zh:songchigan` — `firstSeen` was 2024, the year it made the buzzword list; the word went
  viral in 2022 → `firstSeen: "2022"`, origin and a source added.
- `slang:zh:996` — the example’s English said “his company” for 他们公司 → “their company”.
- `slang:zh:emo` — the origin said only “from the English word emo”; Wiktionary derives it from
  English “emotional” through Japanese エモい → both routes are now given, hedged.
- `slang:zh:da-jieguo` — third source added. `slang:zh:ai-ni-laoji` — the origin now says that no
  single originator is established.
- Confirmed, unchanged: `bu-shaoxin`, `shoucuo`, `daka` (Wiktionary labels the social-media
  sense “originally Taiwan”, so `CN` + `TW` stands), `moyu` (Wiktionary: “likely shortened from
  浑水摸鱼”), and the remaining entries, each against two sources (Wiktionary, the 咬文嚼字 lists as
  reported by Xinhua and 北京日报, and three teaching sites).

### checkpoint.json

- Pseudowords 忙山, 明饭, 接月 (flagged), 唱风 (in real use for “singing style”) and 学桌 (reads as
  a plausible “study desk”) → 忙窗, 明裤, 借墙, 唱桥, 学伞. All 60 are absent from the app’s
  dictionary pack and have no English Wiktionary page.

## What remains uncertain

- **No human native speaker has read this pack.** Both passes were done by AI.
- `slang:zh:hang-bao-le` — the two cited sources disagree about the gala (北京日报: New Year’s Eve
  gala; Sixth Tone: Spring Festival Gala). The Chinese primary text was followed.
- The slang of 2025–2026 (`hang-bao-le`, `bu-shaoxin`, `da-jieguo`, `shoucuo`, `ai-ni-laoji`,
  `huorengan`, `guzi`) rests on news reports of the annual lists; these words date quickly and
  their `reviewBy` of 2027-06-27 should be honoured.
- Drills where a near-synonym is still possible and only the English meaning or the point being
  taught selects the answer: `gei-gen-dui` 请____我来 (跟; 随 is also said), `rang-jiao-causative`
  这个电影____我很感动 (让; 使 / 令 in writing), `direction-complements` 快进____吧 (来; 进屋 is
  possible), `lian-dou` 时间 (工夫), `duration-expressions` 小时 (钟头), `xiang-yao` 我____一杯茶
  (要; 想要), `que-bing` 却 (倒), `bei-passive` 被 (colloquial 给), `fan-er` (因而 is grammatical
  but contradicts the meaning).
- Several `commonErrors.wrong` forms are non-standard rather than impossible (今天冷。 / 太贵。 /
  虽然… without 但是 / 我不去如果下雨。 / 的 written for 地). Their notes say so, and they were
  left as teaching guidance.
- `script:zh:char-zhe-state` lists 羊 + 目; strictly the top is the variant ⺶ with its stroke
  swept left. Kept, because dictionaries decompose it the same way and ⺶ is poorly supported in fonts.
- `cult:zh:table-tennis` — “all but two world championships since 1971” follows the cited page,
  which does not say which event is meant.
- Task prices, fares and opening hours were not checked against official sources (they are
  scenario data). Yu Garden’s 40 / 20 yuan and 16:30 closing match what I know but may change.
- The pseudowords were screened against the 52,000-entry dictionary pack and Wiktionary, not
  against the full CC-CEDICT file again.
