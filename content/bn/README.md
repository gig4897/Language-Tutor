# Bengali (বাংলা) content pack

Authored 2026-12-27. AI-drafted and AI-cross-checked, not yet reviewed by a native-speaking
teacher: corrections by pull request are welcome.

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

Known soft spot: whether an inherent vowel in a NON-initial syllable is ô or o varies between
speakers and between reference works (সময় shômôy / shômoy, সুন্দর shundor / shundôr). The pack
follows the pattern taught in Bengali pronunciation guides (second inherent vowel o: কলম kôlom, শিক্ষক shikkhok;
ô kept in -অয় and in roots such as ফল, পদ, ভব: সময় shômôy, সম্ভব shômbhôb).

Note for the data pipeline: `src/lang/indic.ts` and the generated lexicon use the Wiktionary scheme
(o / ō, ś, c / ch, ẏ), so a lexicon `rom` and an authored `rom` for the same word will look
different until one is converted.

## Files

| File | Notes |
| --- | --- |
| `grammar.json` | 59 points, A1 to B2, each with prerequisites, typical English-speaker errors and cloze drills. |
| `script.json` | 119 units in teaching order: vowels, vowel signs, consonants by group, ং ঃ ঁ ্, ya-/ra-/ba-/ma-phala and reph, irregular vowel joins (গু রু শু হু), 39 common conjuncts, numerals. A vowel sign's `symbol` is the bare combining sign. |
| `sounds.json` | 7 contrasts, 7 to 9 real-word minimal pairs each. |
| `chunks.json` | 100 formulaic phrases with register, function and usage notes. |
| `tasks.json` | 40 tasks (A1 12, A2 12, B1 10, B2 6); 24 set in Bangladesh, 16 in India (Kolkata, West Bengal, Tripura). Prices and times in `tutorFacts` are invented for the scenario. |
| `culture.json` | 50 notes; every `sources` URL was opened on 2026-12-27. |
| `slang.json` | 16 entries, two sources from different sites each. |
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
