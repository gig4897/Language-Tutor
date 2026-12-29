# Hindi content pack — independent second review

Date: 2026-12-27. Reviewer: second, independent AI reviewer (not the authoring team, and not a
native-speaker editor). `pnpm validate:content hi` → 0 errors (1 expected warning: no
`images.json` yet). No `imageId` was touched; `tasks.json` and `culture.json` were edited only
by exact-text replacement, re-read immediately before each write.

## What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | all 60 points: 337 examples, 252 drills, 164 common errors, every explanation and summary | 15 points for content (20 items); 25 explanations re-formatted |
| `script.json` | all 111 units: readings, IPA, notes, 289 example words, confusables | 15 symbols, 15 confusables, 3 notes (dotted-circle carrier) |
| `sounds.json` | all 8 contrasts, 61 pairs, every word against the Wiktionary-derived dictionary | 1 contrast rebuilt (3 pairs out, 4 in; title, tip); 1 tip |
| `chunks.json` | all 100 chunks, notes, registers | 0 |
| `tasks.json` | all 40 tasks: 223 phrases, goals, information gaps, local facts, culture notes | 3 |
| `culture.json` | all 50 notes read; sources opened for 19 (all 4 flagged) | 5 |
| `slang.json` | all 27 entries; 25 re-verified against two or more opened sources (all 7 flagged, 18 others); भाई and टाइमपास against one each | 7 |
| `checkpoint.json` | 60 pseudowords screened; 30 imitation sentences; 10 prompts | 11 pseudowords, 2 sentences |

Romanisation: all 1,573 text/`rom` pairs (and the hints inside drills) were re-run against
`src/lang/indic.ts`. They agree everywhere except the 25 hand-set words the README describes
(बैंक baiṅk, धन्यवाद dhanyavād, ज्ञान gyān, प्रश्न praśn …), each of which is right. The ~1,290
distinct word forms were also read by eye for schwa deletion against real pronunciation
(śahrõ, bahnẽ, hoṭlõ, nikleṅge, samjhẽ, daśahrā, devnāgrī, sigreṭ …): no errors found.

Spelling: scanned for nukta drift, anusvāra / chandrabindu drift, old ये / यी spellings and
half-nasal conjuncts. Clean: no word appears in two spellings, and half nasals occur only where
`script.json` teaches them.

## Substantive changes

### grammar.json

- `gram:hi:counterfactual` — common error "अगर बारिश नहीं होती… → न होती" marked as wrong a form
  that is in everyday use and is given in learner grammars — **removed**; the explanation now says
  "The negative is usually न (नहीं is also heard)". Example तुम होते तो क्या करते? did not contain
  the "in my place" of its translation — now मेरी जगह तुम होते तो क्या करते?
- `gram:hi:ko-pasand` — common error "मुझे आम पसंद है" is correct Hindi (generic singular) — now
  मुझे ये गाने पसंद है → … हैं.
- `gram:hi:postpositions-basic` — common error "मैं बस में जाता हूँ" is not wrong (people say it)
  — replaced by a real one: मैं पेन के साथ लिखता हूँ → मैं पेन से लिखता हूँ.
- `gram:hi:present-progressive` — "मैं सीखता रहा हूँ" is a real form ("have kept on learning", taught
  in `gram:hi:continuative`) — the error is now marked *(meaning "I am learning")* and the note
  says what the form really means.
- `gram:hi:honorific-plural` — error pair differed in three things (तुम्हारी/आपकी, माँ/माताजी,
  है/हैं) — now आपकी माताजी कैसी है? → … हैं?
- `gram:hi:conditionals` — error pair changed both mood and connective — now only तब → तो. Drill
  "____ टिकट न मिले…" also accepted यदि — hint "(if; the everyday word)" added.
- `gram:hi:ergative-ne` — drill "हमने तीन टिकट ____" → ख़रीदे: टिकट is masculine *or* feminine
  (Wiktionary: m/f), so ख़रीदीं is equally right — now हमने छह केले ____.
