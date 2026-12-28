# Spanish (`es`) — independent cross-check

Date: 2026-12-27. Second, independent AI review of the pack written by the first content team.
Not a human native-speaker review; that is still owed.

## What was checked

| File | Items read | Items changed |
| --- | --- | --- |
| `grammar.json` | 61 points: every explanation, 360 examples, 339 drills, 196 error pairs | 39 points (26 drills, 29 error pairs, 2 explanations, 13 example labels) |
| `script.json` | 29 units | 12 (3 substantive, 9 respelling only) |
| `sounds.json` | 7 contrasts, 54 pairs | 1 (one pair removed) |
| `chunks.json` | 100 | 1 |
| `tasks.json` | 40 | 5 (culture notes and one tutor fact; no `imageId` touched) |
| `culture.json` | 50; sources opened for 15 notes | 1 (no `imageId` touched) |
| `slang.json` | 30; all 8 flagged entries and 9 others re-checked against two sources | 9 |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences, 10 prompts | 2 pairs of sentences reordered |

How: every Spanish string was read for correctness, naturalness, register and variety (Latin
American, Mexican-neutral). Every token was also matched against the built dictionary pack
(42,421 headwords); the only misses are proper nouns, regional words and the deliberate errors.
Drills and error pairs were read a second time the way the model exam uses them
(`src/qualify`): a drill is scored against its single `answer`, an error pair's `wrong` must be
something a careful teacher would change, and grammar examples must be sentences a careful
teacher would leave alone.

Sources opened: Diccionario de americanismos (asale.org/damer), English Wiktionary, UNESCO,
English Wikipedia, EUR-Lex, European Commission, Público, Infobae, El Universal (MX).
**Could not be opened from the review environment** (HTTP 403 or blocked): dle.rae.es,
rae.es (DPD, Observatorio de palabras) and fundeu.es. Claims that rest only on those are listed
under "Still uncertain".

## Substantive changes

### grammar.json — drills that had a second reasonable answer

- `gram:es:verb-plus-infinitive` — "¿Qué ____ comer, señora?" was glossed "would you like" (also fits *desea*, *quisiera*) — gloss is now "What do you want to eat".
- `gram:es:muy-vs-mucho` — "Te quiero ____." glossed "very much", which the same point says is *muchísimo* — gloss is now "a lot".
- `gram:es:demonstratives` — "____ es mi esposo, Daniel." also takes *Él*, the usual way to introduce a person — now "____ es mi carro nuevo."
- `gram:es:present-stem-changing` — "¿A qué hora ____ la película?" took *empieza* or *comienza* — now "¿A qué hora ____ el banco los sábados?" → *cierra*.
- `gram:es:ser-vs-estar` — "Estos tamales ____ muy ricos." took *son* or *están* — now opens with "Mmm," so it is a reaction (*están*).
- `gram:es:saber-vs-conocer` — "Mi abuela ____ hablar náhuatl." glossed "can speak" (also *puede*) — gloss now "knows how to speak". Same fix in `gram:es:subjunctive-relative-clauses` ("…que ____ tocar el violín").
- `gram:es:preterite-regular` — "Mi hermana ____ medicina en Bogotá." (*estudió* / *estudiaba*) now has "seis años"; "Yo ____ a las seis de la mañana." (*llegué* / *llegaba*) is now "Ayer ____ al aeropuerto a las seis de la mañana."
- `gram:es:indefinite-negative-words` — "No tengo ____ idea." also takes *ni* — now "No, gracias; no tengo ____ pregunta."
- `gram:es:diminutives` — "Espera un ____" gloss now says "a little moment" so that *momento* is not equally good.
- `gram:es:por-vs-para` — "Pasamos ____ tu casa" and "Cambié mis dólares ____ pesos" both also take *a* in Mexico — now "Paso ____ ti a las ocho." and "Pagué quinientos pesos ____ los boletos."
- `gram:es:commands-formal` — "____ derecho dos cuadras…" (*Vaya*; the natural verb is *Siga*) — now "Señor, ____ al médico si mañana no se siente mejor."
- `gram:es:present-subjunctive-forms` — "Espero que ____ un buen viaje." and "Quiero que ____ la verdad." fitted *tengas / tenga / tengan* and *sepas / sepa / sepan* — now pinned to tú ("…con tu familia", "que tú ____"); "Ojalá que ____ sol mañana." took *haga* or *haya* — now "Ojalá que no ____ frío mañana."
- `gram:es:subjunctive-wishes-influence` — "…que ____ más agua." took *tome* or *beba* — now "más verduras" → *coma*.
- `gram:es:subjunctive-emotion-doubt` — "Me alegra que ____ bien." (*estés / esté / estén*) — now "Me alegra que tú y tu familia ____ bien." → *estén*.
- `gram:es:future-simple` — "No te preocupes, yo lo ____." is most naturally *hago* — now "Según el pronóstico, mañana ____ mucho calor." → *hará*.
- `gram:es:impersonal-passive-se` — "se ____ mucho mate" (*toma / bebe*) now "se ____ mucha carne" → *come*; "Se ____ mesero…" gloss "wanted" (also *solicita*, *necesita*) now "Looking for…"; "¿Se ____ entrar…?" gloss "Is it allowed" (also *permite*) now "Can you go in…".
- `gram:es:subjunctive-adverbial-clauses` — "antes de que ____ el tráfico" (*empiece / comience*) — now "antes de que ____ el banco" → *cierre*.
- `gram:es:subjunctive-relative-clauses` — "un trabajo que me ____ viajar" (*permita / deje*) — now "un trabajo que ____ más flexible" → *sea*.
- `gram:es:imperfect-subjunctive` — "No pensé que ____ tanta gente." also takes *habría* — now "Me sorprendió que ____ tanta gente."

