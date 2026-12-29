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

## Conversational-track expansion (2026-12-28)

AI-drafted on 2026-12-28 and cross-checked the same day by a second, independent AI reviewer (its
changes and open questions are in `REVIEW.md`); not yet reviewed by a human native speaker.
Nothing that existed before was changed: new entries are appended at the end of each file, and
the 40 original tasks gained only a `variations` field.

### What was added

| File | Added | New total (A1 / A2 / B1 / B2) |
| --- | --- | --- |
| `tasks.json` | 36 tasks; 304 variations (4 on every task, old and new) | 76 (12 / 16 / 28 / 20) |
| `grammar.json` | 14 points (8 at B1, 6 at B2), 81 drills, 64 error pairs | 75 (19 / 18 / 24 / 14) |
| `chunks.json` | 60 set phrases (41 at B1, 19 at B2) | 160 (57 / 28 / 54 / 21) |

- **Personal tasks** (`kind: "personal"`, 12): family (Antigua Guatemala), daily routine (Quito),
  hobbies (bus to Arequipa), food (Mérida) at A2; work (Bogotá), a trip (train to Granada),
  childhood (Córdoba, AR), a problem solved (Sucre), music (San Juan) at B1; plans (Guadalajara),
  a turning point (Camino de Santiago), life here and at home (Santiago) at B2.
- **Situation tasks** (`kind: "situation"`, 14): double booking (Colonia), wrong delivery (Buenos
  Aires), noisy neighbour (Madrid), missed connection (Guayaquil), refund refused (San Pedro de
  Atacama), misunderstanding with a landlady (Puebla), doctor after a fall (Huaraz), bank account
  (San José) at B1; flat-share interview (Santiago), organising a party (Santo Domingo), giving
  instructions (Panama City), a bad phone line (Viñales), misunderstanding with a colleague (Lima),
  disputed car-rental charge (Bariloche) at B2.
- **Discussion tasks** (`kind: "discussion"`, 10): city or countryside (Madrid), cooking or eating
  out (Lima), car or public transport (Bogotá), children's screen time (Monterrey), how to learn a
  language (San José) at B1; remote work (Montevideo), Día de Muertos and Halloween (Pátzcuaro), a
  tourism project (Tilcara), Spain's timetable (Seville), a job in the capital (Bucaramanga) at B2.
- **Grammar** (ids `gram:es:…`): `narrative-connectors`, `past-progressive`, `ya-todavia-aun`,
  `softening-requests`, `discourse-markers`, `cause-consequence-connectors`, `advice-suggestions`,
  `comparing-preferring` (B1); `concession-aunque`, `lo-adjective-focus`, `ojala-wishes-regrets`,
  `certainty-probability`, `verbs-of-becoming`, `present-perfect-subjunctive` (B2). Reported speech,
  accidental *se* and *llevar* + gerund were already in the pack and were not repeated.
- **Set phrases**: holding the floor and buying time, checking understanding, asking for a
  rephrasing, getting round a missing word, giving and softening opinions, agreeing and
  disagreeing, reacting, telling a story, changing topic, closing a conversation, repairing a slip.

### Conventions used in the new material

- **Variations** replay a task with one thing changed. `tutorFacts` in a variation lead the
  task's own facts, or are the whole truth where `factsReplace` is set; `goal` is given whenever
  the twist changes the outcome, with its own `successCriteria`. Variation ids are unique within their task only (`switch-sides` appears in several).
  Where a variation changes the tutor's character (an older traveller, a night porter, a neighbour
  who answers the wrong number) `tutorRole` says who the tutor now is.
- **Address** follows the place and the relationship: usted with hosts, officials, older strangers
  and, as a friendly default, in Bogotá and Costa Rica; tú between friends and people of the same
  age; vos from the tutor in Argentina and Uruguay and vosotros from the tutor in Spain, while the
  learner's own lines in `usefulChunks` stay in tú / usted / ustedes.
- **Regional words** in a task belong to its country and are named in `cultureNote` (*pasaje*,
  *reclamo*, *retirar*, *ripio*, *trancón*, *quincho*, *piso*, *coche*, *plata*). Words from the
  slang store are used only where `slang.json` lists that country.
- **Drills**: one gap, one answer. Where two verbs or two moods would both be grammatical, the gap
  was moved to a word that has no rival (*debe ____ estar* rather than *____ de estar*, which also
  takes *ha*; *todavía ____ he visto*, because *todavía* and *aún* are interchangeable) or the
  English gloss names the meaning. No drill has *todavía* or *aún* as its answer for that reason.
