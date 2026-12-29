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

# Conversational-track expansion — cross-check (2026-12-28)

Reviewer: a second, independent AI reviewer (not the team that wrote the expansion, and not a
human native speaker). Scope: only what the expansion added (`git diff fbb2572 -- content/zh/`):
15 grammar points, 60 phrases, 36 tasks, and the 242 variations on all 76 tasks. Older material was
not re-reviewed. `images.json` and every `imageId` were left untouched.
`pnpm validate:content zh` → 0 errors, 0 warnings.

## What was checked

| File | Read line by line | Changed |
| --- | --- | --- |
| `grammar.json` | 15 points: 90 examples, 47 common errors, 67 drills, every explanation | 4 explanations, 3 common-error notes, 1 common-error pair, 5 drills |
| `chunks.json` | 60 phrases | 2 |
| `tasks.json` | 36 new tasks (282 phrases, all facts, criteria and culture notes) | 9 tasks |
| `tasks.json` | 242 variations (341 phrases, all facts, goals and criteria) | 11 variations on the 40 older tasks, besides those inside the 9 new tasks |

Method, beyond reading:

- **Pinyin.** All 840 new `text` / `rom` pairs were aligned again, character to syllable, by my own
  script (2 expected exceptions: `AA` and 喂 `wéi`). Every reading that differs from pinyin-pro’s
  was listed and read: all are the pack’s conventions (citation tones for 一 / 不, neutral tones)
  or pinyin-pro mistakes. Every occurrence of 得, 地, 了, 行, 长, 还, 都, 觉, 乐, 为, 着, 便, 重, 数, 好,
  and of 要, 空, 应, 只, 卡, 假, 差, 倒, 待, 量, 调, 教, 划, 干, 血, 晕, 转, 兴, 舍, was read in context
  (for example 他还是个孩子嘛 `hái shì`, not `háishi`; 只得了五十九分 `dé`; 就得少点 `děi`;
  要求 `yāoqiú`; 差价 `chājià`; 划痕 `huáhén`; 着想 `zhuóxiǎng`). No wrong reading was found.
- **Pinyin conventions.** The spacing of every new word was compared by script with the 2,064
  pairs of the existing pack. Every difference is a real difference of meaning (只有 `zhǐyǒu`
  “only if” / `zhǐ yǒu` “only have”; 再说 `zàishuō` “besides” / `zài shuō` “say again”;
  最好 `zuìhǎo` “had better” / `zuì hǎo` “the best”; 过去 `guòqù` / `guòqu`). No word is spelt two ways.
- **Drills.** Each of the 67 was attacked for a second answer (synonym, variant, another particle).
- **Tasks.** Each variation was read against its base task for playability; where a variation
  gives no criteria of its own, the inherited ones were checked against the twist.
- **Facts.** Web sources were opened for the rules that tasks depend on (list below).

## Changes

### grammar.json

- `gram:zh:budebu-zhihao`, drill 1 — `我不____不走路回家` (得) also takes 能 (不能不 is a real double
  negative) → `昨天火车晚点，我不____不在车站等了三个小时。`: with a completed action only 不得不 fits.
- `gram:zh:budebu-zhihao`, drill 3 (on the first team’s list) — `我们不得____付现金` (不) also admits
  已 (不得已), and 不得不 was a poor fit for the sentence, where 只能 is what people say →
  `这家店不能刷卡，我也没办____，只好去取现金。` (法), which drills the 没办法 that the point teaches.
- `gram:zh:haoburongyi-chadianr`, drill 4 — `我差点儿____了今天是你的生日！` (忘) also took 忘记 →
  `我差点儿____记今天是你的生日了！` (忘).
- `gram:zh:haoburongyi-chadianr`, common error 2 — the “right” form dropped the 了 of the “wrong”
  one, so the pair differed in two things → `我差点儿迟到了。`
- `gram:zh:zuihao-haishi-advice`, drill 4 — `你应____多休息` (该) also takes 当 (应当) →
  `外面下雨了，要不____我们叫外卖吧。` (然), which also drills the 要不然 named in the explanation.
- `gram:zh:yaoshi-jiu-hao-le`, drill 5 — `要____当时听了你的话就好了` (是) could be read with 我 in
  the gap (要 alone as “if”) → the subject is now given: `我要____当时听了…`.
- `gram:zh:yiwei-renwei` — the explanation said flatly that 以为 is not used for a held opinion. It
  now says “in conversation”, and adds that in formal writing and speeches 我以为 can still mean
  “in my view”. The first common-error note says the same instead of implying that the sentence
  is impossible.
- `gram:zh:particles-a-ma-ne` — common error `你是学生嘛？`: as a statement 你是学生嘛 is good Chinese
  with another meaning, so the note now gives the intended meaning and says what the 嘛 version
  means. Explanation: 啊 is “often” (not “usually”) written 呀 / 哇 / 哪; the point’s own first
  example is 好啊.