### grammar.json — error pairs whose `wrong` was not really wrong, or whose `right` was not the smallest fix

- `gram:es:hace-time-expressions` — "He vivido aquí por tres años." is normal Latin American Spanish — now "Vivo aquí por tres años."; "Llegué dos días atrás." is valid Spanish — now "Llegué dos días hace."
- `gram:es:reported-speech` — "Me preguntó si yo tengo hambre." and "Dijo que irá mañana." are both acceptable when the situation still holds — both now have a past frame that makes the shift obligatory ("Ayer me preguntó si tengo hambre y le dije que no." / "La semana pasada dijo que vendrá el lunes, pero no vino.").
- `gram:es:commands-informal` — "No habla tan rápido." and "Hace la tarea." are correct statements — now "Oye, no habla tan rápido, por favor." and "Por favor, hace la tarea, hijo."
- `gram:es:gustar-type-verbs` — "Me gusta tu hermano." is a correct sentence (it implies attraction) — now marked "(meant as: he is a nice person)", which also keeps it out of model scoring. Same treatment for `gram:es:verb-periphrases` "Paré de fumar." and `gram:es:subject-pronouns` "Yo quiero un café y yo quiero agua." (heavy, not wrong).
- `gram:es:subject-pronouns` — added a real error for the point: "Hola, es yo, Ana." → "Hola, soy yo, Ana."
- `gram:es:indirect-object-pronouns` — "Doy el libro a Ana." is grammatical — now "Doy el libro a ella.", where *le* is obligatory; the note says the difference.
- `gram:es:adjective-agreement` — "la blanca casa" is possible (literary) — now "Me gusta la mexicana comida."
- `gram:es:tu-vs-usted` — "Señora, ¿cómo estás? ¿Y tu familia?" is a register choice — now a real mismatch: "Señora, ¿cómo está usted? ¿Y tu familia?"
- `gram:es:commands-formal` — "Señor, pasa por aquí." likewise — now "Señor, pasa por aquí y siéntese, por favor."
- `gram:es:ser-vs-estar` — "Soy aburrido en esta clase." can be read as correct — now "Hoy soy aburrido; no tengo nada que hacer."
- `gram:es:preterite-vs-imperfect` — "Ayer iba al cine con Ana." can be correct background — now continues "…y vimos una película muy buena."; "Estaba en México por dos semanas." differed from its fix in two places — *por* removed.
- `gram:es:verb-periphrases` — "Yo justo llegué." is used in the Río de la Plata — now "He justo llegado."
- `gram:es:subjunctive-adverbial-clauses` — "Antes de que yo salga, apago la luz." is grammatical — now "Antes de que salgo, apago la luz."
- `gram:es:subjunctive-relative-clauses` — "Busco un hotel que tiene alberca." is correct if the hotel is known — now adds "pero no sé si hay alguno".
- `gram:es:imperfect-subjunctive` — "Ojalá tengo más dinero." had two valid fixes (*tenga*, *tuviera*) — now "Ojalá tenía más dinero."
- `gram:es:conditional-perfect` — "Si estudié más, aprobaría." was ambiguous about what was meant — now "Si estudié más el año pasado, habría aprobado."
- `gram:es:subjunctive-emotion-doubt` — "Me alegro que estás bien." held two errors — now "Me alegra que estás bien."; the *de* rule moved to the note.
- Smallest-fix corrections to `right` only: `gram:es:ir-a-infinitive` ("Voy a comer con Ana mañana."), `gram:es:reflexive-verbs` ("Yo me levanto a las seis."), `gram:es:conditional` ("De niño, yo jugaba en este parque."), `gram:es:past-perfect` ("Cuando llegué, ya había empezado la película."), `gram:es:present-subjunctive-forms` (`wrong` now "Quiero que vienes.").
- `gram:es:imperfect` — note "Age in the past is always imperfect" was an over-generalisation — reworded.

