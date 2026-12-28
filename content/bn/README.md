# Bengali (বাংলা) content pack

Authored 2026-12-27 and cross-checked by a second, independent reviewer on the same day (see
`REVIEW.md` for what was checked, changed and left open). AI-drafted and AI-cross-checked, not yet
reviewed by a native-speaking teacher: corrections by pull request are welcome.

## Variety

Standard Colloquial Bengali (চলিত ভাষা), the written and broadcast standard shared by Bangladesh
and West Bengal. Where the two standards use different everyday words, the item carries
`variety: "bd"` (Bangladesh) or `variety: "wb"` (West Bengal, also Tripura), or the difference is
explained in a `note`:

| Meaning | bd | wb |
| --- | --- | --- |
| water | পানি | জল |
| hello | আসসালামু আলাইকুম | নমস্কার |
| invitation | দাওয়াত | নিমন্ত্রণ |
| bath | গোসল | স্নান |
| breakfast | নাস্তা | জলখাবার |
| elder sister / brother (address) | আপা / ভাই | দিদি / দাদা |
| twenty | বিশ | কুড়ি |
| three, four (things) | তিনটা, চারটা | তিনটে, চারটে |
| with | সাথে (also সঙ্গে) | সঙ্গে |

Tasks set in Bangladesh use the `bd` words and tasks set in India use the `wb` words. Grammar
examples use forms common to both wherever possible (দুটো for "two"; -টা after other numbers).
Colloquial Dhaka-area forms (নাই, হইছে, করতেছি) appear only where they are the point, in slang
entries and notes, and are labelled.

Spelling follows the Bangla Academy standard: করো / বলো for the তুমি present and command, but
করছ, করেছ, আছ; করব, করল, করত without a final ো; ভালো, মতো, কোনো, হলো, কখনো, এখনো, আরও.
The letters ড়, ঢ়, য় are stored as single code points (U+09DC, U+09DD, U+09DF), and ো / ৌ as
single signs.

## Romanisation (`rom`)

`rom` is given on every Bengali string. It is the pronunciation-based romanisation used in the
English Wikipedia articles "Bengali grammar" and "Bengali language" (ô, ê, sh, chh, with dotted
retroflexes), applied strictly by sound. It is NOT a letter-for-letter transliteration (IAST /
ISO 15919) and it is not the Wiktionary scheme.

| Sound | rom | Written | Example |
| --- | --- | --- | --- |
| open o [ɔ] | ô | inherent vowel অ | ঘর ghôr, অনেক ônek |
| closed o [o] | o | ও, ো, and the inherent vowel when it is said [o] | ভালো bhalo, করি kori, গরম gôrom, ছোট chhoṭo |
| [a] | a | আ, া | আমি ami |
| [e] | e | এ, ে | দেশ desh |
| [æ] | ê | এ, ে in some words; অ্যা, ্যা | এক êk, দেখা dêkha, ব্যাংক bêngk |
| [i], [u] | i, u | ই ঈ, উ ঊ (length is not marked) | নদী nodi |
| [oi], [ou] | oi, ou | ঐ, ঔ | বৈশাখ boishakh |
| nasal vowels | ã ĩ ũ ẽ õ ễ | ঁ | চাঁদ chãd, হ্যাঁ hễ |
| stops | k kh g gh · ch chh j jh · t th d dh · p ph b bh | | ছবি chhobi, ফল phôl |
| retroflex | ṭ ṭh ḍ ḍh, flap ṛ ṛh | ট ঠ ড ঢ, ড় ঢ় | টাকা ṭaka, বাড়ি baṛi |
| [ʃ] | sh | শ, ষ, and স in native words | সকাল shôkal, ভাষা bhasha |
| [s] | s | স in স্ত স্থ স্ন স্প স্ক স্ট and in loanwords; শ in শ্র | রাস্তা rasta, বাস bas, শ্রাবণ srabon |
| [ŋ] | ng | ঙ, ং | বাংলা bangla, সঙ্গে shôngge |
| [dʒ] | j | জ and য | যাই jai |
| glide | y | য় (ওয়া is written oa, or wa in loanwords) | মেয়ে meye, খাওয়া khaoa |

Conventions worth knowing:

- A silent inherent vowel is simply not written (কলম kôlom, not kôlômô).
- Conjuncts are written as they sound: ক্ষ kh / kkh, জ্ঞ g / gg, ya-phala and ba-phala as doubling
  (অন্য onno, বিশ্ব bissho), হ্ম mh, visarga as doubling (দুঃখ dukkho).