- `gram:hi:subjunctive` — drill "शायद कल बारिश ____ (होना)" → हो: होगी is equally correct — hint is
  now "(होना; subjunctive)".
- `gram:hi:relative-correlative` — drill "जब बारिश होती है, ____ …" → तब: तो fits as well — hint
  "(the partner of जब)". Drill "वह मेरा चाचा है" spoke of an uncle in the non-honorific singular,
  against `gram:hi:honorific-plural` — now दोस्त.
- `gram:hi:causatives` — drills → करवाई / धुलवानी: कराई / धुलानी are equally correct causatives —
  hints now say "with -वा-".
- `gram:hi:participles` — drill "____ हुए बच्चे को मत उठाओ (सोना)" → सोते: सोए fits as well (and is
  commoner) — now "____ हुए बच्चे को गोद में ले लो (रोना)" → रोते.
- `gram:hi:compound-verbs` — "ने with लेना and देना" over-generalised (वह चल दिया, वह हँस दिया take
  none) — now "only if the main verb takes ने itself".
- `gram:hi:ke-paas` — explanation put "free time" under को while its own example is राहुल के पास
  समय नहीं है — time and money now sit with के पास.
- `gram:hi:adjective-agreement` — "adjectives in -ā change" had no exceptions although the pack
  itself uses बढ़िया and ज़्यादा — exception added; summary says "Most".
- `gram:hi:future`, `gram:hi:subjunctive` — bold began in the middle of a syllable
  (बोल**ूँगा**), which detaches the vowel sign when rendered — endings are now bolded in the
  romanisation (bol**ūṅgā**).
- 25 explanations — bullet lists had been flattened to one line (" - … - …", 0 line breaks in the
  whole file; every other language pack has them) — list items and the sentence after each list
  are back on their own lines. Wording unchanged.

### script.json

- 11 vowel signs and the 4 diacritics (anusvāra, chandrabindu, visarga, halant) — `symbol` was a
  bare combining mark — now on a dotted circle (◌ा … ◌्). The 15 `confusables` that name these
  symbols were changed with them (they are matched by symbol). Ids unchanged. Three notes and one
  tip in `sounds.json` that showed a bare mark in running text got the carrier too.

### sounds.json

- `sound:hi:dental-vs-retroflex-voiced` — रन/रण, बान/बाण, दीन/डीन removed. New true minimal pairs,
  all common words: दस/डस, मंदी/मंडी, कुंद/कुंड, धुलाई/ढुलाई (kept: दाल/डाल, दर/डर, दूब/डूब,
  धोना/ढोना). Hindi has no good न/ण minimal pair (ण is confined to Sanskrit loans and merges with
  न in relaxed speech), so the contrast is now द/ड and ध/ढ only; the title and tip say so.

### tasks.json

- `task:hi:find-your-way-on-the-metro` — "Yellow Line platforms are one level down" is wrong for
  Rajiv Chowk (concourse, then Blue Line, then Yellow Line) — now "on the lowest level, below the
  Blue Line".
- `task:hi:talk-about-family-photos` — a guest asking about the host's relatives with यह कौन है?
  contradicted the task's own culture note — now ये कौन हैं? (respectful).
- `task:hi:sort-out-a-wrong-order` — इसका पैसा बिल में से हटा दीजिए was stilted — now इसे बिल में से
  हटा दीजिए.

### culture.json

- `cult:hi:arijit-singh` — omitted that he announced on 27 January 2026 that he would take no new
  playback work; the 200-million-follower claim had one source — both now stated, the second as
  "reported"; two news sources added.
- `cult:hi:fiji-hindi` — "into which Fiji's laws are translated" was not in the sources — now "used
  in education, the media and legal texts: the Hindi version of Fiji's constitution is written in
  it" (source added).
