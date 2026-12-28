# Bengali content pack: independent cross-check

Date: 2026-12-27. Reviewer: second, independent AI reviewer (not the authoring team). Not yet
reviewed by a native-speaking teacher.

`pnpm validate:content bn` after the review: 0 errors (1 expected warning: `images.json` missing).
No `imageId` field and no id was touched.

## What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | all 59 points: every example, every `commonErrors` pair, all 272 drills (answer correct, and the only answer that fits the sentence plus its English) | 42 drills rewritten or given a disambiguating hint, 11 more given a spelling hint, 1 explanation corrected, 12 `rom` strings (সময়); 4 points ADDED (16 new drills) |
| `script.json` | all 119 units: readings, names, examples, notes | 4 notes, 1 letter name, 1 `rom` |
| `sounds.json` | all 56 pairs: both members real words, contrast as stated | 1 gloss |
| `chunks.json` | all 100 | none |
| `tasks.json` | all 40: goals, information gap, phrases, local facts | 1 phrase, 1 tutor fact, 5 `rom` strings |
| `culture.json` | all 50 read; sources of 13 notes re-opened (all three flagged ones) | 6 notes |
| `slang.json` | all 16 re-verified against sources that could be opened | 3 removed, 3 corrected |
| `checkpoint.json` | 60 pseudowords screened against two dictionaries; 30 sentences; 10 prompts | 1 pseudoword, 1 `rom` |

Verb morphology (person and politeness endings, tense and aspect forms, stem-vowel alternation,
না / নি / নেই / নয়, the -এ and -লে participles) was checked form by form in every example, drill,
chunk and task phrase: no wrong form was found. Spelling (conjuncts, ফলা, রেফ, চন্দ্রবিন্দু, ই/ঈ, উ/ঊ,
শ/ষ/স, ন/ণ, জ/য) was checked throughout: no misspelling was found. A token-level comparison of all
1,770 Bengali / `rom` pairs found only the five intended homograph splits (করে, দেখে, পরে, বলে, বাস).

## Substantive changes

### Romanisation: ô or o (settled, applied everywhere, documented in the README)

- সময় — was `shômôy` — now `shômoy` in all files (12 strings in grammar, 5 in tasks, 1 each in
  script and checkpoint; সময়মতো is now `shômoymôto`). Reason: the pack's own rule is that a second
  inherent vowel is closed (কলম kôlom, গরম gôrom, বয়স bôyosh), and সময় belongs to that pattern.
- শিক্ষক `shikkhok`, সুন্দর `shundor`, দিবস `dibosh` — kept. Wiktionary's automatic IPA and Wikipedia's
  "Bengali grammar" romanisation give ô here (and Wikipedia even writes mangshô, chhatrô), but the
  standard pronunciations published for Bangladeshi exam candidates (Prothom Alo, "৫০টি শুদ্ধ
  উচ্চারণ": অধ্যাপক = ওদ্‌ধাপোক্, উদাহরণ = উদাহরোন্, শ্রাবণ = স্রাবোন্, ব্রাহ্মণ = ব্রাম্‌হোন্, সৌন্দর্য =
  শোউন্‌দোর্‌জো) close the vowel in exactly this position.
- The full rule (first syllable; later syllables; the three places where ô survives later in a word)
  is now in `README.md` under "ô or o?". Every word in the pack with a non-initial ô was listed and
  checked against that rule.

### grammar.json

- `gram:bn:verb-stem-vowel-shift` — explanation said a-stems change "except in the perfect" and gave
  খাওয়া → খেয়ে as if that were the only change — now states that the low vowel also appears in the
  plain তুমি / তুই commands, that a-stems change in the -এ participle and the perfect, and that খাওয়া
  and যাওয়া change in other forms as well (খেলাম, খেতে; গেলাম, যেতে). The flagged ê claims are right:
  গেছে gêchhe but গেছি gechhi; দেয় is [dæe̯] in Wiktionary, so দেন dên, দেননি dênni stand.
