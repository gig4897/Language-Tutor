# Hindi content pack (`content/hi`)

Authored 2026-12-27. Variety: **Standard Hindi in Devanagari**, with everyday Hindustani
(Urdu-origin words such as शुक्रिया, ख़ुश, ज़रूर) and Hinglish (टेंशन, टाइमपास, सॉरी) included where
that is what people actually say. Register is labelled on every chunk, task and slang entry.
Bambaiya (Mumbai) and Delhi slang are named as such in `slang.json`.

## Spelling conventions

- Modern standard spellings: गई, नई, लिए, चाहिए, जाएगा, आइए (not गयी, लिये, जायेगा).
- Nasal vowels take chandrabindu where there is room (हूँ, यहाँ, पाँच, हँसना) and anusvāra where
  a vowel sign sits above the line (में, हैं, नहीं). Homorganic nasals are written with
  anusvāra (हिंदी, अंदर, लंबा, ठंडा). `src/lang` folds these variants when checking answers.
- Nukta is written wherever it is pronounced or standard: ज़ फ़ always; ख़ ग़ क़ in common
  Perso-Arabic words (ख़ुश, ग़लत, क़ीमत).
- International digits in running text; Devanagari digits are taught in `script.json`.
- Sentences said differently by men and women are marked "(a man speaking)" etc. in `en`.
- All strings are NFC-normalised (nukta letters are base + U+093C).
- A vowel sign or other combining mark shown on its own (the `symbol` of a script unit, or in a
  note) is written on a dotted circle, ◌ U+25CC: ◌ा, ◌ि, ◌ँ. In English explanations, bold never
  starts in the middle of a Devanagari syllable (the ending is bolded in the romanisation instead).

## Romanisation (`rom`)

Every target-language string has `rom`. The scheme is the one English Wiktionary uses for
Hindi, because the generated lexicon and the fallback romaniser in `src/lang/indic.ts` use it
too, so a word reads the same wherever it comes from. Lower case throughout (Devanagari has
no capitals).

| Devanagari | rom | Notes |
| --- | --- | --- |
| अ आ इ ई उ ऊ | a ā i ī u ū | macron = long |
| ए ऐ ओ औ | e ai o au | ai, au are single open vowels in standard Hindi |
| ऋ / ृ | ŕ | said "ri" |
| ऑ / ॉ | ŏ | English loans: kŏfī, ḍŏkṭar |
| क ख ग घ ङ | k kh g gh ṅ | h after a consonant = aspiration |
| च छ ज झ ञ | c ch j jh ñ | c is the "ch" of *church* without the puff |
| ट ठ ड ढ ण | ṭ ṭh ḍ ḍh ṇ | underdot = retroflex |
| त थ द ध न | t th d dh n | dental |
| प फ ब भ म | p ph b bh m | |
| य र ल व | y r l v | |
| श ष स ह | ś ṣ s h | ś and ṣ both sound like English "sh" |
| क़ ख़ ग़ ज़ फ़ | q x ġ z f | |
| ड़ ढ़ | ṛ ṛh | retroflex flap |
| क्ष ज्ञ | kṣ gy | ज्ञ as pronounced in Hindi |
| ः | ḥ | |

- **Nasalisation.** A tilde marks a nasal vowel: ã ā̃ ĩ ī̃ ũ ū̃ ẽ õ, and a͠i a͠u (U+0360) for
  ऐं औं — हाँ hā̃, में mẽ, मैं ma͠i. Before a consonant, anusvāra after a short vowel or ā is the
  homorganic nasal (ṅ ñ ṇ n m): हिंदी hindī, रंग raṅg, लंबा lambā. After other long vowels and
  for chandrabindu it is a nasal vowel before voiceless sounds (पाँच pā̃c, फेंकना phẽknā) and
  a nasal consonant before voiced stops (नींद nīnd, करूँगा karūṅgā, चाँदी cāndī).
- **Schwa deletion** is applied: करना karnā, लड़का laṛkā, समझा samjhā, औरतें aurtẽ. The final
  inherent *a* is written only where it is heard: after consonant + y (सत्य satya) and after
  an obstruent + r/l/v (मित्र mitra), and in -iya (प्रिय priya).
