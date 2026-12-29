# Arabic pack — independent cross-check

**Date:** 2026-12-27 (the session ran past midnight UTC; the last slang sources were opened in the
first hour of 2026-12-28).
**Reviewer:** second, independent AI reviewer (not the authoring team). Still **not** reviewed by a
human teacher of Arabic.

`pnpm validate:content ar` → 0 errors (1 expected warning: `images.json` missing). No `imageId` was
touched; none was present when the files were edited.

## What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | all 60 points: 346 examples, 310 drills, 189 error pairs, every explanation | 13 strings in 11 points (6 substantive, 7 format) |
| `script.json` | all 63 units: forms, readings, notes, examples | 1 note |
| `sounds.json` | all 10 contrasts, 74 pairs | 1 pair replaced |
| `chunks.json` | all 100 chunks, notes and replies | 1 note added |
| `tasks.json` | all 40 tasks: goals, facts, information gap, 240 phrases, culture notes | 4 strings in 4 tasks + 1 culture note |
| `culture.json` | all 50 notes and key terms; sources of 16 notes opened | 2 notes |
| `slang.json` | all 16 entries; sources opened for all 16 | 8 entries |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences, 9 prompts | 1 pseudoword |
| `README.md` | conventions | 3 one-line additions |

How, beyond reading every string:

- **MSA vowelling.** Every vowelled MSA string was machine-romanised from its tashkīl and compared
  word by word with the stated `rom` (no real mismatch found), and the romanisation was then read as
  Arabic. All ~650 verb-like vowelled forms were listed and checked one by one for stem vowels,
  mood endings, passives, hollow/defective shortening and liaison vowels (تَصِلِ، زُرْتُمُ، قُلِ…): all
  correct. All 150 words with medial or final hamza were checked against the seat rules, and every
  alif-initial word against hamzat al-waṣl: no errors. Tanwīn fatḥ is consistently on the letter
  before the alif. Citation forms are pausal by design.
- **Variety mixing.** A lint confirmed that no `egy` string carries vowel marks and no `msa`
  sentence has an unvowelled word; MSA-in-Egyptian strings occur only inside `commonErrors`, where
  they are labelled as the error.
- **Egyptian forms.** Negation (ما…ش / مش), بـ present, هـ future, عايز agreement, post-nominal
  demonstratives, in-situ question words and vowel shortening were re-derived for every Egyptian
  string. ج = g everywhere; ق = q only in il-qāhira, raqam, iqāma, tilqāʾi.
- **Drills.** One gap each (lint); answers checked for uniqueness given the English line.

## Changes (id — what was wrong — what it is now)

### grammar.json
- `gram:ar:negation-la-present` commonErrors[0] — the "wrong" form was لَسْتُ أَعْرِفُ, which is
  correct (literary) Arabic, cf. لَسْتُ أَدْرِي — now لَيْسَ أَعْرِفُ (really wrong); note reworded.
- `gram:ar:relative-clauses` commonErrors[0] and explanation — the "wrong" form was
  الكِتَابُ الَّذِي قَرَأْتُ, but Standard Arabic may drop an *object* pronoun — replaced by the
  preposition case (…أَسْكُنُ فِي → فِيهَا), where the pronoun is obligatory; the explanation now says
  "always after a preposition, normally for an object".
- `gram:ar:conditionals` examples[1] — result clause with سَـ had no فَـ, contradicting the rule
  stated in the same point — now فَسَنَذْهَبُ / fa-sa-nadhhabu.
- `gram:ar:kana` examples[1] — المَاضِي lacked its accusative fatḥa — now المَاضِيَ (pausal rom
  unchanged).
- `gram:ar:because-and-so` drills[3] — "اتأخرت ____ المواصلات" also accepts بسبب, taught in the same
  point — now a clause after the gap (اتأخرت ____ الدنيا زحمة) so that only عشان fits.
- `gram:ar:imperative` drills[5] — "Go straight ahead" also fits روح — English now "Walk straight
  ahead" (answer امشي).