- Drills where a second answer fitted and a correct model (or learner) could be marked wrong.
  Rewritten so that one answer fits:
  `classifier-ta-ti` (কয়টা / কটা → gap is now টা); `future-tense` (আসবে / যাবে "come with me");
  `simple-past` (4 drills that the present perfect also fitted; এলেন / আসলেন; দিল / দিলো);
  `want-and-need` (লাগবে / দরকার / চাই); `postpositions-with-genitive` (সঙ্গে / সাথে; নিচে / নীচে);
  `telling-time` (গতকাল / কাল; কয়টা / কটা); `comparison` (আরও / আরো); `conjunct-verbs` (গান গায় /
  গান করে); `indefinites` (কখনো / কখনও; কোনো / কোনও); `conditional-le-jodi` (এলে / আসলে; গেলে / গিয়ে);
  `habitual-past` (করত / করতো); `past-progressive-and-perfect` (ঘুমাচ্ছিলাম / ঘুমোচ্ছিলাম);
  `compound-verbs` (গেছে / গিয়েছে / গেল); `causative-verbs` (শেখান / পড়ান); `passive-and-impersonal`
  (হয়েছে / হয়েছিল / হলো); `unreal-conditions` (হতো / হত); `concessive-clauses` (তবুও / তবু).
  Given a hint in the English instead: `classifier-ta-ti` (টা not টি, 3 drills), `conjunctions-basic`
  (আর not ও / এবং; নাকি not না), `want-and-need` (দরকার not প্রয়োজন), `experiencer-constructions`
  (হয়েছে not আছে), `comparison` (চেয়ে not থেকে), `causative-verbs` (শোনাও not গাও),
  `purpose-and-reason` (বলে not তাই; জন্য not কারণে), `permission-and-prohibition` (চলবে not হবে;
  নিষেধ not মানা), `time-clauses` (পরে not পর), `reduplication-and-echo-words` (3 drills).
- 11 existing drills (and 1 new one) whose answer has a very common variant spelling (যাব / যাবো, করব / করবো, পারব, করছ, ছিল,
  বলছিল, গিয়েছিল, মতো / মত) now say "(standard spelling, no final ো)" or "(spelt with ো)".
- ADDED (new ids, full examples, errors and drills): `gram:bn:states-and-continuing-actions` (B1:
  বসে আছে, করতে থাকা, করে যাওয়া), `gram:bn:probability-and-guessing` (B1: হয়তো, বোধ হয়, নিশ্চয়ই, -তে
  পারে, the presumptive future), `gram:bn:paired-conjunctions` (B2: হয় … নয়তো, না … না, শুধু … নয় …-ও,
  যেমন … তেমনি), `gram:bn:degree-and-result-eto-je` (B2: এত … যে, "too … to", যথেষ্ট, -র মতো).

### script.json

- `script:bn:ya-phala` — note said only that it "turns a following a into ê" — now also covers the
  case with no written a (ব্যথা) and e before i (ব্যক্তি bekti).
- `script:bn:ma-phala` — doubling rule and examples confirmed; added that careful speech nasalises
  the following vowel (পদ্মা = পদ্‌দাঁ) and that the pack does not mark it.
- `script:bn:conj-gya` — "a following া is usually ê" was too broad — now: ê in জ্ঞান and its family
  (বিজ্ঞান), a elsewhere (বিজ্ঞাপন biggapon, প্রতিজ্ঞা protigga, both confirmed).
- `script:bn:conj-hma` — "bramhon", "bromho" confirmed (ব্রাহ্মণ = ব্রাম্‌হোন্); added that everyday
  speech often has a long m.
- `script:bn:conj-kkha` — letter name `khiyô` → `khiyo`.

### sounds.json

- `sound:bn:dental-vs-retroflex` — তাকা was glossed "to look", but the verb is তাকানো; তাকা is its
  intimate command — gloss corrected (the pair with টাকা is still a real minimal pair).

### tasks.json

- `task:bn:secondhand-books-college-street` — দুটো নিলে কত দেবেন? asks the seller how much HE will
  give — now দুটো নিলে কত নেবেন? ("how much will you take for the two?").
- `task:bn:metro-ticket-esplanade` — the tutor fact named Kavi Subhash as the terminus; that station's
  status has been uncertain since 2025 — now "southbound trains, towards Kalighat and Tollygunge".
  ("India's first metro, 1984" was confirmed in the source; "Kalighat is the sixth stop" matches the
  Blue Line station order but was not re-opened.)

### culture.json

- `cult:bn:pohela-boishakh` — the procession is no longer officially the Mangal Shobhajatra: it was
  renamed in April 2025 and has been the Boishakhi Shobhajatra since 2026 — text updated, key term
  বৈশাখী শোভাযাত্রা added, old term relabelled, source added.
- `cult:bn:kacchi-biryani-old-dhaka` — the source does not say that biryani houses are named after
  the cook who founded them, nor that the change happened "over the twentieth century" — rewritten to
  what it does say (wedding dish of Old Dhaka; has largely displaced chicken pulao; versions named
  after shops such as Fakhruddin Biriyani).