- `cult:hi:cricket`, `cult:hi:recent-hindi-films`, `cult:hi:panchayat-series` — every 2025–26 fact
  confirmed (T20 World Cup final 8 March 2026, India beat New Zealand by 96 runs, first team with
  three titles; women's World Cup 2 November 2025; IPL 2026 won by RCB; Dhurandhar 5 December
  2025, about ₹1,300–1,350 crore; Dhurandhar: The Revenge 19 March 2026; Ramayana 5 November 2026,
  top-grossing Indian film of 2026; Panchayat season 5 on 3 December 2026). Text unchanged; a
  non-Wikipedia source added to each.

Also opened and confirmed without change: `hindi-official-language`, `devanagari-script`,
`lucknow`, `rishikesh`, `indian-railways`, `upi-payments`, `mumbai-dabbawalas`, `diwali`,
`kumbh-mela`, `shah-rukh-khan`, `kaun-banega-crorepati`, `sholay`, `hindi-stand-up-comedy`.

### slang.json

- `slang:hi:delulu`, `aura`, `rizz`, `flex` — **kept**. Each is explained for Hindi readers by at
  least two Indian outlets (Prabhat Khabar; Navbharat Live, which prints डेलुलु; Patrika for flex;
  The Federal reports "delulu" in Parliament). Those outlets write the words in Latin letters, so
  each `usage` now says so; Navbharat Live added as a source for the first three.
- `slang:hi:kaand` — second source was a travel article — HindiPod101's slang lesson added.
- `slang:hi:chakkar` — second source was a travel article — Rekhta Dictionary added (झंझट, बखेड़ा,
  गड़बड़; Wiktionary gives "affair").
- `slang:hi:funda` — HindiPod101 lesson added.
- No meaning, register or offensiveness needed correcting. घंटा (Wiktionary: "originally vulgar")
  and साला (Wiktionary: "mildly vulgar, derogatory"; Rekhta: "a term of mild abuse") match their
  ratings. Sources opened: English Wiktionary, Rekhta Dictionary, HindiPod101 (two pages),
  Preply, Matador, Intrepid, Wikipedia (Bombay Hindi), The Tribune, The Federal, Navbharat Live,
  Patrika.

### checkpoint.json

- Pseudowords replaced (old → new): तापड़ (Tapar, a village in Kutch) → खिड़बल; दुगारी (Dugari,
  villages in Bundi and Baran) → चिमकोरा; सुथान (the given name Suthan; cf. सुथन "trousers") →
  पिलहारी; विनोषण (the Tamil given name Vinoshan) → अवलोधन; अनुपर्ण (a real word: "stipule" in
  Hindi botany; cf. the name Anuparna) → निर्पेशन; आबकोश (Abkosh, a village in Iran) → बरगोशी;
  बाज़ील (the name Bazil; one letter from ब्राज़ील) → दिलबोज़; and four that were a variant spelling
  away from a real word: घमोरा (घमौरी) → लसौटी, टपेली (तपेली) → दमकोला, कुरमाल (कुरमाली) → नौपटी,
  ख़ुरमान (ख़ुरमानी) → नाशगीर. All 60 are absent from English and Hindi Wiktionary, Hindi
  Wikipedia, and (romanised) English Wikipedia titles.
- Imitation — the two C1 sentences were no longer than the B2 ones (17 syllables each) — now 19
  and 21: विशेषज्ञों के अनुसार अगले साल महँगाई और बढ़ेगी। / इतनी कोशिश करने के बावजूद वह वहाँ समय पर
  नहीं पहुँच पाया। The series now runs 4 → 21 syllables without a plateau.

## What remains uncertain

- **No native-speaker review.** Everything here was checked by an AI against grammars,
  dictionaries and the web. I found no agreement, case, ergative or verb-form error in any
  example, but a native editor should still read the pack.