- `gram:zh:jinguan-haishi` — common error `尽管明天下雨，我也要去。`: kept, since the stated intended
  meaning is “even if”, but the note now says why (尽管 would treat tomorrow’s rain as settled)
  rather than suggesting that 尽管 can never refer to the future.
- `gram:zh:zaishuo-lingwai` — “all three open their clause, before the subject” was too strong
  for 另外, which is also an adverb after the subject (我另外买了一个) → said so.
- `gram:zh:nandao-bushi-ma` — “难道 … takes 吗” → “normally ends in 吗” (in speech it is often dropped).

### chunks.json

- `chunk:zh:wo-de-yisi-bu-shi-zhege` — `我的意思不是这个。` is grammatical but is not the set phrase;
  what people say is `我不是这个意思。` Text and pinyin changed; the id is unchanged.
- `chunk:zh:gen-xiangfan` — kept, with a note showing how it is used for a missing word
  (跟“便宜”相反的那个词).
- `chunk:zh:ke-bu-shi-ma`, `chunk:zh:jiao-shenme-laizhe` — read and left as they are.

### tasks.json — new tasks

- `task:zh:missed-connection` — **the rule the task turned on was wrong.** The clerk was to say
  that “a fee applies” to a passenger who had missed a train, and to waive it for a railway delay.
  Under the rules in force since 15 January 2024 a ticket for a train that has left can be changed
  once, without any fee, to another train on the same day; it cannot be refunded, and a change to
  a later day costs 40%. The facts, the goal (“without paying extra”) and the culture note now
  follow those rules: what the passenger gains by explaining the delay is the waived first-class
  difference (and, in `last-train-gone`, the waived 40%). “Gate B12 on the upper level” → the
  level is gone (not checked for Zhengzhou East). `last-train-gone` claimed that the waiting hall
  stays open all night (not verified) → replaced by a second, cheaper place to sleep.
- `task:zh:open-bank-account` — the list of documents was stated as what banks require; it is now
  what “this branch asks for”, and the culture note says that requirements differ from bank to
  bank. `names-do-not-match`: 工作证 (a staff badge) → 工作许可证 (the work permit of the base task).
  `card-swallowed`: “the account number stays the same, so the employer need not be told” is
  misleading in China, where salary is paid to the card number and a card issued on the spot
  has a new one → the facts, goal and criteria now turn on exactly that choice.
- `task:zh:turning-points-guesthouse` — “he surfs before breakfast”, beside Qixingtan, where the
  county has banned water activities since 2017 (the ban is contested) and the sea is counted
  among Taiwan’s most dangerous → he cycles along the coast (two facts).
- `task:zh:washing-machine-repair-call`, `who-pays` — 跟房东报销 is mainland office usage (in Taiwan
  报销 chiefly means “written off”) → `我先付，再跟房东算，可以吗？`
- `task:zh:colleague-misunderstanding` — the phrase credited her with 那个方案, but what was presented
  without her name is the timetable → 那个时间表.
- `task:zh:children-screen-time` — scene: 我是不是太放松了？ (“am I too relaxed?”) → 我是不是管得太松了？
- `task:zh:tourism-in-the-old-town`, `switch-sides` — 就再也开不回来了 is not idiomatic → 就再也回不来了.
- `task:zh:room-rental-interview` — culture note: “commonly requires two months’ rent” → “a landlord
  often asks for”.
- `task:zh:new-year-home-or-away`, `no-train-tickets` — “returned tickets appear mostly late at
  night” (unverifiable) → they turn up from time to time, and there is a waiting list (候补).

### tasks.json — variations on the older tasks

- `metro-to-the-bund/wrong-platform` — “go up the stairs and across to the opposite platform”
  describes side platforms; Line 2 at People’s Square is listed with an island platform. The fact
  no longer depends on the layout. The phrase 我是不是坐反了？ (said on a train) → 我是不是走错站台了？
- `order-beef-noodles/no-extra-beef`, `bargain-teapot/pot-and-cups`, `get-sim-card/two-weeks-only`,
  `kopitiam-order/stall-closed`, `chat-with-driver/three-days-of-rain`,
  `see-a-doctor/fever-and-cough` — each inherited base criteria that its twist makes impossible or
  irrelevant (“ordered with extra beef” when the beef is sold out; “bought at 80 yuan or less”
  for a 150-yuan set) → each now has its own `successCriteria`.
- `buy-train-ticket/change-to-an-earlier-train` — “changing a ticket is free” → “changing to
  another train on the same day is free”, which is the rule.
- `chat-with-driver/no-seafood` — “peanut soup is safe” was the pack’s assertion about an allergy →
  it is now what the driver says.
