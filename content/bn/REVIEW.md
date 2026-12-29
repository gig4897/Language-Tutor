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

# Conversational-track expansion — cross-check (2026-12-28)

Reviewer: second, independent AI reviewer (not the team that wrote the expansion). Not yet reviewed
by a native-speaking teacher. Scope: only what the expansion added (`git diff fbb2572 --
content/bn/`): 36 tasks, the 228 variations on all 76 tasks, 15 grammar points, 60 phrases.

`pnpm validate:content bn` after the review: 0 errors, 0 warnings. No id, no `imageId` and nothing
in `images.json` was touched. Nothing older than the expansion was changed except `variations`
entries.

## What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | the 15 new points: every explanation, all 90 examples, all 55 `commonErrors` pairs, all 86 drills (answer right; a second answer looked for in another tense, mood, politeness level, synonym, spelling variant and vector verb, reading each drill as the model exam shows it, without its grammar point) | 1 example replaced, 2 `commonErrors` notes and 1 `wrong` string, 1 explanation sentence, 13 drill hints |
| `chunks.json` | the 60 new phrases: wording, register label, literal gloss, usage note | 3 usage notes |
| `tasks.json` | the 36 new tasks in full; all 228 variations; every Bengali phrase in both (365 strings); `targetGrammar` ids, `kind`, `variety`; local facts | 1 phrase, 4 tutor facts, 2 culture notes; 58 variations given their own goal (33 of them with success criteria) |
| romanisation | all 600 new Bengali / `rom` pairs aligned token by token; the 628 word forms new to the pack read one by one against the README rules; homograph splits (করে, বলে, পড়ে, চলে, বদলে) checked in context | none |

Verb morphology (person and the three politeness levels, stem-vowel alternation, না / নি / নেই / নয়,
vector verbs, the -এ and -লে participles, future commands) was read form by form in every new
string: no wrong form was found. Spelling follows the pack's standard throughout (করব, হলো, ভালো,
মতো, কখনো, এখনো; কি for yes/no and কী for "what" in every one of the new strings). Bangladesh and
West Bengal words sit on the right side in every task.

## Substantive changes

### grammar.json

- `gram:bn:cause-and-consequence-linkers`, example 3 — অনুষ্ঠানটা ধরতে পারিনি is an English calque
  ("catch the event"; ধরা is what one does to a train or a bus) — now ফলে আমরা সময়মতো অনুষ্ঠানে
  পৌঁছাতে পারিনি, "as a result we did not get to the event in time".
- `gram:bn:advice-and-should-have` — the explanation and the first `commonErrors` note said that
  উচিত "never" takes the -কে form. The standard construction is certainly the possessive (তোমার
  যাওয়া উচিত; so the pack's own first round, and the linguistic literature consulted), but -কে by
  analogy with -তে হবে could not be shown to be unheard — now "not the -কে form" and "carrying it
  over to উচিত is not standard". The pair itself stays.
- `gram:bn:tag-questions-and-checking` — `wrong` example আপনি কলকাতায় থাকেন, থাকেন না? is not
  ungrammatical as two utterances — now marked "(as a tag)", and the note says that a repeated verb
  is heard as a second, separate question.
- Drills where a second answer fitted. Hints tightened (the sentences were sound):
  - `tag-questions-and-checking` drill 1 (এনেছ ____?): না? fitted as well as তো — now "(the one-word
    particle that expects yes and shows a little worry; not না)". Drill 2 (যাবে না ____?): বুঝি and
    তো fitted as well as নাকি — now "(one word: the surprised 'or what?'; not বুঝি or তো)". Drill 0:
    hint now says the tag is the fixed one, "literally 'that-so, no?'".
  - `compound-verbs-dewa-newa` drill 2: পৌঁছিয়ে দেব is as good as পৌঁছে দেব — hint now "the short
    form, without -িয়ে". Drill 4: the future command রেখো fitted — now "familiar command for now,
    not the future command". Drill 5: নেবেন fitted — now "the polite command, not the future".
  - `compound-verbs-sudden-and-unplanned` drill 4: হয়ে উঠল না is as natural as হয়ে ওঠেনি — hint
    "(one word: the -নি form)" added.
  - `cause-and-consequence-linkers` drill 2: the hint "(one word, beginning নই-)" gave the answer
    away — now "(one word; not না হলে / নাহলে or নয়তো)".
  - `contrast-linkers` drill 2: the hint named the stem বদল — now "(the everyday postposition; not
    পরিবর্তে or জায়গায়)". Drill 5: উলটো is an accepted spelling of উল্টো — hint now names the conjunct.
  - `softening-requests` drill 4 (দরজাটা ____ বন্ধ করবেন?): প্লিজ and কি fitted "the softening word" —
    now "the softening word that literally means 'a little'".
  - `cause-and-consequence-linkers` drill 3 (নামতে ____): the colloquial যেয়ে stands beside গিয়ে —
    hint now adds "the standard participle of যাওয়া".
  - `advice-and-should-have` drill 4 (বলে দেখলে ____): পারতে ("you could have") fitted — hint now
    "familiar; a suggestion for now, in the present".