- `cult:bn:the-kolkata-metro` — "first underground railway in India" → "India's first metro railway",
  the source's wording; date, river tunnel, Howrah station depth and ridership confirmed.
- `cult:bn:july-uprising-2024` — kept. Every statement was checked against the two cited articles
  (resignation and departure on 5 August 2024 after fifteen years; interim government under Muhammad
  Yunus; election held on 12 February 2026; the name "36 July"). Reworded neutrally and the United
  Nations estimate of deaths added, because an account that leaves it out is not neutral.
- `cult:bn:rabindranath-tagore` — "the first non-European to win a Nobel Prize" is false (Americans
  won earlier prizes) — now "the first non-European to win the Nobel Prize in Literature".
- `cult:bn:sylhet` — "about 95 per cent of British Bangladeshis" is in neither cited source — now
  "most British Bangladeshis have family roots in the Sylhet region", with a source that says so.
- Confirmed without change: Ekushey Book Fair, Coke Studio Bangla, Chattogram, Dhaka, the delta,
  adda, the Boro Match, Muhammad Yunus (through the election article).

### slang.json

Rule applied: an entry stays only if two independent sources could actually be opened.

- REMOVED `slang:bn:osthir`, `slang:bn:josh`, `slang:bn:murubbi-uhu-huhu`. All three are real and
  current, but their sources (Dhaka Tribune, Desh Rupantor, ITV, Daily Inqilab) answer HTTP 403 from
  the review environment and no second openable source was found (জোস has one: Wiktionary). They can
  be restored by someone who can open two sources; the exact spelling of the মুরুব্বি line also varies
  between outlets (উহু / উঁহু), which is a second reason not to teach it yet.
- `slang:bn:para` — source that could not be opened replaced by one that could; the "paranoid"
  etymology, which rested on the unopened source, removed.
- `slang:bn:khela-hobe` — `firstSeen` was 2013, but accounts of the coinage disagree (2013 in
  Wikipedia, 2016 in an interview with Shamim Osman) — `firstSeen` is now 2021, the year it became
  current, and the origin gives both dates; blocked source replaced; "critics have called it
  threatening" softened to what the sources support.
- `slang:bn:lyadh` — the idiom ল্যাদ খাওয়া is confirmed ("lyadh khawa (eating lyadh)") by a second
  source, which replaces the restaurant article; both sources write the word in Latin letters, and
  the entry now says so.
- Confirmed with two openable sources each: fatafati, mama, sei, rizz, cringe, hebbi, nyaka, paka,
  natok-kom-koro-pio, antel.

### checkpoint.json

- Pseudoword গিম is a real, if rare, word (a dictionary gives "neck") — replaced by গিপ.

## What remains uncertain

- **ô / o after the first syllable.** The rule now in the README is the best-supported one, but no
  pronouncing dictionary could be opened online. Three words to put to a native-speaking teacher:
  সময় (`shômoy` here; `shômôy` in Wikipedia), মঙ্গল (`mônggol` here; some dictionaries give
  `monggol`), বেড়াতে (`bêṛate` here; Wiktionary has [beɽano]).
- **দেন / দেননি** (`dên`, `dênni`): follows দেয় [dæe̯], but Wiktionary's own entry for দেন has [den].
- **Nasalisation** after জ্ঞ and silent ma-phala, and **doubling before ra-phala** (ছাত্র), are real
  in careful standard speech and are deliberately not shown in `rom`.
- **Spelling variants in drill answers.** Bengali has many accepted pairs (করব / করবো, কখনো / কখনও,
  নিচে / নীচে, আরও / আরো). The drills now avoid or flag them, but the answer checker compares exactly.
  Folding these pairs in the Bengali answer normaliser would be the proper fix.
- **Tense in drills.** Where English "did" could be the Bengali simple past or perfect, the drill
  now carries "(simple past)". The model exam shows a drill without its grammar point, so a drill is
  only as unambiguous as its sentence, its English and its hint.
- **Culture notes not re-opened** (37 of 50) were read for plausibility only. Figures that move
  (speaker numbers, ridership, view counts, populations) are right as of the sources on 2026-12-27.
- **Ekushey Book Fair**: "every February" is the rule; whether the 2026 fair kept to February (the
  election was on 12 February) was not confirmed.
- **The three removed slang entries** and whether `সেই` / `প্যারা` are heard in West Bengal as well
  as Bangladesh (the pack says BD only).
- Task prices, fares, timetables and platform numbers are invented scenario facts, as intended.