### grammar.json — explanations and labels

- `gram:es:telling-time-dates` — "diez para las ocho" was labelled "Latin America" and "menos" "Spain" — now "Mexico and much of Latin America" against "Spain and some other countries, such as Argentina", with "both are understood everywhere"; the example carries `variety`.
- `gram:es:personal-a` — "Not after *tener*" stated as absolute — now "normally not after *tener*".
- `gram:es:recognising-vosotros`, `gram:es:recognising-voseo` — the 12 regional examples now carry `variety` ("Spain" / "Argentina") as well as the label in `en`.

### sounds.json

- `sound:es:e-vs-ei` — removed the pair *vez / veis*: *veis* is a vosotros form, which this course teaches for recognition only. *penar / peinar* kept: *penar* is a real, unrestricted (if bookish) word. Six pairs remain.

### script.json

- `script:es:j` — example "México" has no letter j (it belongs to the x unit) — replaced with "jueves".
- `script:es:h` — "Always silent" now mentions the one exception, the pair *ch*.
- `script:es:s` — example "mismo" contradicted the note (s before m is usually voiced) — replaced with "visita".
- Respellings in ten notes brought into line with the vowel units (ah, eh, ee, oh, oo; capitals for stress): e.g. "hen-te" → "HEN-teh", "NA-tha" → "NAH-thah", "wa-HA-ka" → "wah-HAH-kah".

### chunks.json

- `chunk:es:a-que-te-dedicas` — a tú form labelled "neutral" — now "informal", with the usted form in the note, as the other tú chunks have.

### tasks.json

- `task:es:cancelled-flight-barajas` — the legal detail is now true as of today: Regulation (EC) 261/2004 is still the text in force; the revision, Regulation (EU) 2026/2202 (OJ 2 October 2026), applies from 23 October 2027 and keeps the 250 / 400 / 600 euro amounts and the three-hour threshold (checked on EUR-Lex). The tutor fact now names the 14-day notice rule instead of "short notice".
- `task:es:negotiate-lease-valencia` — deposit law verified (Ley de Arrendamientos Urbanos, art. 36: one month for a home; additional guarantee capped at two months on standard contracts); the note now cites it.
- `task:es:ceviche-class-barranco` — "lunch-only" softened to what sources support: traditionally a lunchtime dish; many cevicherías close by late afternoon.
- `task:es:prepaid-sim-medellin` — "reina" → "mi reina"; the claim itself is supported (terms of endearment from shop staff in Medellín).
- `task:es:train-tickets-machu-picchu` — entry tickets "must be bought in advance" → "should be bought well in advance" (some are sold on the spot).

### culture.json

- `cult:es:la-once` — "The name goes back to a mid-morning snack" is not what the source says (it calls the popular etymology unfounded) — now says the origin of the name is not settled.
- Confirmed against their sources and left unchanged: `mundial-2026`, `mundial-2022`, `palabra-del-ano`, `garcia-marquez`, `hablantes-de-espanol`, `tacos-al-pastor`, `beso-de-saludo`, `dos-besos`, `bad-bunny`, `el-chavo-del-ocho`, `signos-de-apertura`, `corridos-tumbados`, `ceviche`, `diccionario-rae`.