- **Error pairs**: every `wrong` is a sentence a careful teacher would change; three are wrong only
  for the meaning stated in "(meant as: …)" and one is labelled in the same way as a calque of
  English, so those four are not used to score models. Forms that natives use were left out on purpose
  (*prefiero X que Y*, *no vivo más aquí*, sentence-initial *porque*, *te sugiero ir*, *yo que tú
  hablaba*); the few that are unidiomatic rather than ungrammatical are listed below.
- **Facts**: every `cultureNote` states only what the author is confident of; seven new tasks have
  none. Prices, timetables, procedures and the projects under discussion (the Tilcara hotel, the
  bank's requirements, the rental company's rules) are scenario material, not claims.
- Spelling of every new Spanish string was machine-checked against the same subtitle word list as
  before; the only forms not found are *suadero* and the name *Yadira*.

### For the next reviewer

Least certain, in the author's own judgment when the material was written. The cross-check went
through every item on this list; what was changed, what was kept and what is still open is in
`REVIEW.md` ("Conversational-track expansion — cross-check").

- `gram:es:softening-requests` — the error pair "¿Puedo tener la cuenta, por favor?" is a calque
  that teachers correct, but it is unidiomatic rather than ungrammatical. Its drill answer
  *quería* is separated from *quisiera* only by the gloss ("I wanted to").
- `gram:es:comparing-preferring` — "Es más difícil que pensaba." is given as wrong (standard: *de
  lo que pensaba*); it is heard in speech.
- `gram:es:certainty-probability` — "A lo mejor venga mañana." is given as wrong; the subjunctive
  after *a lo mejor* is non-standard but attested in parts of Latin America.
- `gram:es:past-progressive` — drill "Te ____ esperando tres horas…" expects *estuve*; some
  speakers also accept *estaba*. "¿Qué ____ haciendo ustedes…?" also admits colloquial *andaban*.
- `gram:es:discourse-markers` — "Así, ¿vienes o no?" is given as wrong (odd rather than
  impossible); drill "es ____ tengo examen" could just take *porque*.
- `gram:es:concession-aunque` — drill "aunque ____ que quedarnos" expects *tengamos*; the
  indicative is possible if the speaker already knows they will have to stay.
- `gram:es:ojala-wishes-regrets`, `gram:es:concession-aunque` — the -se forms (*hubiese*) are
  equally correct wherever a -ra form is the answer, as in the original pack.
- `chunk:es:para-no-hacerte-el-cuento-largo` — labelled "Mexico"; it is used more widely.
- `task:es:metro-directions-zocalo` variations `to-coyoacan` (ten stops on Line 3) and
  `he-mishears` (Xola, eight stops on Line 2), and `task:es:ask-way-san-telmo` variation
  `lost-on-the-way` (street grid south of Plaza de Mayo): real-world detail written from memory.
- `task:es:cancelled-flight-barajas` variations `snowstorm` and `voucher-or-money` restate EU
  passenger rights (no compensation in extraordinary circumstances; vouchers only with the
  passenger's signed agreement) without a fresh look at the regulation.
- Culture notes that rest on general knowledge and were not looked up: Granada's free tapa, the
  Compostela's 100-kilometre rule, Colombia's flower exports, the Puerto Rican cuatro, Huaraz and
  the Cordillera Blanca, Viñales and the Quebrada de Humahuaca as World Heritage sites, "pico y
  placa", Posada and the Catrina, Soria's low population density.

## Task variations: goal steps and contradictions (2026-12-29)

Until this date most variations had a goal but no steps, and the app cut the steps out of the goal
sentence. They are now written out. As it stands, of 304 variations:

- **304 have their own `successCriteria`**: things the learner does, which an observer could tick from
  the transcript, in the order they would happen.
- **108 set `factsReplace`**: a fact of the base task contradicted the twist, so the variation’s
  `tutorFacts` are the whole truth for that replay. Otherwise they lead the task’s own facts.
- **18 set `tutorRole`**: somebody else takes the character’s place, two people share it, or the
  twist reverses the person’s attitude.
- **19 set `learnerRole`**: the twist makes the task’s own description of the learner untrue.

A variation’s `usefulChunks` replace the task’s, so they have to stand on their own.