- **Spelling, not casual pronunciation,** for यह yah, वह vah, बहुत bahut, कहना kahnā
  (said "ye, vo, bahot, kehnā"); the rule is taught in `script:hi:a-before-h`.
- About 25 words whose pronunciation no rule predicts were set by hand, e.g. दोपहर dopahar,
  असफल asaphal, इंतज़ार intazār, धन्यवाद dhanyavād, उदाहरण udāharaṇ, कंपनी kampanī,
  करोड़पति karoṛpati, and English loans whose anusvāra is a real consonant (बैंक baiṅk,
  पेंट peṇṭ, रेस्टोरेंट resṭoreṇṭ). These, plus ज्ञ → gy and ḥ for visarga, are the only places
  where `rom` here differs from what `transliterateWord('hi', …)` returns.

`commonErrors[].wrong/right` and `cues` are Devanagari only (the schema has no `rom` there).
Romanised forms quoted inside English explanations use the same scheme.

## How the files were checked

- `rom` was first written by hand, then compared word by word with an independent
  schwa-deleting transliterator; every disagreement was resolved by hand. The shipped `rom`
  agrees with `src/lang/indic.ts` on all but the ~25 words above.
- Culture notes: every `sources` URL was opened on 2026-12-27 and the stated facts checked
  against it. Slang: each entry has at least two sources on different sites that attest both
  the word and its meaning; entries for which only one could be found were dropped.
- Pseudowords were checked against English and Hindi Wiktionary (the latter includes the
  Hindi Śabdasāgar); candidates found there were discarded.
- Pseudowords were then screened a second time against English and Hindi Wikipedia titles
  (place and personal names) and Hindi technical vocabulary; eleven were replaced.
- An independent second review was made on 2026-12-27; what it checked and changed is in
  `REVIEW.md`.
- Content is AI-drafted and AI-checked, not reviewed by a native-speaker editor.

## Main references

- R. S. McGregor, *Outline of Hindi Grammar* and *The Oxford Hindi–English Dictionary*.
- Rupert Snell and Simon Weightman, *Complete Hindi* (Teach Yourself).
- Yamuna Kachru, *Hindi* (London Oriental and African Language Library).
- Manjari Ohala, *Aspects of Hindi Phonology* (schwa deletion; nasals before stops).
- English Wiktionary Hindi entries and transliteration conventions; Rekhta Dictionary.
- Sources for culture and slang are listed per entry in `culture.json` and `slang.json`.

## Conversational-track expansion (2026-12-28)

Added so that a learner aiming at a conversational level (solid B1, into B2) does not meet the
same forty scenarios dozens of times. Nothing that existed was changed: existing tasks gained a
`variations` field and nothing else; new entries are appended at the end of each file.

| File | Added | Totals by level |
| --- | --- | --- |
| `tasks.json` | 36 tasks; 247 variations in all (126 on the 40 existing tasks, 121 on the new ones; 3–4 per task) | 76 tasks: A1 12 · A2 16 · B1 28 · B2 20 |
| `grammar.json` | 14 points (87 examples, 81 drills, 51 common errors) | 74 points: A1 17 · A2 24 · B1 21 · B2 12 |
| `chunks.json` | 60 set phrases (B1 50, B2 10) | 160 chunks: A1 50 · A2 39 · B1 59 · B2 12 |

**Tasks.** 12 `personal` (A2 ×4, B1 ×5, B2 ×3): daily routine, home town, food cooked and
missed, the weekend, explaining your job, a trip, a problem solved, films and music, hobbies and
sport, a childhood memory, future plans, the people closest to you. 14 `situation` (B1 ×8,
B2 ×6), all things that have gone wrong and must be negotiated: a double booking, a parcel
delivered to the wrong flat, a noisy neighbour, a missed coach, a shop that refuses a return,
opening a bank account, a flat-share interview, organising a farewell, a misunderstanding with a
colleague and one with a landlord, a booking changed over a bad phone line, instructions for a
house-sitter, a minor road accident, a disputed electricity bill. 10 `discussion` (B1 ×5,
B2 ×5): city or village, cooking or ordering in, children's screen time, metro or scooter,
tourism in a hill town, office or home working, living with in-laws, which English words belong
in Hindi, leaving home for exam coaching, a government or a private job. Settings are spread over
the Hindi belt and the big cities: Delhi, Noida, Ghaziabad, Mumbai, Pune, Jaipur, Jodhpur,
Udaipur, Lucknow, Kanpur, Varanasi, Patna, Ranchi, Raipur, Bhopal, Indore, Chandigarh, Dehradun,
Shimla, Manali, Nainital, Kausani and a train from Bhopal to Jabalpur. तुम is used between friends
and flatmates, आप with elders, officials, colleagues one does not know well and strangers.
A `cultureNote` was written only where the fact is certain (5 of the 36 new tasks); prices,
times and people are invented.

