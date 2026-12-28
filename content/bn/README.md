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