- **Prabhat Khabar links** (sources for delulu, aura, rizz, flex) returned HTTP 410 to an
  automated fetch on review day, although search engines still list and quote the two articles.
  Their content was confirmed only through those search summaries. If the links are dead for
  readers, flex is left with one openable Hindi source (Patrika).
- **Devanagari spellings of the four internet words** (डेलुलु, ऑरा, रिज़, फ़्लेक्स) and their example
  sentences are the authors'; only डेलुलु was found in print in Devanagari.
- **`slang:hi:chep`** — still Wiktionary plus a travel article (both opened, both agree). A third
  source, Transparent Language's Hindi blog, defines it the same way according to search
  summaries, but the site was down for maintenance and is not cited.
- **Arijit Singh's 200 million followers** rests on Sacnilk and on Wikipedia citing News18; no
  statement from Spotify or Guinness was found. The note says "was reported".
- **`cult:hi:oxford-hindi-word-of-the-year`** — its Deccan Herald source returned 403 to the
  fetcher; the four words and years are well documented, but the page itself was not re-read.
- **Pseudowords** cannot be proved absent from the names of India's ~600,000 villages. The screen
  covers dictionaries, Wikipedia titles in two languages and the reviewer's own knowledge.
- **टिकट** is treated as masculine throughout (मुझे टिकट मिला); feminine agreement is also heard.
  The one drill whose answer depended on it was changed.
- **Explanations**: only list structure could be restored. If the authors had paragraph breaks
  elsewhere, they are still lost.
- **Outside this directory** (not changed, for the owners): the answer checker folds final
  ये/यी but not medial ones or other accepted variants, so a model answering जायेंगे for जाएँगे,
  पीओगे for पियोगे or खाके for खाकर is marked wrong; and `public/packs/hi/authored/` is now stale
  until `pnpm packs:authored hi` is run.

# Conversational-track expansion — cross-check (2026-12-28)

Reviewer: a second, independent AI reviewer (not the team that wrote the expansion, and not a
native-speaker editor). Scope: only what the expansion added (`git diff fbb2572 -- content/hi/`).
`pnpm validate:content hi` → 0 errors, 0 warnings. No `imageId` and no entry older than the
expansion was touched (checked against `fbb2572`: the 60 old grammar points, 100 old chunks and
the base fields of the 40 old tasks are byte-identical). Files were changed by scripts that
re-read the file, asserted the old text and wrote the new one.

## What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | the 14 new points: 87 examples, 81 drills, 51 common errors, every explanation and summary | 11 points: 14 error pairs, 18 drills, 4 explanations (1 title, 1 summary, 2 examples with them) |
| `chunks.json` | the 60 new phrases, notes and registers; duplicates against the 100 old ones (none) | 3 |
| `tasks.json` | the 36 new tasks (216 phrases, goals, criteria, facts, 5 culture notes) and all 247 variations on the 76 tasks | 5 culture notes, 1 phrase, 1 learner role, 8 variations |

- Every drill was tried for a second answer, including answers of two or three words (the exam
  tells the model that a gap may hold more than one word), and re-run through `scoreCloze`.
- Every error pair was read as the exam uses it: is `wrong` wrong as written, and is `right` the
  smallest repair? 45 of the 51 new pairs now enter the exam bank.
- Romanisation: all 471 new text/`rom` pairs were re-run against `src/lang/indic.ts` and read by
  eye. They agree everywhere except hand-set words that are right: the three new ones (ख़त्म xatm,
  तनख़्वाह tanxvāh, पर्यटन paryaṭan — all three as in English Wiktionary and the generated
  dictionary) and words hand-set before the expansion (इंतज़ार, इंतज़ाम, बैंक, दोपहर, एग्रीमेंट).
- Spelling: the whole pack was scanned again for nukta, nasal and ये / यी drift; clean.
- Agreement, case, ergative ने, को constructions and तुम / आप forms: no error found in any
  example, drill answer or phrase.