**Grammar** (ids `gram:hi:…`): `narrating-past`, `cause-and-purpose`, `jab-tak-jaise-hi`,
`softening-requests`, `certainty`, `preferring`, `reported-requests`, `jaisa-ki-tarah` (B1);
`concession`, `kahin-na`, `change-over-time`, `should-have`, `paired-connectors`,
`conversational-particles` (B2). Reported speech with कि, counterfactuals, -ने लगना, -ता रहना,
चुकना, obligation, ही / भी / तो and वाला were already covered and were not repeated; the new points
build on them through `prerequisites`.

**Set phrases:** taking and holding the floor, buying time, checking understanding, asking for a
rephrasing, getting round a missing word (वह चीज़ जिससे…, … का उल्टा, … जैसा कुछ, एक तरह का…),
giving and softening opinions, agreeing and disagreeing politely, reacting, telling a story,
changing the subject, ending a conversation, repairing a mistake. यार and अरे नहीं यार are labelled
`colloquial`, with a note on whom they may be said to.

**How the new material was made and checked**

- `rom` was generated with `src/lang/indic.ts` and then read word by word; every new lemma was
  also compared with the Wiktionary-derived lexicon in `public/packs/hi`. Three more words are
  hand-set, for the reasons given above for the original 25: ख़त्म xatm, तनख़्वाह tanxvāh,
  पर्यटन paryaṭan. (असल is romanised asal, as it is said in Hindi; the lexicon has the Urdu-style
  asl.)
- Every drill was tested against the qualification exam's own scorer (`scoreCloze`): its answer
  scores 1, the answer word occurs nowhere else in the sentence, and near forms (another gender,
  number or tense, ज़रूर for ज़रूरी) score 0. Where a second word would also fit the bare
  sentence, a hint excludes it. No drill and no common error turns on a spelling alternation
  (गए / गये, इसलिए / इसलिये); the scorer accepts both spellings.
- A `commonErrors.wrong` sentence that is wrong only for the intended meaning says so in
  brackets — "(meaning …)" — as elsewhere in the pack; the exam leaves such pairs out.
- Noun genders that an answer depends on were checked against the lexicon. टिकट (m/f) and
  फ़ोटो (given as m, widely said as f) decide no answer.
- Like the rest of the pack, this is AI-drafted and AI-checked, not read by a native-speaker
  editor. The entries the authors are least sure of are listed in the hand-over report.
- An independent cross-check of the expansion was made on 2026-12-28; what it checked and changed
  is in the last section of `REVIEW.md`. Since then के बजाय is the form taught first (की बजाय is
  given as the accepted variant), दुःख is spelt with its visarga, and 45 of the 51 new error pairs
  are wrong as written; six keep a bracketed note and stay out of the exam.

## Task variations: goal steps and contradictions (2026-12-29)

Until this date most variations had a goal but no steps, and the app cut the steps out of the goal
sentence. They are now written out. As it stands, of 247 variations:

- **247 have their own `successCriteria`**: things the learner does, which an observer could tick from
  the transcript, in the order they would happen.
- **105 set `factsReplace`**: a fact of the base task contradicted the twist, so the variation’s
  `tutorFacts` are the whole truth for that replay. Otherwise they lead the task’s own facts.
- **32 set `tutorRole`**: somebody else takes the character’s place, two people share it, or the
  twist reverses the person’s attitude.
- **19 set `learnerRole`**: the twist makes the task’s own description of the learner untrue.

A variation’s `usefulChunks` replace the task’s, so they have to stand on their own.