- `see-a-doctor/no-passport` — what the clerk requires is now “at this hospital”.
- `ask-way-to-mrt/pouring-rain` — the covered route is now what the stallholder says.

## The first team’s “least sure” list

- `particles-a-ma-ne`: 你是学生嘛？ — wrong only as a question; note rewritten (above). The 呢 drill
  (我还以为你回国了____！) is kept: 还以为…呢 is the fixed pattern, and 吧 / 嘛 are impossible there.
- `jinguan-haishi`, `yiwei-renwei`, `budebu-zhihao` drill 3: changed (above).
- `zuihao-haishi-advice`, the 要不 drill (`____不我们换一家吧`): only 要 fits; kept.
- `haoburongyi-chadianr` pinyin: `hǎo bù róngyì` is kept. It is used the same way in all five
  places (three examples, two drills), it follows the pack’s practice of spacing fixed phrases by word (不见不散 `bù jiàn bù sàn`,
  好久不见 `hǎojiǔ bù jiàn`, 一路平安 `yīlù píng'ān`), and it shows the transparent reading 好 + 不容易.
  Wiktionary writes `hǎobùróngyì`, and 《现代汉语词典》, which lists 好不 as a word, would give
  `hǎobù róngyì`; if a maintainer prefers either, all five places and the README line change together.
- Phrases `ke-bu-shi-ma`, `jiao-shenme-laizhe`: correct; `gen-xiangfan`: note added.
- `clinic-sprained-ankle`, `scooter-or-bus`: read against what I know of Taiwan (health-insurance
  card and self-pay, clinic first, 机车 / 公车, the seven-second straight line, a retest after seven
  days); nothing changed. The fees are scenario data.
- `room-rental-interview`, `open-bank-account`, `missed-connection`,
  `washing-machine-repair-call`, `turning-points-guesthouse`: changed (above).
- `buy-garden-tickets/three-tickets`: already worded “in this scenario”; kept.
- `metro-to-the-bund/walk-instead`: east along the Nanjing Road pedestrian street to the Bund,
  about 25 minutes, is right; kept. (`wrong-platform` in the same task was not; above.)
- `ask-way-to-mrt/to-the-temple`: the Buddha Tooth Relic Temple is beside the food centre; kept.
- `chat-with-driver/no-seafood`, `see-a-doctor/no-passport`: softened (above).

## Sources opened on 2026-12-28