- ফ is always written ph, whether a speaker says [pʰ] or [f].
- Verb homographs are distinguished by sound: করে kôre "does" / kore "having done"; দেখে dêkhe
  "sees" / dekhe "having seen"; বলে bôle "says" / bole "having said".
- Sentences are capitalised and punctuated like the Bengali; single words are lower-case.

### ô or o? The inherent vowel after the first syllable

Spelling does not show whether an inherent vowel is open ô [ɔ] or closed o [o], and reference works
disagree for non-initial syllables (Wiktionary's automatic IPA and the romanisation in Wikipedia's
"Bengali grammar" often keep ô where speakers say o). The pack follows the standard (প্রমিত)
pronunciation taught in Bangladesh and described by the Bangla Academy, in which open ô is at home
in the FIRST syllable and a later inherent vowel is normally closed. The rules, in order:

1. **First syllable:** ô, but o before i or u in the next syllable (অতিথি otithi, বলুন bolun), before
   ক্ষ, জ্ঞ or a ya-phala (লক্ষণ lokkhon, অন্য onno), and in a first syllable written with ra-phala
   (প্রথম prothom, ব্রহ্ম bromho).
2. **Later syllables:** o. So কলম kôlom, গরম gôrom, শহর shôhor, **সময় shômoy**, বয়স bôyosh;
   **শিক্ষক shikkhok**, **সুন্দর shundor**, **দিবস dibosh**, অধ্যাপক oddhapok, শ্রাবণ srabon; and always o
   at the end of a word after a conjunct (যুদ্ধ juddho, ছাত্র chhatro).
3. **ô is kept later in a word** in three cases: (a) in final -অয় when the syllable before it
   has no ô: বিষয় bishôy, বিজয় bijôy, পরিচয় porichôy, নিশ্চয় nishchôy, হৃদয় hridôy (but সময় shômoy,
   rule 2); (b) in the first syllable of a word or root that keeps its own shape inside a compound
   or after a prefix: নববর্ষ nôbobôrsho, একমত êkmôt, একদম êkdôm, ফুটবল phuṭbôl, উৎসব utshôb, সম্ভব
   shômbhôb, কাগজপত্র kagojpôtro, সময়মতো shômoymôto; (c) in a handful of loanwords and learned
   words where a closed syllable keeps it: মুহাম্মদ muhammôd, সৈকত shoikôt, নিরাপত্তা nirapôtta, স্বাগতম
   shagôtom.
4. Verb forms follow the stem-vowel rules in `gram:bn:verb-stem-vowel-shift` (করে kôre / kore).

Evidence used by the reviewer (2026-12-27): the standard pronunciations printed for exam candidates
in Prothom Alo ("৫০টি শুদ্ধ উচ্চারণ": অধ্যাপক ওদ্‌ধাপোক্, উদাহরণ উদাহরোন্, শ্রাবণ স্রাবোন্, ব্রাহ্মণ
ব্রাম্‌হোন্, চর্যাপদ চোর্‌জাপদ্), and Radice's rule of thumb as summarised by R. Ishida
(r12a.github.io/scripts/beng/bn): two inherent vowels in a row are "usually ɔ…o", and the vowel is
always o at the end of a word after a conjunct. One word is still open: মঙ্গল is written mônggol
here, but some pronouncing dictionaries give monggol.

Two deliberate simplifications: the slight nasalisation that careful speakers give a vowel after
জ্ঞ or a silent ma-phala (পদ্মা, আত্মা, স্মরণ) is not marked, and the doubling of a consonant before
ra-phala inside a word (ছাত্র, strictly chhattro) is not written.

Note for the data pipeline: `src/lang/indic.ts` and the generated lexicon use the Wiktionary scheme
(o / ō, ś, c / ch, ẏ), so a lexicon `rom` and an authored `rom` for the same word will look
different until one is converted.

## Files

| File | Notes |
| --- | --- |
| `grammar.json` | 63 points, A1 to B2 (A1 21, A2 22, B1 13, B2 7), each with prerequisites, typical English-speaker errors and cloze drills. A hint in brackets after a drill's English ("(simple past)", "(doubled word)", "(everyday classifier)") is there to make the stated answer the only one that fits. |
| `script.json` | 119 units in teaching order: vowels, vowel signs, consonants by group, ং ঃ ঁ ্, ya-/ra-/ba-/ma-phala and reph, irregular vowel joins (গু রু শু হু), 39 common conjuncts, numerals. A vowel sign's `symbol` is the bare combining sign. |
| `sounds.json` | 7 contrasts, 7 to 9 real-word minimal pairs each. |
| `chunks.json` | 100 formulaic phrases with register, function and usage notes. |
| `tasks.json` | 40 tasks (A1 12, A2 12, B1 10, B2 6); 24 set in Bangladesh, 16 in India (Kolkata, West Bengal, Tripura). Prices and times in `tutorFacts` are invented for the scenario. |
| `culture.json` | 50 notes; every `sources` URL was opened by the authors on 2026-12-27, and the reviewer re-opened the sources of 13 notes. |
| `slang.json` | 13 entries, each with two sources from different sites that the reviewer could open on 2026-12-27. Three first-draft entries (অস্থির, জোস, মুরুব্বি মুরুব্বি) were removed because their sources could not be opened; see `REVIEW.md`. |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences (4 to 18 syllables), 10 prompts. |

