# Portuguese content pack (`content/pt`)

Authored 2026-12-27 for English-speaking adult learners. AI-drafted and AI-cross-checked, not yet
reviewed by a human teacher: corrections by pull request are welcome. An independent second
review (2026-12-27), with every change and what remains uncertain, is recorded in `REVIEW.md`.

## Variety

- **Taught variety: Brazilian Portuguese** (educated everyday speech; no single city’s accent).
  Unlabelled items are either shared by all varieties or the Brazilian default.
- `variety: "br"` marks something specifically Brazilian (word, spelling or structure).
- `variety: "pt"` marks the **European norm**: Portugal, and also the standard followed in Angola,
  Mozambique, Cape Verde, Guinea-Bissau, São Tomé and Príncipe and Timor-Leste (*tu*, *estar a* +
  infinitive, pronouns after the verb, *comboio*, *casa de banho*…). Tasks set in those countries
  carry `variety: "pt"`; the tutor character should speak accordingly.
- Differences are also explained inside grammar points, and summarised in
  `gram:pt:european-portuguese-grammar` and `gram:pt:tu-forms`.
- Spelling follows the 1990 Orthographic Agreement. Brazilian spellings are the default
  (*econômico, prêmio, fato*); European spellings appear only in items labelled `pt`
  (*económico, prémio, facto*).

## Conventions

- **No romanisation.** `rom` is omitted everywhere except `script.json`, where the schema requires
  it: there it holds an English-style respelling (capitals = stressed syllable, e.g. `NOH-mee`).
  `ipa` in `script.json` is broad Brazilian IPA.
- **`script.json`** is a sound–spelling guide, not an alphabet: only letters, digraphs, accents and
  rules that differ from what an English reader expects. `order` is the teaching order.
- **`sounds.json`** pairs are minimal or near-minimal in **Brazilian** pronunciation. Several rely
  on Brazilian final *l* sounding like *u* (*sal / são*, *mel / meu*) and are not minimal pairs in
  Portugal.
- **Grammar drills**: one `____` gap. A bare infinitive in brackets, e.g. `(falar)`, is the verb to
  conjugate; other brackets give the choice or the pieces to contract. The `en` line disambiguates
  (tense, variety, formality). Answers are lower-case unless they start the sentence.
- **Gendered formulas** are given in both forms where the speaker’s gender changes the word
  (*Obrigado. / Obrigada.*).
- **Tasks**: prices, times and timetables in `tutorFacts` are plausible scenario values chosen to
  create an information gap. They are not a record of real current prices. Places are real.
- **Culture notes** are limited to facts found on the cited pages (opened on 2026-12-27), plus basic geography.
- **Slang**: every entry has at least two sources from different sites, all opened on 2026-12-27.
  `regions` uses ISO country codes plus `online`. `reviewBy` is 2027-06-27 for internet slang and
  2027-12-27 for long-established colloquialisms. Word-of-the-year selections that are ordinary
  standard words (*habitação*, *juventude*, *incerteza*) are in `culture.json`
  (`cult:pt:palavra-do-ano`, `cult:pt:brazil-word-of-the-year`), not in the slang store; *apagão*,
  which dictionaries label informal, is in both.
- **Checkpoint pseudowords** were each checked against Dicio, Priberam and English Wiktionary
  (all languages) and kept only if absent from all three.

## Main references

- Dicionário Priberam da Língua Portuguesa — https://dicionario.priberam.org/
- Dicio, Dicionário Online de Português — https://www.dicio.com.br/
- Dicionário inFormal (user-submitted slang, used only alongside a second source) — https://www.dicionarioinformal.com.br/
- Wiktionary (English and Portuguese editions) — https://en.wiktionary.org/ , https://pt.wiktionary.org/
- UNESCO World Heritage List and Intangible Cultural Heritage lists — https://whc.unesco.org/ , https://ich.unesco.org/
- Wikipedia (English edition) for encyclopaedic facts — https://en.wikipedia.org/
- Press coverage of Gen-Z slang and words of the year, 2025–2026 (Folhapress via TNH1, Correio,
  Correio Braziliense, Itatiaia, RFM, Forbes Portugal, O Liberal, Jornal do Comércio, SBT News)
- Idec (Brazilian consumer-protection institute) — https://idec.org.br/
- Grammar descriptions follow standard reference works for learners: M. A. Perini, *Modern
  Portuguese: A Reference Grammar*; J. Whitlam, *Modern Brazilian Portuguese Grammar*; C. Cunha
  and L. Cintra, *Nova Gramática do Português Contemporâneo* (consulted from memory, not re-opened).