## Substantive changes

### grammar.json

- `gram:hi:preferring` — taught की बजाय first. **के बजाय** is the form English Wiktionary
  lemmatises (की बजाय has no entry) and is about 4.6 times as frequent on Hindi Wikipedia (2,792
  pages against 604, phrase search, 2026-12-28); both are in use and accepted. The title, summary,
  explanation, two examples, error notes and the drill now use के बजाय and say that की बजाय is also
  heard. Error "मैं चाय बजाय कॉफ़ी लूँगा" can be repaired with के or की, so its `right` now names
  both (which keeps it out of the exam). Error "मुझे चाय ज़्यादा कॉफ़ी पसंद है" could be repaired
  either way round (से after चाय means the opposite) — now मुझे चाय ज़्यादा से कॉफ़ी पसंद है, the
  English word order. Drill "टैक्सी लेने की ____" → "… के ____ (begins with ब, ends in य)": with के
  the gap would also take बदले, and बजाए is a spelling the checker does not fold.
- `gram:hi:kahin-na` — two "errors" were correct sentences with another meaning. कहीं बारिश हो जाए
  → छाता ले लो, कहीं बारिश हो जाए (with the precaution in front, the missing न is a plain fault).
  मुझे डर है कि बारिश नहीं होगी (a correct sentence) → replaced by a real one, मैं डर हूँ कि… →
  मुझे डर है कि…; what it taught is kept in the note of the pair before it. Drills: कहीं घर पर ____
  नहीं रह गई also took ही — hint added; ऐसा and हो drills marked "one word" (कहीं ऐसा, हो जाए).
- `gram:hi:change-over-time` — three "errors" were correct sentences with another meaning (दाम
  बढ़ाते जा रहे हैं = "they keep raising prices"; बदला गया है is a passive). Now: यहाँ गर्मी हर साल
  बढ़ाती जा रही है → बढ़ती; अब यहाँ ट्रैफ़िक पहले ज़्यादा है → पहले से ज़्यादा; यहाँ ज़मीन की क़ीमतें बढ़ता
  जा रही हैं → बढ़ती. Drill होती ____ रही है also took आ (होती आ रही है) — hint "(जाना)"; drill
  पहले ____ कम also took की तुलना में — "one word".
- `gram:hi:narrating-past` — last drill: the hint was the answer (मैं). The two drills now form a
  pair with the hint "(I)": one needs मैंने, the other मैं. Two "(meaning …)" errors were correct
  sentences; now wrong as written: दो घंटे से बारिश हुई थी → हो रही थी; मैंने उसे पहले से जाना →
  मैं उसे पहले से जानता था.
- `gram:hi:certainty` — the two "(ज़रूर or ज़रूरी?)" hints printed the answer; now "(necessary;
  begins with ज़)" and "(certainly; begins with ज़)", so the learner still has to choose. "शायद,
  usually with the subjunctive" → "often …; the future is common too" (the first review had already
  found शायद … होगी equally right).
- `gram:hi:softening-requests` — the ज़रा drill: hint now adds "begins with ज़". "ज़रा or थोड़ा before
  the verb" contradicted its own example (ज़रा खिड़की खोल दीजिए) — now "usually at the start of the
  request". Error तुम कल फ़ोन कर दीजिएगा could be repaired by changing the pronoun instead — now
  यार, तुम कल फ़ोन कर दीजिएगा → … कर देना.
- `gram:hi:conversational-particles` — the थोड़े ही drill: with the hint "hardly" the gap also took
  शायद (शायद ही = "hardly") and the colloquial थोड़ी; hint now "emphatic denial, 'as if he
  would!'; begins with थ, ends in ◌े". Drill सुनो तो ____ also took ज़रा — hint added. Register:
  "relaxed conversation" suggested that these cannot be said to आप; they can (सुनिए तो सही, आप
  आएँगे न?) — now "conversational, with आप as much as with तुम".