- Format only (`wrong`/`right` not in the documented `Arabic — romanisation` form):
  `subject-pronouns` [2] (now a real sentence pair: ana adrusu wa-ana aʿmalu → adrusu wa-aʿmalu),
  `yes-no-questions` [0], `definite-article` [0] and [2], `idafa` [2], `past-tense-egy` [1],
  `future` [3].

### script.json
- `script:ar:egy-th-dh-z` — `rom` listed ḍ / ẓ for ظ but the note explained only ẓ — note now gives
  the everyday reflex ḍ (الضهر iḍ-ḍuhr). Examples (talāta, sanya, da, bi-ẓ-ẓabṭ) verified, kept.

### sounds.json
- `sound:ar:ta-vs-tta` pairs[2] — تَلّ / طَلّ: طَلّ "dew" is a rare literary word — replaced by
  فِتْنَة fitna / فِطْنَة fiṭna. The other flagged pairs (بَتّ / بَطّ, فَاتِر / فَاطِر) and all of
  `sound:ar:dhal-vs-zza` are real, attested MSA words and were kept.

### chunks.json
- `chunk:ar:egy-tasharrafna` — tasharrafna is used in Egypt, but the colloquial Form V shape is
  اتشرفنا itsharrafna (the pack's own grammar teaches it-) — text kept (the id is permanent), note
  added naming the variant. Checked against Wiktionary and university course material.
- `chunk:ar:egy-naiman` — correct as written; no change.

### tasks.json
- `task:ar:felucca-aswan` usefulChunks[2] — مركب is feminine in Egyptian; "للمركب كله" had masculine
  agreement — now للمركب كلها / li-l-markib kullaha.
- `task:ar:order-drinks-ahwa` usefulChunks[2] — "سكر إيه؟" (reads as "what sugar?") — now the
  waiter's real question سكرك إيه؟ sukkarak ēh?
- `task:ar:order-koshari` usefulChunks[0], `task:ar:deposit-dispute-alexandria` usefulChunks[4] and
  cultureNote — وسط romanised wisṭ; in Cairene wisṭ is the noun "middle, centre; waist" and the
  invariable adjective "medium / middle" is wasaṭ — now ṭabaʾ … wasaṭ, ḥall wasaṭ.
- Flagged tasks (`discuss-ramadan-series`, `hospital-er-cairo`, `fish-restaurant-alexandria`,
  `deposit-dispute-alexandria`): every Egyptian form re-derived (maʿagabitnīsh, bitbalghi,
  tirashshaḥīli, wiʾʿit, matkhabaṭitsh, bitiwgaʿha, baʿatt, saʿit-ha, hatḥawwilli, ʿayzīnu mashwi,
  ʾarūṣ / būri / gambari / singāri …) — correct; nothing else changed.

### culture.json
- `cult:ar:hajj` — "Around two million pilgrims in a typical year" is not on the cited page — now
  the page's own figures: about 1.7 million in 2026; record just over 3.1 million in 2012.
- `cult:ar:byblos` — "about 40 km north of Beirut" — source says about 42 km — corrected.
- `cult:ar:cairo-derby` — title counts confirmed (45 league titles including 2024–25; 12 CAF
  Champions League titles, the last in 2023–24; Al Ahly finished third in 2025–26). No change.
- Sources opened and claims confirmed without change: koshari (UNESCO, 20.COM 2025), 
  egyptian-arabic-reach, cairo-metro, arabic-coffee, world-arabic-language-day, darija, al-jazeera,
  falconry, nubian-pyramids, grand-egyptian-museum, umm-kulthum, copts, weekend-days.

### slang.json
- `slang:ar:yasta` — the "bro" sense rested on Wiktionary alone (the second page has only "Hey,
  driver!") — added a second source that states it (talkinarabic.com: usta "handymen, drivers …
  recently expanded to slang to include friends"); the old page kept as third source for the driver
  sense; origin now mentions Ottoman Turkish.
- `slang:ar:shlonak` — the Gulf masculine is shlōnik (Wiktionary, Arab America); shlōnak is Iraqi
  and Syrian, yet the `glf` example was romanised shlōnak — `rom` now "shlōnak? / shlōnik?", usage
  rewritten, example romanised hala, shlōnik? (also in the copy under `slang:ar:hala`).
- `slang:ar:hala` — regions supported by the two sources; only the shared example changed.
- `slang:ar:wasta` — EG was supported by neither cited page — added
  en.wikipedia.org/wiki/Corruption_in_Egypt as third source; regions kept.
- `slang:ar:dhubab-iliktruni` — AE supported by no opened page — removed from `regions`.
- `slang:ar:aash` — origin claimed the cheer "long live…!"; neither source says so — trimmed.
- `slang:ar:ishta` — the 1980s–90s dating was sourced only on another entry's page — that page
  added as third source and the wording aligned to it.
- `slang:ar:fashkh` — the intensifier sense was stated on neither cited page — added a page that
  states it ("very / extremely … slightly vulgar"); offensiveness 3 kept.
- Not added: يا عم, جدع, يا باشا, مية مية, كبّر دماغك. None could be properly double-sourced
  (Wiktionary only for باشا and جدع; one ArabicPod101 lesson only for مية مية and كبّر دماغك;
  nothing usable for يا عم).

### checkpoint.json
- pseudowords — دمخ is a real classical word (دَمَخَ; Damkh, a mountain) — replaced by دمظ.
- imitation — syllable counts rise smoothly from 4 to 19; no change.

### README.md
- Added the ḍ reflex of ظ, the wisṭ / wasaṭ convention, and a pointer to this file.

## What remains uncertain

- **wasaṭ vs wisṭ** — changed on the strength of the standard dictionary distinction as I know it;
  no online Egyptian dictionary could be opened to re-confirm (lisaanmasry.org is outside this
  session's network allowlist). A native check is advisable.
- **Slang sourcing is still thin.** `gamid`: the second page only lists the word as 1980s–90s youth
  slang without defining it. `fashkh`: the page that states the intensifier sense (talkpal.ai) is
  low-authority. `dhubab-iliktruni`: SA and QA rest on an Omani column's reference to "the Gulf
  crisis". `habibi`, `yalla`: EG is common knowledge, not stated on the cited pages.
- **Pseudowords on rare roots** — سموخ, طالف, يطسق / استطساق, وثاخة, مجافس, انخثال are not words, but
  their roots have marginal entries in classical lexicons, which could not be consulted online.
- **Formal sound-pair words** kept because they are real: بَتّ, جَحْد, هَال, فَذّ, مَنْذُور.
- `gram:ar:inna-and-sisters` drills[1] — rom "mughlaquni l-yawm" is the correct linked reading but
  the only place the pack shows tanwīn + linking vowel; left as is.
- **Culture**: 34 notes were read but their sources not re-opened (their claims match what I know).
  `cairo-derby` and `hajj` figures are date-sensitive; `cairo-metro`'s "about five million a day"
  is an undated infobox figure.
- **Tasks**: prices, timetables and fees are scenario values, as the README says; not verified.
- Stylistic judgements left alone: سَوْفَ لَا and sentence-initial فَقَطْ are marked "wrong" although
  both occur in modern prose; إِذَا + present is hedged ("normally") in its note.

## Conversational-track expansion — cross-check (2026-12-28)

**Reviewer:** second, independent AI reviewer (not the team that wrote the expansion). Still **not**
reviewed by a native speaker or a human teacher of Arabic. Scope: only what the expansion added
(`git diff fbb2572 -- content/ar/`). `pnpm validate:content ar` → 0 errors, 0 warnings. No `imageId`
and no `id` was touched.

### What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | the 13 new points: 78 examples, 77 drills, 45 error pairs, every explanation | 6 drills (1 rewritten, 5 hints), 2 explanations |
| `chunks.json` | the 64 new phrases with their notes, glosses and register labels | 2 notes, 1 gloss |
| `tasks.json` | the 36 new tasks (216 phrases, 8 culture notes, all facts) and all 229 variations on the 76 tasks (107 phrases) | 5 romanisations, 1 MSA sentence, 3 culture notes, 1 setting, 2 tutor facts |
| `README.md` | the expansion section | 1 sentence (points here) |

How, beyond reading every string against its romanisation and its English:

- **Egyptian forms** were re-derived one by one: every perfect and imperfect stem vowel, every
  suffixed form (ʾalli, ʾalūli, ʾalitlu, hanʾullaha, aʾulhalku, miḍayʾāki, mitargimāh, mamtik,
  ghalṭiti…), negation, bare verb after modals, participle agreement, and the gender of every
  "(to a man / to a woman)" note against the tutor character of its task.
- **Lints** over all 632 new strings: variety label present and equal to the task's; no vowel marks
  in `egy`, no unvowelled word in `msa`; one gap per drill in text and romanisation; variation ids
  unique; `targetGrammar` and `prerequisites` exist; a word-by-word map of Arabic form → romanisation
  across old and new material to catch inconsistent vowels; a search for long vowels left
  unshortened (two long vowels in a word, or a long vowel before two consonants).
- **MSA**: all 118 new vowelled strings read for stem vowels, mood, case, diptotes
  (عَمَّانَ، تُونِسَ، التَّذَاكِرَ، أَكْثَرَ), hamza seats and pausal romanisation: no error found.
- **Drills**: each of the 77 was tried against synonyms, other tenses, spelling variants and
  other agreements.
- **Facts** checked on the web today. Pages opened: the Wikipedia articles on Cairo Metro Line 2
  and Line 3 (station lists) and on Tunis village. Checked from search results only, without
  opening the pages: Mohamed Ali Street (The National, Egyptian Gazette, CairoScene 2025), Egypt's
  consumer law (Law 181 of 2018; Legal500, Mondaq, Ahram), drive times from Dahab (tour operators),
  and the use of حاج / مقدّس (Sada El Balad, Akhbarmeter).

### Changes (id — what was wrong — what it is now)

#### grammar.json
- `gram:ar:regrets-wishes` drills[1] — "____ لازم أكلمك قبل ما أجي" (answer كان): with a first-person
  subject كنت لازم is also said, so two answers fitted — now a third-person sentence,
  ____ لازم يكلمني قبل ما ييجي "He should have called me before he came", where only كان fits.
- `gram:ar:advice-should` drills[0] — the hint "begins with ال" also admitted الأحسن and الأفضل —
  now "begins with الم".
- `gram:ar:narrating-past-sequence` drills[0] — بعدها also fitted "one-word 'then'" — hint now adds
  "ending in ين".
- `gram:ar:egy-bare-imperfect` drills[3] — "Will you have coffee or tea?" also invites هتشرب — hint
  now says "the bare verb, no prefix".
- `gram:ar:emphasis-focus` drills[5] — هِيَ ____ سَاعَدَتْنِي also accepts مَنْ — hint now "the feminine
  relative pronoun".
- `gram:ar:certainty-degrees` explanation — "زمانه + past" was too narrow: it is as often followed by
  a participle — now "+ past or participle", with زمانه نايم.
- `gram:ar:egy-bare-imperfect` explanation — "after another verb" over-generalised (after شاف or
  سمع the verb keeps its بـ: شفته بيجري) and was wider than the point's own summary — now "after a
  verb of liking, trying or starting".

#### chunks.json
- `chunk:ar:egy-ya-hagg` — the note offered يا حاج / يا حاجة for any "older" man or woman. The title is
  a Muslim one (a Copt's equivalent is مقدّس) and it implies old age — note now limits it to clearly
  elderly people in everyday settings, says it is not used to someone known to be Christian and may
  displease someone who does not feel old, and gives يا فندم / حضرتك as the safe choice; gloss
  "older" → "elderly".
- `chunk:ar:egy-takhayyal` — تخيل takhayyal is said in Egypt but is the Standard shape (the pack's
  own grammar teaches it- for this pattern) — text kept (the id is permanent), note now names the
  colloquial اتخيل itkhayyil / اتخيلي itkhayyili. Same treatment as `egy-tasharrafna` in the first
  round.

#### tasks.json
- `task:ar:machine-translation-seminar-muscat` usefulChunks[2] — لَيْسَتْ نَقْلَ … بَلْ نَقْلُ …: the case of
  the word after بَلْ when it follows the predicate of لَيْسَ is a known point of doubt (nominative as the
  predicate of an understood هِيَ, or accusative by coordination) — now
  بَلْ هِيَ نَقْلُ مَعْنًى وَثَقَافَةٍ, where the nominative is beyond dispute.
- `task:ar:tourism-luxor-west-bank` cultureNote — said that "the other ancient tombs and temples of
  Thebes" are on the West Bank; the temples of Karnak and Luxor are on the East Bank, in the town —
  corrected.
- `task:ar:music-talk-oud-workshop` cultureNote and setting — "ouds are still made by hand in
  workshops there" overstated it: reports from 2022–2025 describe only a handful of makers left —
  now "the trade has shrunk, but a few workshops there still make ouds by hand"; "in old Cairo"
  (easily read as the district of Old Cairo, which is elsewhere) → "in the historic centre of Cairo".
- `task:ar:phones-in-schools-rabat` cultureNote — claimed that universities across the Arab world
  discuss public questions in Standard Arabic, which is not generally true — now limited to Arabic
  language institutes.
- `task:ar:trip-story-dahab` tutorFacts[0] — drive times stated flatly; operators give 1½–2 hours
  for the Coloured Canyon, and one gives about three hours to Mount Sinai including pick-ups — now
  "about" in each case, and "the minibus leaves at 11 pm".
- `task:ar:city-or-countryside-fayoum#with-a-child` — Fayoum city "forty minutes away" from Tunis
  village is optimistic — now "the best part of an hour away".
- Romanisation: `task:ar:food-from-home-host-kitchen` bitiṭbukhi → bituṭbukhi (the pack writes
  tuṭbukh, tuʾʿud, nukhrug); `task:ar:problem-solved-barber-luxor` and `task:ar:remote-work-new-cairo`
  yōmēn → yomēn; `task:ar:pharmacy-aswan#for-a-friend` zōrha → zorha;
  `task:ar:cancelled-flight-sharm` hatfūtni → hatfutni (long vowels shortened as the README requires,
  cf. kitabēn, betna, fatni).

### The first team's "least sure" list — findings

- `emphasis-focus` errors: ده اللي أنا عايز (no resuming pronoun) and الفيلم ده، شفت مرتين are wrong in
  Cairene; هل in a colloquial question is a variety error, labelled "(in conversation)". Kept.
- `reported-questions-requests`: سألني إن أنا ساكن فين is wrong; ʾalli / ʾalūli / ʾalitlu are right. Kept.
- `certainty-degrees`: زمانه / زمانهم zamanhum and مظنش maẓunnish are right (explanation widened, above).
- `indefinites-nobody-nothing` errors: محدش مجاش is grammatical only as a double negative ("nobody
  failed to come"), so it is wrong for the meaning stated; مشفتش محدش is simply wrong. Kept.
- `purpose-result`: فـ "so" is normal in Cairo speech. Kept.
- Phrases: `egy-ya-basha` (man to man, not formal, not to women), `egy-rabbina-yisahhil`,
  `egy-makhadtish-bali`, `egy-sahih` — notes true as written. `egy-ya-hagg`, `egy-takhayyal`: above.
- `buy-metro-ticket#change-of-line`: correct — Sadat → Mohamed Naguib → Attaba on Line 2 towards
  Shubra El Kheima; then Bab El Shaaria, El Geish, Abdou Pasha, Abbassia on Line 3 towards Adly
  Mansour; six stops. The base task's "Giza is six stops away" is right too.
- `problem-solved-barber-luxor` cultureNote (أسطى): true. Kept.
- `refund-refused-phone-shop-cairo`: nothing is stated as law — the 14 days are the wording on the
  shop's receipt — and it agrees with Law 181 of 2018 (14 days; 30 for a defect). Kept.
- `misunderstanding-colleague-garden-city`: miḍayʾāki, mitargimāh are right.
  `double-booking-matruh`: bitṭull, atniʾil are right.

### What remains uncertain

- **لو for "whether"** (سألتها لو عايزة…, `reported-questions-requests`) is everyday Cairene today but
  some speakers prefer إذا كان; a native check would settle whether to name both.
- **أحسن + bare verb** for "you'd better" (`advice-should`) is said, but the same word also means
  "lest" (خد بالك أحسن تقع); الأحسن would be unambiguous.
- **هكمل دراسة** (`future-plans-aswan-corniche`) — هكمل دراستي is the commoner wording. Left.
- **liltēn** (new phrase in `bad-line-camp-booking-nuweiba`, copied from the first round) shortens ē
  to i, where the README's rule gives e (retni, betna). Left, to match the older string.
- **li-itnēn**, **fi iskindiriyya**: written with both vowels, as the README prescribes; in speech
  they run together (litnēn, fi-skindiriyya).
- `task:ar:flat-share-interview-agouza`: the flatmates are two women and the sample phrases are in
  the masculine. Flat-shares in Egypt are normally single-sex and landlords often insist on it; the
  task does not say the learner is a man, so nothing was changed, but a native reviewer should decide
  whether to say so in the task.
- Culture notes kept on general knowledge, not on an opened source: offering food on a train,
  تيتة for a friend's grandmother, cultural radio programmes in Standard Arabic.
- Medical, banking, airline and visa details in `tutorFacts` are scenario values, as the README says.
- The Saint Catherine drive time and the 8-pound metro fare are date- and operator-dependent.

## Task variations, second reading (2026-12-29)

A second AI reader, not the author, read the goal steps, facts, roles, reworded twists and new
phrases written for the variations on this date. Still not read by a native speaker.

### What was checked

- All 160 new phrases: variety and register, vowels, case endings and shadda (the MSA ones), gender of
  the speaker and of the person addressed and its "(man speaking)" / "(to a woman)" note, the English,
  and the romanisation word by word against the rest of the pack.
- All 226 sets of steps, 86 `factsReplace` sets, 18 `tutorRole`s and the reworded twists, each against its
  own twist and goal. Where the base facts still apply, those were read with the variation's own.
- By script: one variety per task, no vowel marks in `egy`, no unvowelled `msa` phrase, and no phrase
  given two different romanisations (apart from عندك, which differs by gender).

### Changes (`tasks.json`)

- `screen-time-children-heliopolis#switch-sides` — المنع خالص صعب: خالص cannot qualify a noun, so it read
  as "banning is completely hard" — now المنع التام صعب, il-manʿ it-tāmm ṣaʿb.
- `buy-fruit-market#no-mangoes-today`, `pharmacy-aswan#sunburn` — معايا مية جنيه بس was spelt with the
  free form but romanised mīt — now ميت جنيه, the form used before a noun (as in ميت ألف نسمة).
- `car-or-metro-traffic-jam#switch-sides` — مش وحشاك → مش واحشاك: the participle keeps its alif in the
  pack's spelling (واحشني). Romanisation unchanged.
- `visa-extension-cairo#passport-not-ready`, and the older phrase in `reschedule-meeting-work#slides-not-ready`
  — مخلصش makhiliṣsh → makhliṣsh: the unstressed i drops, as in mafhimtish, masmiʿtish.
- `city-or-countryside-fayoum#switch-sides` — الوحدة "loneliness" il-waḥda → il-wiḥda, the Cairo form.
- `buy-fruit-market#no-mangoes-today` — عايز كيلو جوافة… lacked "(man speaking)" — added.
- `cancelled-flight-sharm#medicine-in-checked-bag` — the last step asks whether the bag can be checked in
  again, and no fact answered it — the fact now says until 10:30 pm, with the seat kept (a scenario value).

No step, role or twist needed changing. `job-interview-abu-dhabi#a-gap-in-the-cv` was read and left alone;
no fault was found in it.

### What remains uncertain

- **il-wiḥda** for loneliness: changed from knowledge of Cairo speech, not from a dictionary opened today.
- **sakanti** (سكنتي) in `flat-share-interview-agouza#you-choose-the-flatmate`: sikinti is also said.
- **nīliyya** (رحلة نيلية) keeps a long first vowel that the README's shortening rule would make niliyya
  (cf. mizaniyya, tagribiyya). It copies the base task's phrase, so both were left.
- **mabiyiʾdarsh, mabiyiwṣalsh**: the pack writes both i's (mabiyiʾfilsh); in fast speech the first drops.
- Seven base phrases with عايز (koshari, ahwa, fruit, kiosk, train tickets, SIM card, clinic) carried no
  "(man speaking)"; the mark has been added.