- 12306 ticket-change rules of 15 January 2024, as reported by 澎湃新闻
  (https://m.thepaper.cn/newsDetail_forward_27412167): no fee for a change to another train on
  the same day, before or after departure; 5% / 15% / 40% for later dates; no refund after departure.
- People’s Square station, English Wikipedia
  (https://en.wikipedia.org/wiki/People%27s_Square_station_(Shanghai_Metro)): three island
  platforms and one side platform; East Nanjing Road is the next stop towards Pudong Airport.
- Search results only (pages not opened): Qixingtan water-activity ban (公视, 自由时报); Shanghai and
  Beijing government guides to opening a bank account as a foreigner (a real-name mainland phone
  number; “in certain banks” proof of work and address); bank practice on replacing a card
  (whether the number is kept depends on the bank).

## What remains uncertain

- **No human native speaker has read this material.** Both passes were done by AI.
- `task:zh:missed-connection` — the general rules are verified, but I found no official text on
  separately bought tickets when the *first* train is late. That the clerk accepts the delay as
  the railway’s and waives the fare difference follows the old conditions of carriage and common
  practice; it is written as what this clerk does, not as a rule.
- Drills where a near-synonym is still conceivable and the English, or the point being taught,
  selects the answer: `yiwei-renwei` 我觉____ (得; northern 觉着), `kending-keneng-yexu`
  他们____该已经睡了 (应; 也该), `haoburongyi-chadianr` 好不容易____考上大学 (才; a redundant 终于),
  `jinguan-haishi` 最后还____找到了 (是; 还真), `particles-a-ma-ne` the 呢 drill (a stray 啊).
- `chunk:zh:jiao-shenme-laizhe`, `chunk:zh:ke-bu-shi-ma` — both are colloquial and northern in
  flavour; the note on the second says so. I could not find a source that fixes how far 来着 is
  used outside the mainland, so no regional label was added.
- `task:zh:washing-machine-repair-call` — 拧 is understood in Taiwan but 转 is more usual there;
  kept, because 转 would raise a zhuǎn / zhuàn question in the pinyin. 卡 “stuck” is `qiǎ` by the
  pack’s convention; in Taiwan it is said kǎ.
- `ask-way-to-mrt/pouring-rain` — I did not verify a covered route from Chinatown Complex to the
  MRT; it is now the stallholder’s claim.
- Prices, fares, fees and opening hours in the new tasks and variations are scenario data and
  were not checked against official sources.

# Task variations, second reading (2026-12-29)

A second AI reader, independent of the author, read the goal steps, facts, roles and new hint phrases
of all 242 variations. No human native speaker has read them.

**What was checked.** Every new phrase: language, place, register, who says it, the English, the
pinyin. Each phrase against its own twist and facts. The variation’s facts against its twist and, where
the task’s own facts still apply, against those. The steps: spoken by the learner, tickable, in order.
The pinyin was also aligned character by syllable by script, compared with pinyin-pro, and its spacing
compared with the rest of the pack.

**Phrases: the Chinese (7).**

- `office-or-home-working/someone-may-resign` — 能不能给…同事一些例外？ copied the English “make
  exceptions for”; now 上下班特别远的同事，能不能例外？
- `films-over-lunch/she-found-it-boring` — 我同意你 → 我同意你的看法 (one agrees with a view).
- `see-a-doctor/no-passport` — 几点以前来得及？ did not ask what the English says; now 几点以前回来就行？
- `double-booked-private-room/move-the-party` — 你们集团附近 can mean “near your group”; now 在附近.
- `take-over-the-family-stall/sell-the-recipe` — a hawker stall is 摊位, not 店.
- `weekend-plans-canteen/long-weekend` — “rest on the first day” ruled out the invitation that the
  learner then accepts (the only lift is on the first day); now the last day.
- `dumplings-with-host-mother/festival-food` — “everyone cooks together” contradicted the phrase
  “usually my dad does the cooking”; now everyone eats together.

**Phrases: the English (3).** 一瓶酒 is “a bottle of alcohol”, not wine (`send-parcel/not-allowed`);
换着做 is “cook them in turn”, not “take turns with them” (`cook-or-order-in/money-is-short`);
a sentence that did not parse (`book-club-ai-in-schools/rules-for-parents`).

**Phrases: the pinyin (12).** 着 written apart, as the README says (`kàn zhe kàn zhe`, `jí zhe`,
`huàn zhe`, `duì zhe`); `yuànzi li`, `dì-jǐ`, `hǎohǎo`, `cúngòu`, `liúxià`, `dàlóu`, `Huáxiǎo`; two curly
apostrophes made straight. No wrong tone was found on a polyphone.

**Regional labels (12).** Added `variety` where the word is regional and the pack labels it, or its
like, elsewhere: 公车, 机车, 脚踏车, 医师, 末三码 (Taiwan); 炒粿条, 华语, 华小 (Malaysia); 斋肠粉 (Hong Kong).

**Facts (8 variations).**

- `client-deadline-extension/she-wants-to-cancel` — “You say that you are cancelling” → “She says that
  she is cancelling”: “you” could be read as the learner.
- `metro-to-the-bund/to-lujiazui` — the task’s “get off at the next stop” is wrong for Lujiazui; the
  variation’s facts are now the whole truth (`factsReplace`, so 87 variations set it, not the 86 in the README).
- `weekend-plans-canteen/rain-all-weekend` — the film at 4 on Sunday clashed with the pingtan at 3;
  it is now on Saturday.
- `train-trip-stories/worst-trip` — gave a second “her worst” beside the task’s own.
- `book-hotpot-table/more-people` — “eight fit only in the private room” is true at 8:15, not at 6:00.
- `order-beef-noodles/no-extra-beef` — now says itself that the beef has sold out.
- `lost-backpack-metro/nothing-found-yet`, `report-leak-to-management/office-about-to-close` — the
  learner needs a phone number that the character did not have; it is now printed on a slip or a card.

**Steps (2).** `order-bubble-tea/one-hot-one-cold`: NT$110 was right only for a large drink.
`hotel-check-in/booking-not-found`: “when” they booked had no phrase and nobody asks for it.

**Not changed.** No role, goal or twist. `client-deadline-extension/she-already-knows`, on which the
model test is built, was read and left alone; no fault was found in it.

**What remains uncertain**, for a native speaker:

- `report-leak-to-management/upstairs-denies-it`: 水印 for a damp stain is a dictionary sense, but the
  first meaning is “watermark”; 水渍 may be clearer.
- `plan-taiwan-trip/typhoon-warning`: 停开 is understood in Taiwan; 停驶 is the usual word in notices.
- `ask-way-to-mrt/pouring-rain`: 不淋雨的路 is colloquial shorthand; kept.
- `supplier-negotiation`: 10.8 yuan plus 0.3 for the logo is 11.1, above the learner’s limit of 11 unless
  the limit excludes the logo. This is in the task’s own facts, so it was not touched. (Settled
  afterwards: the logo now costs 0.2, and in `eight-hundred-units` the 11-yuan price includes it.)