- `gram:hi:concession` — error फिर for फिर भी was a correct sentence ("then I ate") — now inside a
  हालाँकि sentence, where फिर alone is wrong. Three hints tightened ("one word": भले ही, हो जाए and
  बाद भी also fitted).
- `gram:hi:jab-tak-jaise-hi` — error कभी मैं दिल्ली जाता हूँ … was not wrong as written — now कब भी
  मैं … → जब भी मैं ….
- `gram:hi:should-have` — error मुझे पहले बताना चाहिए was a correct sentence — now मुझे पिछले हफ़्ते
  ही बता देना चाहिए → … चाहिए था.
- `gram:hi:reported-requests` — drill पढ़ने ____ कहा also took के लिए — "one word".

Five pairs keep the pack's "(meaning …)" mark and stay out of the exam, because the sentence is
odd as written but has more than one repair: `cause-and-purpose` (इसलिए for क्योंकि),
`jab-tak-jaise-hi` (जब तक without the negative), `reported-requests` (नहीं जाने से मना),
`conversational-particles` (न at the front; थोड़ा ही).

### chunks.json

- `chunk:hi:sabko-namaste-kahiega` — मेरा नमस्ते: English Wiktionary gives नमस्ते as "f or m" and
  declines it as a feminine, so मेरी नमस्ते is at least as defensible as मेरा नमस्ते. The phrase now
  avoids the question: घर में सबको मेरी तरफ़ से नमस्ते कहिएगा।
- `chunk:hi:sunkar-dukh-hua` — दुख → **दुःख** (duḥkh), the spelling of the lexicon and of
  `script.json`; the note says that it is said "dukh" and often written दुख. The pack now has one
  spelling in its Hindi text.
- `chunk:hi:khair` — "From Urdu" → "A Perso-Arabic word shared with Urdu".
- `chunk:hi:asal-mein` — **kept** as *asal*. English Wiktionary gives "asl or asal" and, for
  Standard Hindi, the pronunciation /ə.səl/ (/əsl/ is marked formal); the word is spelt असल, not
  अस्ल, and *asal* is what the README's schwa rule gives. The lexicon's *asl* is the other reading.

### tasks.json

- `find-your-way-on-the-metro` / `to-hauz-khas` — **verified, kept**: counting from Rajiv Chowk
  towards Millennium City Centre, Hauz Khas is the ninth stop (Patel Chowk, Central Secretariat,
  Seva Teerth, Lok Kalyan Marg, Jor Bagh, Dilli Haat–INA, AIIMS, Green Park, Hauz Khas — Wikipedia,
  Yellow Line). `wrong-direction` checks out against the same list. `ticket-machine` — which notes
  the machines take and a ₹50 card deposit could not be verified — now scenario facts (this
  machine is rejecting worn notes; UPI works; the counter sells a travel card).
- `buy-a-ticket-for-the-taj-mahal` / `student` — **verified, kept**: the official price list has
  no student rate, and children under 15 enter free (tajmahal.gov.in).
- `deal-with-a-cancelled-train` / `counter-ticket` — **verified**: a counter ticket for a
  cancelled train is refunded in full if surrendered within three days (Ministry of Railways; Refund
  Rules 2015). Wording made exact ("of the train's scheduled departure"); "the queue is shortest
  before 8 am" (an invented opening hour) → "first thing in the morning".
