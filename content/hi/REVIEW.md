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
