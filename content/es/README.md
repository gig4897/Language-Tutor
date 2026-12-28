# Spanish (`es`) authored content

AI-drafted and AI-cross-checked on 2026-12-27; not yet reviewed by a human native speaker.
Corrections by pull request are welcome. An independent second review was done the same day:
its changes and open questions are in `REVIEW.md`.

## Variety

- **Latin American Spanish, Mexican-neutral.** Vocabulary defaults to Mexican usage where countries
  differ (*boleto, celular, jugo, papa, carro, departamento, lentes*), and
  *ustedes* is the only plural "you".
- **Spain-only forms are for recognition.** `gram:es:recognising-vosotros` teaches *vosotros / os /
  vuestro* for understanding; tasks set in Spain let the tutor character use them, but the learner is
  never asked to produce them. `gram:es:recognising-voseo` does the same for Rioplatense *vos*.
- **Seseo** is assumed throughout (`z`, `ce`, `ci` = /s/); the Castilian /θ/ is described in notes.
- Tasks and culture notes set outside Mexico use that country's own everyday words in the tutor's
  lines (*arriendo* in Colombia, *piso / móvil / alquiler* in Spain, *vos* forms in Argentina and
  Uruguay) and say so in `cultureNote`.

## Conventions

- **No romanisation.** `rom` is omitted everywhere except `script.json`, where it holds a rough
  English-based respelling or a short reading hint ("ah", "ny", "(silent)").
- **`variety`** on a chunk is a plain-English list of where the phrase belongs (e.g. "Mexico",
  "Colombia"). No `variety` means it is understood and usable everywhere.
- **Register** follows the shared labels. *formal* = usted situations; *neutral* = safe with anyone;
  *informal* = tú situations; *colloquial* = relaxed speech among people who know each other.
- **Slang regions** are ISO 3166-1 alpha-2 codes, plus `online` for social-media usage.
- **Grammar drills** contain exactly one `____`. The answer is fixed by the sentence together with its
  English translation (`en`); no hint is printed in the Spanish text. Where a point contrasts two
  varieties (vosotros, voseo) the drill gives the regional sentence and asks for the neutral form.
- **Cloze answers are case-sensitive** as written: a capital letter means the gap starts the sentence.
- **Error pairs** (`commonErrors`): `wrong` is a sentence a careful teacher would change and `right` is
  the smallest natural fix. A sentence that is only wrong in context carries a parenthesis saying so
  ("(meant as: …)"); such pairs guide the tutor and are not used to score models.
- **Grammar examples in a regional form** (vosotros, vos, "diez para las ocho") carry `variety`.
- **Sound contrasts** teach what English speakers mis-hear. `sound:es:p-t-k-vs-b-d-g` pairs
  unaspirated /p t k/ with /b d g/ because that is the confusion unaspirated stops cause.
- **Ids** are permanent lowercase ASCII slugs (`gram:es:ser-vs-estar`). Accented letters are dropped
  in ids only (`slang:es:guey`, `script:es:enye`).
- `imageId` is unset everywhere and there is no `images.json`; images are curated separately.
- Prices, timetables and names inside `tutorFacts` are scenario material for the information gap, not
  claims about the real world. Facts in `cultureNote`, `culture.json` and `slang.json` are meant to be
  true as of the `asOf` date.

## Sources and how items were checked

- **Grammar**: written to agree with the standard references, which a reviewer should use to check
  it: Real Academia Española and ASALE, *Nueva gramática de la lengua española* and *Diccionario
  panhispánico de dudas* (https://www.rae.es/dpd/); Butt, Benjamin and Moreira Rodríguez, *A New
  Reference Grammar of Modern Spanish*. The grammar points were not individually looked up online;
  regional labels and word meanings that they rely on were checked in dle.rae.es.
- **Spelling of every Spanish string** was machine-checked against a 1.2-million-form Spanish
  subtitle word list (hermitdave/FrequencyWords, OpenSubtitles 2018); the only forms not found are
  recent words (*pódcast, cooficial, ecuatoguineano, stalkear, funar*).
- **Slang**: each entry has at least two sources from different sites that were opened and read on
  2026-12-27: *Diccionario de la lengua española*, 24th ed. (https://dle.rae.es), *Diccionario de
  americanismos* (https://www.asale.org/damer/), the RAE *Observatorio de palabras*
  (https://www.rae.es/leia/observatorio-de-palabras), English Wiktionary, SpanishDict, and news
  coverage of FundéuRAE's word of the year (https://www.fundeu.es/palabra-del-ano-2026/).
  The Colegio de México's *Diccionario del español de México* could not be reached from the build
  environment and should be consulted in review.
- **Word-of-the-year winners** (*vivienda* 2026, *arancel* 2025, *dana* 2024) are standard, neutral
  words, so they are recorded in `cult:es:palabra-del-ano` rather than mislabelled with a slang
  register. The 2026 finalist *aura*, which is youth slang, is in `slang.json`.
- **Culture notes**: every source URL was fetched on 2026-12-27 and the stated facts were matched
  against the page text (UNESCO intangible-heritage and World Heritage pages, English Wikipedia,
  FundéuRAE, dle.rae.es).
- **Pseudowords** were checked against the subtitle word list, dle.rae.es and Wiktionary; none has a
  Spanish entry or an attested form.