- `book-a-train-ticket` / `change-the-date` — "₹180 is deducted" was the flat charge of the old
  rules. Since 1 April 2026 a confirmed ticket cancelled 24 to 8 hours before departure loses 50%
  (72 to 24 hours: 25%; under 8 hours: no refund — PIB's New India Samachar, 16–30 April 2026).
  Now: a ticket for tomorrow cannot be re-dated, and half the fare (₹340 of ₹680) is deducted.
- `describe-your-home-town` — Jabalpur on the Narmada, Bhedaghat about 20 km away with the marble
  rocks and the waterfall, shared autos: confirmed. "Shared autos leave from near the bus stand"
  could not be confirmed → "run there from the city".
- `talk-about-your-weekend` — Upper Lake and its Boat Club, the Tribal Museum, Pachmarhi about
  five hours from Bhopal: all correct; unchanged.
- Culture notes. *Noise*: true; "relatives rehearse" → "often rehearse". *Faulty goods*: "in
  practice a faulty item is usually exchanged" could not be supported — replaced by a fact that
  can: under the Consumer Protection Act, 2019, refusing to take back defective goods is an unfair
  trade practice. *Bad line*: "every number" → "almost every number" (Wikipedia: "nearly every
  number 1–99 is irregular"); "people often confirm …" → "the safe way to confirm … is". *English
  words*: "the ordinary style of spoken Hindi in the cities" and "Urdu-derived" were too sweeping
  — now "common in everyday speech, above all in the cities", "words shared with Urdu", "tend to".
  *Government job*: "Government posts" → "Most government posts".
- `change-a-booking-on-a-bad-line` — phrase चौदह, यानी एक और चार: एक और चार also means "another
  four" — now चौदह, यानी एक, चार (digits, as the culture note advises).
- `deal-with-a-missed-bus` / `must-arrive-by-morning` — the 11:15 pm bus "takes about ten hours"
  and yet "arrives before 9 am" — the trek now leaves at 10. `your-own-mistake` — "read 21:00 as 9
  in the morning and turned up twelve hours late" does not add up (that would be twelve hours
  early), and "tomorrow's 9 pm coach" made no sense at 9 am — now the ticket was for yesterday's
  coach; the phrase is मैंने तारीख़ ग़लत पढ़ ली.
- `get-medicine-at-a-chemist` / `allergy` — "if it is aspirin or ibuprofen, paracetamol is still
  safe" stated a medical rule as fact — now what the pharmacist does (asks, offers paracetamol only
  if it has been taken before without trouble, otherwise sends the customer to the clinic).
- `joint-family-or-own-home` — the learner's role ("from a country where couples usually live on
  their own") and the `your-country` variation ("where you come from, old parents often live
  alone") stated customs of a country the pack cannot know — both now ask instead of telling.

Read and left as they were, on the reviewer's own knowledge rather than a fresh web check: the
other settings and local facts in the 36 new tasks (real neighbourhoods in the right cities; litti
chokha and thekua; Panchayat; the Blue Line to Noida; the Sector 43 terminal for Manali buses; a
declaration in place of PAN; eleven-month agreements; Nashik, Ajmer, Mashobra, Tallital and Kausani
distances). Every `targetGrammar` id exists and every `kind` fits its task.

## What remains uncertain

- **No native-speaker review**, as before. Everything was checked against dictionaries, grammars,
  the web and the reviewer's own knowledge of Hindi.
- **के बजाय / की बजाय**: both are standard enough to be heard from educated speakers; the pack now
  leads with के. A native editor may prefer to show both in the examples.
- **थोड़े ही**: थोड़ी ही is also written in informal Hindi. The drill's hint excludes it; the
  explanation still says "(or थोड़ी)".
- **कहीं बारिश हो जाए** after a request, and **कब भी**, are judged wrong on the reviewer's own
  authority; no reference grammar lists them as errors.
- **Railway rules** were read from news reports and a government magazine, not from the Railway
  Board's notification; the free online change of date announced for 2026 could not be confirmed as
  in force, and the variation does not depend on it.
- **Bhedaghat boat fare, bus platforms, metro fares** are approximate or invented, as the brief
  allows.
- **Exam fairness**: for a few pairs a second repair is also good Hindi (क्योंकि बारिश, … →
  बारिश के कारण …; चाय नहीं, लेकिन कॉफ़ी → drop लेकिन). The exam gives partial credit for these by
  design.
