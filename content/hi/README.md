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