- Checked and left: every other hint pins its answer without spelling it out (না against তো, যাবে
  against যায়, অথচ against কিন্তু, উল্টো against বরং, যেন against যাতে, বলে against নামে, the four
  vector verbs by their literal meanings). Hints of the kind "(verbal noun of যাওয়া + ই)" turn a
  drill into a test of forming the word, which is acceptable.

### chunks.json

- `chunk:bn:tumi-korei-bolun` — the note said the invitation "comes from the older or senior
  person". With বলুন the speaker is still saying আপনি, so this is what the YOUNGER person says to
  an older one ("you needn't call me আপনি") — note rewritten, with the mutual form between equals
  (আমরা তুমি করে বলি?) and the warning not to start saying তুমি to an elder uninvited.
- `chunk:bn:dada-didi` — "to most Bangladeshis দাদা means a father's father: say ভাই there" was
  loosely put — now: usual in West Bengal and Tripura; in Bangladesh used mainly among Hindus and in
  addressing them; in Muslim families, the majority there, দাদা is a father's father and the
  everyday forms are ভাই and আপা. (Source for the association: the culture note of Michigan State
  University's open textbook *Basic Bangla*.)
- `chunk:bn:bhai-apa` — added "or a little older", and that Hindu Bangladeshis are often addressed
  as দাদা and দিদি instead: follow what others call the person.

### tasks.json

- `task:bn:bad-line-call-to-a-driver-agartala`, variation `he-rings-you` — "the other road, by way
  of Bishalgarh" cannot be the alternative: Bishalgarh is on the ordinary road out of Agartala
  towards both Udaipur and Melaghar — now "by way of Melaghar and Kakraban … about 20 km longer"
  (Agartala–Melaghar 47 km, Melaghar–Udaipur 22 km by road).
- `task:bn:train-ticket-to-sylhet`, variation `a-day-later` — "a quarter of the fare deducted" is
  Bangladesh Railway's deduction 24 to 48 hours before departure; the learner holds a ticket for
  tomorrow morning — now "at less than a day's notice half the fare is kept back" (the published
  scale: 50 per cent refunded between 12 and 24 hours before departure).
- `task:bn:cancelled-train-at-njp` — the refund rule is right (automatic refund of e-tickets on a
  cancelled train; a counter ticket surrendered within three days) — wording made exact: "a train
  cancelled by the railway", "within three days of the scheduled departure".
- `task:bn:how-home-has-changed-train-to-khulna` — the closures are right (the newsprint mill shut
  in November 2002, the state jute mills on 1 July 2020), but the same report says that most
  shrimp-processing plants now stand idle and that the port has not brought the industry hoped
  for; "shrimp farming and the port at Mongla now bring in the money" claimed too much — now
  "people now look to shrimp farming and the port at Mongla for work".
- `task:bn:report-a-lost-phone-dhanmondi-thana` — procedure confirmed (a GD for a loss, free, with
  IMEI, phone number and model; theft is a different procedure); the culture note now adds that a
  GD can also be made through the police's online GD service.
- `task:bn:flat-share-interview-sylhet` — culture note is true (the মেস, the part-time cook) and
  carries no judgement; "a woman who comes in to cook … usually addressed as খালা" softened to "a
  part-time cook … often addressed as খালা".
- `task:bn:job-interview-chattogram`, variation `a-gap-in-your-record` — পরিবারের জন্য দিয়েছিলাম
  ("gave for the family") — now পরিবারকে দিয়েছিলাম.
- **Goals for variations.** The contract merges a variation's goal into the scenario and keeps the
  base goal when the variation has none. In 58 variations (44 on the original tasks, 14 on the new
  ones) the twist made the base goal impossible or irrelevant: buy kacchi when the kacchi has run
  out, a fare of 80 taka when the puller will not go below 100 with the extra stop, a room "during
  the fair" when the visit is now after it, opening a bank account when the conversation is about a
  swallowed card. Each now has its own `goal`, and 33 of them their own `successCriteria` where the
  base criteria could no longer be observed. Every figure in a new goal was checked against the
  variation's `tutorFacts` so that the goal can be reached. Twists, facts and phrases were not
  changed.
  Variations given a goal (an asterisk marks those also given success criteria):
  `rickshaw-to-new-market`: in-a-hurry, a-stop-on-the-way; `buy-mangoes-karwan-bazar`:
  only-200-taka; `phuchka-at-vivekananda-park`: doi-phuchka*; `metro-ticket-esplanade`:
  wrong-platform*, two-tickets-two-stops*; `hotel-check-in-coxs-bazar`: room-not-ready*,
  one-more-night*; `snacks-at-kamalapur-station`: no-cold-water; `small-talk-in-agartala`:
  his-grandson*; `train-ticket-to-sylhet`: a-day-later*, the-night-train*;
  `bargain-at-new-market`: it-does-not-fit, a-fixed-price-shop*; `cng-to-the-airport`:
  extra-for-luggage, wrong-terminal*, the-jam-is-not-moving*; `kacchi-in-old-dhaka`:
  kacchi-finished, a-friend-who-eats-no-meat, a-mistake-in-the-bill*; `prepaid-taxi-from-howrah`:
  a-long-queue*, extra-for-the-bags*, he-cannot-find-it*; `secondhand-books-college-street`:
  no-feluda-today, pages-missing, for-a-ten-year-old; `buy-a-sim-card`: one-week-only,
  still-no-signal*, data-used-up*; `guesthouse-in-santiniketan`: fully-booked*,
  beyond-your-budget, after-the-fair; `chat-on-the-train-to-bolpur`: what-you-do*;
  `complain-about-a-hotel-room`: a-noisy-wedding; `book-a-sundarbans-tour`: shorter-and-cheaper;
  `enrol-in-a-bengali-course`: after-the-deadline, which-level; `plan-a-night-of-pandals`:
  with-his-grandmother; `hire-a-car-to-neermahal`: he-asks-for-more-afterwards*;
  `wrong-item-delivered`: the-refund-has-not-come*, needed-by-friday; `recover-a-rental-deposit`:
  from-abroad; `interview-at-shaheed-minar`: live-on-the-radio;
  `raise-a-concern-at-the-para-club`: the-pandal-blocks-the-lane;
  `daily-routine-with-a-neighbour-rajshahi`: friday; `lunch-talk-about-food-salt-lake`:
  no-meat-or-fish*, she-found-it-bland*; `explain-your-job-on-the-launch`: easy-money*;
  `tell-about-a-trip-patenga`: she-does-not-believe-you*; `swap-songs-and-films-santiniketan`:
  she-dislikes-your-favourite*; `noisy-neighbour-upstairs-kasba`: a-party*, only-the-workman*;
  `injured-wrist-clinic-rajshahi`: no-better-after-ten-days*; `open-a-bank-account-motijheel`:
  the-machine-kept-your-card*; `organise-a-farewell-lunch-khulna`: thursday-is-impossible;
  `clear-the-air-with-a-colleague-new-town`: a-message-misread*;
  `talk-a-neighbour-through-a-video-call-khulna`: everything-goes-wrong*;
  `leaking-roof-landlord-agartala`: your-things-are-ruined*.

## The first team's "least sure" list

- **bôdole / bôdle** — right: the postposition is the noun বদল [bɔdol] + -এ, the participle is
  [bɔdle].
- **nijossho, proshôngge, aṛômbor, tripôl, kobji, miṭinger** — kept. They follow the README rules and
  agree with the standard pronunciations printed for exam candidates (জয়ধ্বনি জয়োদ্‌ধোনি for an
  inherent vowel before a doubled consonant; সংবাদপত্র শঙ্‌বাদ্‌পত্‌ত্রো for a root that keeps ô inside a
  longer word; কবিতা কোবিতা for o before i).
- **shongkha, shongkhepe** — kept, and still open: see below.
- **তোমাকে … উচিত**, **থাকেন, থাকেন না?** — see grammar changes above. **যত … যত** is wrong; kept.
- **Hint-dependent drills** — see grammar changes above.
- **Real-world detail** — Indian Railways refund: confirmed. General diary: confirmed. Khulna: the
  closures and the salinity are confirmed; the sentence on shrimp and the port was toned down (see
  above). Santiniketan on the UNESCO
  World Heritage List, 2023: confirmed. Bank documents: worded as "this bank asks for"; plausible
  (passport, work permit, employer's letter, nominee with photograph) but not checked against a
  bank. Flat-share culture note: true; softened as above.
- **`dada-didi`, `bhai-apa`** — rewritten as above.

## What remains uncertain

- **সংখ্যা `shongkha`, সংক্ষেপে `shongkhepe`.** The README rule (o before a ya-phala or ক্ষ) is here
  applied across ং. The standard lists do the same across a reph (চর্যাপদ চোর্‌জাপদ্, মর্যাদা
  মোর্‌জাদা), and সন্ধ্যা is shondha in the pack already; but Wiktionary has [ʃɔŋkʰa] and [ʃɔŋkʰep],
  gives both vowels for সন্ধ্যা, and ô is certainly heard. One entry in a pronouncing dictionary would
  settle both words; neither is a drill answer.
- **উচিত with -কে.** Treated as an error because it is not standard; whether a teacher would rather
  call it "heard but avoided" is a matter of wording. Thompson's grammar was not available.
- **Phrases to put to a native speaker** (all correct Bengali; the question is whether they are the
  most natural choice there): প্রথম পর্বটা দেখেই আমি আটকে গেছি for "hooked from the first episode"
  (`swap-songs-and-films-santiniketan`); তোমার সঙ্গে কখনো এ রকম হয়েছে? (`tell-about-a-trip-patenga`);
  তফাতটা এখানে যে … (`how-home-has-changed-train-to-khulna`); বিকেলে আপনার সময় হয়?
  (`daily-routine-with-a-neighbour-rajshahi`); টাকা কেটেছে, কিন্তু নোট বের হয়নি
  (`open-a-bank-account-motijheel`); কী যে বলি … glossed "How shall I put it" (`chunk:bn:ki-je-boli`;
  it is as often "I don't know what to say"). সত্যি বলতে কী is also written সত্যি বলতে কি.
- **Spelling variants in drill answers** are fenced off by hints (ইচ্ছা / ইচ্ছে, এখনো / এখনও, হতো /
  হত, উল্টো / উলটো, পৌঁছে / পৌঁছিয়ে, করিনি / করি নি), not by the answer checker, which still compares
  exactly. Folding these pairs in the Bengali answer normaliser remains the proper fix.
- **Sources.** The Indian Railways rule was confirmed from quotations of the official refund rules
  and two secondary sources; the official page itself answered HTTP 503 on the day. Bangladesh
  Railway's scale is as reported in March 2021 and may have changed. Scenario details that were not
  checked because they are the kind the brief allows to be invented or cannot be pinned down:
  prices, fares, timetables, platform numbers, the smart card and return tickets at Esplanade, the
  hours of the Sonajhuri market (today it runs on most days, though it is still known as the
  Saturday market).
- **`kind` on the 40 original tasks** is absent (which the contract reads as "situation"), although
  `debate-dhaka-traffic`, `pick-a-film-for-the-club` and `interview-at-shaheed-minar` are discussions
  and `small-talk-in-agartala`, `chat-on-the-train-to-bolpur` and `meet-the-host-family` are
  personal. Not changed: outside the scope of this review.
- **The 58 new variation goals** were written by the reviewer and checked against the facts, but not
  played.

## Task variations, second reading (2026-12-29)

An independent AI reader went through every goal step, fact, role, reworded twist and hint phrase
that had been added to the task variations that day: 139 new phrases, and the steps, facts and
roles of all 76 tasks against their own twist and against the task facts that stay in force. The
romanisation of the new phrases was also compared word by word with the rest of the pack: every
word that occurs elsewhere is written the same way here. **Still not read by a native speaker.**

Changed:

- `bargain-at-new-market` / it-does-not-fit, fact: the tailor "shortens sleeves", which does not
  help with a panjabi that is tight in one size and loose in the other; he now takes in a loose one
  (still 100 taka, one hour).
- `scooter-or-shared-auto-siliguri` / switch-sides: had no goal of its own, so it kept "persuade
  Pritam to wait", although here the learner is the one who wants to buy. Given its own goal and
  three steps.
- `english-coaching-or-music-school-agartala` / your-own-choice: একটা জিনিস শেখারই সময় (stress on
  "learning") → একটাই জিনিস শেখার সময় ("only one thing", as the English says).
- `cook-at-home-or-eat-out-kolkata` / switch-sides: যে সপ্তাহে … তখন → যে সপ্তাহে … সেই সপ্তাহে, the
  matching pair.
- `talk-through-a-decision-prinsep-ghat` / her-dilemma: চাকরিটা → প্রোমোশনটা; she already has the job.
  The English ("in your heart") was corrected too.
- Three variations fell back on the task's phrases although these contradict the twist, and now have
  their own: `interview-at-shaheed-minar` / schoolchildren (যেমন ধরুন → যেমন ধরো, since the step asks
  for তুমি / তোমরা), `buy-a-sim-card` / data-used-up (the first hint asked for a SIM card), and
  `see-a-doctor-in-salt-lake` / a-rash (the hints described the stomach upset).

`recover-a-rental-deposit` / no-photographs was read and not touched. Its phrase, facts and steps are
sound. One fault lies outside it: the task's `learnerRole` ("who has photographs from the day you
moved in") still reaches the tutor and contradicts the twist. A variation has no `learnerRole` of its
own, so the same happens wherever the learner changes places: `for-your-flatmate`,
`speaking-for-a-friend`, `you-do-the-choosing`, `as-a-witness` and several `switch-sides`.
(Settled afterwards: variations now have a `learnerRole`, set on 15 of them here.)

What remains uncertain, for a native speaker:

- The phrases written in this reading: ওষুধটা খাওয়ার পর গায়ে লাল লাল দাগ বেরিয়েছে; খুব চুলকোচ্ছে;
  ওষুধটা কি বন্ধ করে দেব? (Kolkata); আমার ইন্টারনেট প্যাকেজ শেষ হয়ে গেছে; ব্যালেন্স কীভাবে দেখব?
  (Dhaka); প্রোমোশনটা তুমি মন থেকে চাও? (Kolkata).
- Correct, but perhaps not the first choice in speech: ওই বয়সের ছোটরা (or বাচ্চারা); ওখানে কেমন কাটছে?
  without দিন; নগদ দিলে কিছু ছাড় আছে? (or ক্যাশে); পুরো ভাড়া দেওয়া আমার কাছে ন্যায্য মনে হচ্ছে না
  (a little formal); তাহলে কী ঠিক হলো, একবার বলুন and না হলে কারণটা পরিষ্কার করে বলুন (perhaps curt to
  a hotel manager).
- Kin term: মাসিমা for a friend's mother in Kolkata (কাকিমা is as common).
- Romanisation of loanwords: প্রবলেম prôblem (the ra-phala rule would give o) and অফিস ôphis.
- `choose-an-eid-holiday-trip` / tickets-sold-out: the tickets have sold out, but the scene is two
  weeks before the holiday and the task's facts say that they go on sale ten days before travel.