- **Outside this directory** (for the owners): `public/packs/hi/authored/` does not yet contain the
  expansion and needs `pnpm packs:authored hi`; the answer checker does not fold बजाय / बजाए or
  दुःख / दुख.

## Task variations, second reading (2026-12-29)

**What was checked.** Everything written for the variations on 2026-12-29: 400 new hint phrases
(Hindi, romanisation, English), the goal steps, the replaced facts, the 32 changed roles and the
reworded twists. Phrases and steps were also read against the facts of variations whose facts were
not replaced, and the phrases reused from the base task against the new twist. The romanisation was
compared word by word with `src/lang/indic.ts`: ten words differ, all of them hand-set ones (दोपहर,
इंतज़ार, सेंटर, उपकरण …). No spelling, with or without nukta, differs from the rest of the pack. Prices
and times in the facts were added up.

**Changed: Hindi**

- `open-a-bank-account` / `two-spellings` — सबसे जल्दी तरीक़ा uses an adverb as an adjective →
  सबसे तेज़ तरीक़ा. `online-form-lost` — कौन-सा तरीक़ा जल्दी होगा? has the same fault → किस तरीक़े से काम
  जल्दी होगा?
- `cook-at-home-or-order-in` / `switch-sides` — ऑर्डर करने में समय बचता है → करने **से** (what saves the
  time takes से; में goes with लगना).
- `give-instructions-to-a-house-sitter` / `you-take-the-instructions` — कितने दिन बाद asks "in how
  many days", once; "how often" is कितने-कितने दिन बाद.
- `see-a-doctor` / `stomach` — कब दोबारा आऊँ → दोबारा कब आऊँ (the question word stands before the
  verb). `the-results` — मेरी टेस्ट की रिपोर्ट → मेरे टेस्ट की रिपोर्ट, so that no learner takes टेस्ट for a
  feminine noun.

**Changed: a phrase, step or fact that did not fit its variation**

- `get-a-refund-from-customer-care` / `refund-not-arrived` — the phrase said twelve days, the twist
  twelve *working* days → बारह कामकाजी दिन पहले.
- `sort-out-a-double-booking` / `you-are-the-receptionist` — the learner has to explain the
  overbooking and has a phrase about a wedding, but nothing told them of one: the twist now does.
  Step 4, "Gets the guest to accept it", was the guest's to do → "Checks that the guest accepts the
  offer".
- `dispute-an-electricity-bill` / `engineer-absent` — step 3 "Obtains a number…" → "Asks for a
  number…".
- `city-or-village` / `switch-sides` — Manoj's quoted line तुम तो कभी गाँव में रहे ही नहीं addressed the
  learner as a man → तुमने तो गाँव कभी देखा ही नहीं.
- `government-job-or-private` / `telling-his-father` — उन्हें is the father: "tell them" → "tell him".

**Left alone, and reported.** `negotiate-your-deposit` / `real-damage` is what the model test is built
on and was not touched. Its facts claim ₹8,000 for the tile and the cleaning, and then say that the
landlord would settle for "₹8,000–10,000 more for the tile and the cleaning": more than he asks. The
base task has the same figures. (Settled afterwards: he now takes ₹6,000–8,000 for them in the variation,
and in the base task ₹8,000–10,000 in all, paint included.)

**What remains uncertain**, for a native speaker:

- मेरा मतलब ताना मारना बिलकुल नहीं था (or मेरा इरादा ताना मारने का नहीं था), and मैंने तो बस यह कहना चाहा था
  (or, gendered, कहना चाहता था / चाहती थी): correct, perhaps not what one would say first.
- इससे उन लोगों का फ़ायदा होता है: का is used, को is commoner.
- क्यों न छह महीने यहीं पढ़कर देखो?: some would want तुम in it.
- कामकाजी दिन is the Hindi of notices and news; on the telephone many say वर्किंग डे.
