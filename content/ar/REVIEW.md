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