### slang.json

- `slang:es:boludo` — usage note rewritten to say exactly what is true: extremely common among friends in Argentina and Uruguay as "dude"; rude to a stranger, an elder or in anger. Kept register `vulgar`, offensiveness 2 (DAmer and Wiktionary both mark the insult vulgar and the vocative colloquial). DAmer added as a source.
- `slang:es:chela` — regions were MX, PE, CL; DAmer gives Mx, Gu, Ho, ES, Ni, Co, Ec, Pe, Bo and Wiktionary adds Chile — now MX, GT, SV, HN, NI, CO, EC, PE, BO, CL.
- `slang:es:que-onda` — regions gained NI and BO (DAmer); usage now says it is most at home in Mexico and Central America and mainly youth speech in the Southern Cone.
- `slang:es:chamba` — region list confirmed (a subset of DAmer's); DAmer added as a source.
- `slang:es:orale` — origin (*ora* + *-le*) and regions (Mx, Gu, Ho, ES) confirmed; DAmer added as a source.
- `slang:es:pura-vida` — origin softened: usually traced to the 1956 Mexican film, spread in Costa Rica afterwards and widely in the 1980s; "not certain". Wikipedia film article added.
- `slang:es:funar` — "widely understood on Latin American social media" → "also used as internet slang by young people in other Latin American countries" (Wiktionary: "originally Chile, in other countries slang or Internet slang"); El Universal added.
- `slang:es:aura` — meaning and FundéuRAE finalist status confirmed in Público and Infobae; Infobae added as a fourth source.
- `slang:es:padre` — example "¡Qué padre que vienes…!" → "…que vengas…", to agree with the subjunctive taught in `gram:es:subjunctive-emotion-doubt`.
- Also re-checked against DAmer and Wiktionary, unchanged: güey, parce, chido, neta, fresa, bacán, pana, lana.

### checkpoint.json

- All 60 pseudowords are absent from the dictionary pack and from English and Spanish Wiktionary.
- Two pairs of imitation sentences swapped so that length rises without a step back inside A2 and B2.

## Still uncertain

- **dle.rae.es, rae.es and fundeu.es could not be opened.** Not independently re-verified: the Observatorio claims in `slang:es:random` (date and regions), `cringe`, `crush`, `stalkear`; the DLE regional marks behind `lana`, `plata`, `chévere`, `guagua`, `pololo`, `vale`, `tío`, `guay`. The 99,990-entry figure in `cult:es:diccionario-rae` was confirmed in one newspaper only.
- **"menos" in Argentina** (`gram:es:telling-time-dates`) is the reviewer's knowledge; no source found that names the country. The DPD wording found says "para" is used "in much of America".
- **Drills that still have a near-synonym**: *suelo* / *acostumbro* (`verb-periphrases`), *acabó* / *terminó* (`accidental-se`), *esté* / *quede* (`subjunctive-relative-clauses`), *pequeña* / *chica* (`adjective-agreement`), *entiendo* / *comprendo*, and the -ra / -se forms of the imperfect subjunctive. The stated answer is the most likely one in each case.
- **Error pairs that are unidiomatic rather than ungrammatical**, kept because every teacher corrects them: "Me lavo mis manos.", "Mi cabeza duele.", "Es hablado español aquí.", "Es el más alto en la clase.", "Se vende boletos aquí.", "Quería que vengas a mi fiesta." (the last is common in Andean and Rioplatense speech).
- **Regional examples as exam "correct sentences"**: the vosotros and vos examples are correct in their regions, but a model told the learner is studying Latin American Spanish may rewrite them. They now carry `variety`; the exam bank should skip examples that have one.
- `slang:es:funar` — spread beyond Chile rests on Wiktionary's label and Mexican press explainers, not on a dictionary.
- `task:es:train-tickets-machu-picchu` — ticketing rules for the site change often.
- Prices, timetables and names in `tutorFacts` are scenario material and were not checked against the real world. The legal statements were: EU passenger rights and the Spanish deposit law were verified online; Colombia's two-month trial period and Chile's 40-hour law agree with the reviewer's knowledge but were not looked up.