## Main references

Checked online while writing (2026-12-27):

- English Wikipedia: [Bengali grammar](https://en.wikipedia.org/wiki/Bengali_grammar) (verb
  paradigms, postpositions, classifiers, romanisation),
  [Bengali language](https://en.wikipedia.org/wiki/Bengali_language),
  [Bengali alphabet](https://en.wikipedia.org/wiki/Bengali_alphabet).
- English Wiktionary Bengali entries, through the [kaikki.org](https://kaikki.org/dictionary/Bengali/)
  extract: used to check spellings, glosses and pronunciations of the words in this pack and to
  screen the pseudowords.
- UNESCO Intangible Cultural Heritage lists; other sources are cited on each culture and slang entry.

Standard works the descriptions are meant to agree with (not consulted online; a reviewer
should check against them):

- Hanne-Ruth Thompson, *Bengali: A Comprehensive Grammar* (Routledge).
- William Radice, *Teach Yourself Bengali* / *Complete Bengali*.
- Bangla Academy, প্রমিত বাংলা বানানের নিয়ম (standard spelling rules), and the Bangla Academy
  pronouncing dictionary for the ô / o rules.

## Conversational-track expansion (2026-12-28)

Added by the Bengali conversational-track team to take the intermediate material deep enough for
several hundred conversations. AI-drafted and self-checked in a second pass; **not yet seen by the
independent reviewer or by a native-speaking teacher**. Nothing that existed was changed, reordered
or removed: new entries are appended at the end of each file, and the only change to the 40
original tasks is the new `variations` field. `imageId` fields and `images.json` were not touched.
The counts in the "Files" table above are those of the first round; the totals now are:

| File | Added | Total now |
| --- | --- | --- |
| `tasks.json` | 36 tasks, and 3 `variations` on every task old and new (228 in all) | 76 tasks: A1 12, A2 16, B1 28, B2 20; 45 set in Bangladesh, 31 in India |
| `grammar.json` | 15 points (B1 9, B2 6) with 86 cloze drills | 78 points: A1 21, A2 22, B1 22, B2 13 |
| `chunks.json` | 60 set phrases (B1 51, B2 9) | 160 phrases |

### Tasks

Every new task carries `kind`, a `variety` (`bd` or `wb`, with that side's everyday words: পানি /
জল, বাসা / বাড়ি, কয়টা / কটা, ভাই–আপা / দাদা–দিদি), an information gap in `tutorFacts`, and three
variations. Prices, fares, times, names and timetables in `tutorFacts` are invented for the
scenario. A `cultureNote` is given only where the authors were sure of it; 11 new tasks have none.

- **Personal (12)** — A2: `daily-routine-with-a-neighbour-rajshahi`, `family-photos-in-sylhet`,
  `lunch-talk-about-food-salt-lake`, `hobbies-with-a-language-partner-siliguri`. B1:
  `explain-your-job-on-the-launch` (overnight launch, Dhaka to Barishal), `tell-about-a-trip-patenga`
  (Chattogram), `childhood-memories-in-the-village` (Bikrampur), `swap-songs-and-films-santiniketan`,
  `a-problem-solved-rabindra-sarobar` (Kolkata). B2: `future-plans-with-a-mentor-banani` (Dhaka),
  `how-home-has-changed-train-to-khulna`, `talk-through-a-decision-prinsep-ghat` (Kolkata).
- **Situations where something has gone wrong (14)** — B1: `double-booked-room-sreemangal`,
  `noisy-neighbour-upstairs-kasba` (Kolkata), `cancelled-train-at-njp` (Siliguri),
  `refund-refused-new-market-chattogram`, `injured-wrist-clinic-rajshahi`,
  `open-a-bank-account-motijheel` (Dhaka), `flat-share-interview-sylhet`,
  `organise-a-farewell-lunch-khulna`. B2: `clear-the-air-with-a-colleague-new-town` (Kolkata),
  `bad-line-call-to-a-driver-agartala`, `job-interview-chattogram`,
  `talk-a-neighbour-through-a-video-call-khulna`, `report-a-lost-phone-dhanmondi-thana` (Dhaka),
  `leaking-roof-landlord-agartala`.
- **Discussions (10)** — B1: `village-or-city-tea-stall-kushtia`, `cook-at-home-or-eat-out-kolkata`,
  `scooter-or-shared-auto-siliguri`, `screen-time-for-children-rajshahi`,
  `english-coaching-or-music-school-agartala`. B2: `work-from-home-proposal-karwan-bazar` (Dhaka),
  `tourism-in-santiniketan`, `big-wedding-or-small-chattogram`, `stay-or-go-abroad-sylhet`,
  `mixing-english-into-bengali-nandan` (Kolkata).

Variations change what has to be negotiated (the thing is sold out, the budget is smaller, a third
person joins, the other side misunderstands, the roles are reversed); personal tasks get a new angle
(five or ten years ago, the other person's story, a disagreement); every discussion has a
`switch-sides` variation. A variation gives a new `goal` or `successCriteria` only where the twist
changes them, and extra `usefulChunks` only where it needs language the base task does not supply.

### Grammar

The 63 existing points already covered the conditional, the habitual past, যে-clauses, the basic
compound verbs, the relative pairs and concession. The 15 new points take up what conversation at
B1–B2 needs beyond them:

| id | Level | What it adds |
| --- | --- | --- |
| `narrating-past-events` | B1 | which past form does which job in a story; sequencing words; -তে লাগল |
| `advice-and-should-have` | B1 | উচিত / উচিত নয় / উচিত ছিল, -লে ভালো হয়, -লে পারো, না করাই ভালো |
| `softening-requests` | B1 | একটু, coaxing না, the future and পারবেন as requests, … করা যাবে?, future commands |
| `tag-questions-and-checking` | B1 | তাই না?, … তো?, … নাকি?, বুঝি, মানে … ? |
| `compound-verbs-dewa-newa` | B1 | দেওয়া "for someone else" against নেওয়া "for oneself"; দেখা "try"; রাখা "ahead of time" |
| `change-over-time` | B1 | হয়ে গেছে, বেড়ে / কমে / বদলে গেছে, আগের চেয়ে, এখন আর … না, দিন দিন |
| `preferences-and-finer-comparison` | B1 | বেশি পছন্দ, -ই ভালো, ততটা … না, যত … তত, -র তুলনায় |
| `seeming-and-appearing` | B1 | মনে হচ্ছে, দেখে / শুনে মনে হয়, দেখাচ্ছে, লাগছে |
| `plans-and-intentions` | B1 | ভাবছি, -র ইচ্ছা আছে, … বলে ঠিক করেছি, -র কথা, -তে যাচ্ছিলাম |
| `quotative-bole` | B2 | বলে after quoted words, thoughts, decisions and names; reported questions and requests |
| `compound-verbs-sudden-and-unplanned` | B2 | ফেলা, ওঠা, পড়া, বসা as "couldn't help it / suddenly / rashly"; হয়ে ওঠেনি |
| `cause-and-consequence-linkers` | B2 | যেহেতু, the verbal noun + -য়, ফলে, কাজেই, নইলে, -তে গিয়ে, বলেই |
| `contrast-linkers` | B2 | অথচ, বরং, -র বদলে, না + participle, তা নয়, উল্টো, অবশ্য |
| `correlatives-time-and-whatever` | B2 | যতক্ষণ … ততক্ষণ, যতক্ষণ না, যখনই, যেই … অমনি, যেভাবে, য-word + -ই … না কেন |
| `degrees-of-obligation` | B2 | -তে হবে through the tenses, -তেই হবে, না করলেও চলবে, উপায় নেই, বাধ্য হয়ে; "must not" |

Examples use words common to Bangladesh and West Bengal. Each drill was tested for a second
acceptable answer (another tense, another politeness level, a synonym, a variant spelling); where
one existed, the sentence was changed or a hint was put in brackets after the English, as in the
first round: "(polite; future)", "(the verb that means 'sit')", "(standard spelling, no final ো)",
"(not থেকে or তুলনায়)". No drill or "wrong" example rests on an accepted spelling pair (করব / করবো,
হল / হলো, কখনো / কখনও). Every `commonErrors.wrong` is either ungrammatical or, where it carries a
note in brackets, grammatical only with a different meaning from the one intended.

### Set phrases

Sixty phrases for holding a conversation together: taking and holding the floor, buying time,
getting round a missing word (এটা একটা জিনিস, যা দিয়ে …; … -এর উল্টো; অনেকটা … -এর মতো; ওই যে, কী
যেন বলে …), checking understanding, asking someone to rephrase, giving and softening an opinion,
agreeing, conceding and disagreeing politely, reacting, telling a story, changing the subject,
closing a visit or a phone call, and repairing a slip. `bhai-apa` (`bd`) and `dada-didi` (`wb`)
carry the note on who addresses whom with which kinship word on each side of the border, and
`tumi-korei-bolun` is the invitation to drop আপনি. The glue words আচ্ছা, তাই নাকি, মানে, তো, আসলে,
ঠিক আছে and একটু were already in the first hundred phrases and were not repeated.

### Romanisation of the new material

The scheme and the ô / o rules above were applied unchanged. Every new `rom` was compared, word by
word, with the romanisation the first round gave the same word (1,575 distinct words) and, for the
628 word forms that are new, checked by hand against the rules. Decisions a reviewer should know of:

- Verb forms follow `gram:bn:verb-stem-vowel-shift`: বলে bôle "says" / bole "saying, because,
  called"; পড়ে pôṛe "comes to (a sum)" / poṛe "having fallen"; চলে chôle "will do" / chole;
  commands করো kôro, ধরো dhôro, পরো pôro, দেখো dêkho; causatives keep the low vowel (দেখাচ্ছে
  dêkhachchhe, সরানো shôrano, করানো kôrano).
- New words with ô after the first syllable, all under rule 3: compounds and prefixed words
  একসঙ্গে êkshôngge, ঠিকমতো ṭhikmôto, মারধর mardhôr, প্রসঙ্গে proshôngge, পরিকল্পনা porikôlpona,
  পরিবর্তন poribôrton, আড়ম্বর aṛômbor; loanwords ত্রিপল tripôl, মোহাম্মদপুর mohammôdpur.
- The negative prefix অ- keeps ô even before i or u, as অসুবিধা ôshubidha did already: অস্থির
  ôsthir, অব্যবস্থা ôbbêbostha. Otherwise rule 1 applies: অগ্রিম ogrim, অমনি omni, অনুরোধ onurodh,
  কবজি kobji, রসিদ roshid.
- বদলে is bôdle as the participle of বদলানো ("having changed": বদলে গেছে, বদলে দিন) and bôdole as
  the postposition "instead of" (ভাতের বদলে, তার বদলে), which is the noun বদল + -এ.
- Before a ya-phala or ক্ষ the first vowel is o: সংখ্যা shongkha, সংক্ষেপে shongkhepe, ভবিষ্যৎ
  bhobisshot; নিজস্ব is written nijossho.
- Loanwords keep s and their own vowels: মেসেজ mesej, ভিসা bhisa, লাইসেন্স laisens, সিএনজি sienji,
  কপি kôpi (like কফি kôphi), অটো ôṭo; -ওয়ালা is -wala as in রিকশাওয়ালা (বাড়িওয়ালা baṛiwala);
  মিটিংয়ের is written miṭinger, as it is said. জিজ্ঞেস is jiggesh.

### What a reviewer should look at first

- **ô / o in the words listed above**, especially bôdole, shongkha / shongkhepe, nijossho,
  proshôngge, aṛômbor, tripôl and kobji: no pronouncing dictionary was available.
- **Whether three "wrong" examples would really be rejected by every speaker**: তোমাকে বিশ্রাম নেওয়া
  উচিত (`advice-and-should-have`), আপনি কলকাতায় থাকেন, থাকেন না? (`tag-questions-and-checking`),
  and যত পড়ি, যত ভালো লাগে (`preferences-and-finer-comparison`).
- **Drills that depend on their hint** to exclude a second answer: `softening-requests` (না
  against তো; যাবে against যায়), `compound-verbs-dewa-newa` and
  `compound-verbs-sudden-and-unplanned` (the choice of second verb), `contrast-linkers` (উল্টো
  against বরং), `quotative-bole` (যেন against যাতে; বলে against নামে).
- **Local detail in `tutorFacts` that is true to life rather than invented**: the refund rule for a
  cancelled train in `cancelled-train-at-njp`, the general diary procedure in
  `report-a-lost-phone-dhanmondi-thana`, the documents asked of a foreigner in
  `open-a-bank-account-motijheel` (presented as "this bank asks for"), and the account of Khulna's
  economy in `how-home-has-changed-train-to-khulna`. They were written from general knowledge and
  were not checked against a source on the day.
- **Culture notes** on forms of address (কাকু, মেসোমশাই, মাসিমা, খালাম্মা, খালা for a cook, স্যার for a
  teacher), on the general diary, and on the UNESCO listing of Santiniketan (2023).
