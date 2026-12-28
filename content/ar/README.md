# Arabic content pack (`content/ar`)

Authored 2026-12-27 for English-speaking adult learners. AI-drafted and AI-cross-checked, not yet
reviewed by a human teacher: corrections by pull request are welcome. The second, independent
cross-check is recorded in `REVIEW.md`.

## Varieties: the integrated approach

Two varieties are taught side by side from the first session, and **every target-language string
carries a `variety` label**:

| Label | Variety | Used for |
| --- | --- | --- |
| `msa` | Modern Standard Arabic (al-fuṣḥā) | reading, signs and forms, news, formal speech and writing |
| `egy` | Egyptian Arabic as spoken in Cairo | conversation: almost all speaking tasks |

- A grammar point's own `variety` is `msa`, `egy` or `both`. `both` means the point contrasts the
  two; each example and drill inside it is labelled individually. Wherever the varieties differ
  (negation, future, question words, demonstratives, 'want', relative pronoun, 'have', time
  clauses…) both forms are shown.
- Two extra labels appear **only** on the example sentences of three regional slang entries that
  are for recognition, not production: `glf` (Gulf) and `lev` (Levantine).
- The schemas have no `variety` field on grammar drills or on checkpoint imitation sentences; those
  objects carry an extra `variety` key anyway (it is ignored by the validator).

## Writing

- **MSA is fully vowelled** (tashkīl), including case endings, in every file.
- **Egyptian is written as Egyptians normally write it**: unvowelled, in the most common everyday
  spellings — مش، إيه، فين، إزاي، عايز، ده / دي / دول، دلوقتي، النهارده، إمبارح، علشان → عشان، قوي
  (also seen as أوي), اللي, final ي with its dots. Present and future prefixes are written without
  a helping alif (بكتب، هكتب); negatives are written as one word without the alif of ما (مفيش،
  معنديش، مرحتش). Other current spellings (باكتب، ما رحتش، مافيش) are mentioned in the grammar notes.

## Romanisation (`rom`)

`rom` is required on every target-language string and shows **how the words are actually said**.

**Consonants** (both varieties): ʾ (hamza) · b · t · th · j · ḥ · kh · d · dh · r · z · s · sh · ṣ · ḍ ·
ṭ · ẓ · ʿ (ʿayn) · gh · f · q · k · l · m · n · h · w · y. A doubled consonant is written twice
(mudarris). A hyphen keeps two letters apart that would otherwise read as one sound (saʿit-ha).

**Vowels**: a i u (short), ā ī ū (long). MSA diphthongs ay, aw. Egyptian also has ē and ō, and short
e / o where these are shortened.

**MSA conventions**

- Hamza is not written at the start of a word (ana, akala) or straight after a one-letter prefix
  (sa-usāfiru, li-anna); elsewhere it is ʾ (suʾāl, masāʾ).
- The article is al-, with the l assimilated before sun letters (ash-shams). After a vowel its a
  drops (fī l-bayt, ilā s-sūq); so does the first vowel of words such as ism (mā smuka).
- One-letter prefixes are hyphenated: wa-, fa-, bi-, li-, ka-, sa-.
- **Case endings are romanised inside a sentence and dropped at a pause.** Before any punctuation
  mark, and when a word or phrase is cited on its own, nouns and adjectives are given in pausal
  form: no final short vowel or -un / -in, ة read as -a (-āh after ā), -iyyun read as -ī; the
  ending -an is kept (shukran). Verbs, pronouns and particles keep their final vowels
  (yaktubu, katabtu, huwa, ayna).
- ة is -a at a pause and -at- when anything follows it in the same phrase (madīnatu l-qāhira).

**Egyptian conventions**

- Cairo pronunciation: ج is g; ق is ʾ in everyday words and q in words taken from Standard Arabic
  (il-qāhira, raqam, iqāma); ث is t or s, ذ is d or z, ظ is ẓ (ḍ in everyday words, which are
  normally spelt with ض: الضهر iḍ-ḍuhr).
- Short vowels are written a i u: Egyptian short i sounds between English *bit* and *bet*, short u
  between *put* and *pot*.
- The article is il- (ish-shams, ir-rāgil); after a vowel its i drops (fi l-bēt). The optional
  Cairo assimilation before k and g is not shown (il-kitāb, il-gamʿa).
- Long vowels are shortened where speech shortens them: ʿāyiz but ʿayza, kitāb but kitabēn,
  bēt but betna.
- 'And' is wi, or w before a vowel. Prefixes bi-, li-, and the article are hyphenated.
- Vowels are not dropped across word boundaries (da kitāb, not da ktāb), except in set phrases.
- وسط is wisṭ as a noun ('middle, centre': wisṭ il-balad) and wasaṭ as an invariable adjective
  ('medium, middle': ṭabaʾ wasaṭ, ḥall wasaṭ).

## File notes

- **`script.json`** — teaching order by shape family: alif and the bāʾ family, short vowels and
  sukūn, the non-joining letters, then the rest of the alphabet; shadda, hamza and its seats, ة, ى,
  لا, the dagger alif; tanwīn; sun and moon letters and the linking alif; how letters are read in
  Egyptian; Eastern Arabic numerals. `forms` uses tatweel (ـ) to show joining shapes. On units
  that are not single sounds, `rom` is a short description in brackets.
- **`sounds.json`** — all pairs are MSA words, vowelled, in citation form. Verbs are cited in the
  past tense 'he' form.
- **`grammar.json`** — 60 points. Drill answers are given as they appear in the sentence (MSA
  answers vowelled, with case ending). Where a drill could have two answers, the English line
  names the root or the form. `commonErrors` strings have the form `Arabic — romanisation`.
- **`tasks.json`** — places are real; prices, times, timetables and people in `tutorFacts` are
  plausible scenario values chosen to create an information gap, not a record of real current
  prices. Eight of the forty tasks are in MSA, in settings where MSA is really used.
- **`culture.json`** — limited to facts found on the cited pages, all opened on 2026-12-27.
- **`slang.json`** — every entry has at least two sources from different sites, all opened on
  2026-12-27. `regions` uses ISO country codes plus `online`. Entries with offensiveness 3 are for
  recognition only.
- **`checkpoint.json`** — pseudowords are unvowelled, built on real word patterns with invented
  roots or one changed consonant, and were checked against a 1.3-million-token Arabic subtitle
  word list and the English Wiktionary's Arabic and Egyptian Arabic entries. Imitation sentences
  alternate between `egy` and `msa` and rise from 4 to about 19 syllables.

## Reference works

The conventions above follow these standard works (they were not consulted page by page while
drafting; forms were cross-checked against the English Wiktionary data instead):

- Hans Wehr, *A Dictionary of Modern Written Arabic* (ed. J. M. Cowan).
- Karin C. Ryding, *A Reference Grammar of Modern Standard Arabic*.
- El-Said Badawi and Martin Hinds, *A Dictionary of Egyptian Arabic*.
- Manfred Woidich, *Das Kairenisch-Arabische: eine Grammatik*; Woidich and Heinen-Nasr, *Kullu Tamām!*
- Brustad, Al-Batal and Al-Tonsi, *Al-Kitaab fii Taʿallum al-ʿArabiyya* (the integrated approach).
- English Wiktionary (Arabic and Egyptian Arabic entries), used to cross-check vowelling and
  Egyptian pronunciation.
