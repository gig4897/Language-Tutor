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

# Conversational-track expansion — cross-check (2026-12-28)

Second, independent AI review of the material added on 2026-12-28 (diff against commit `fbb2572`).
Not a human native-speaker review; that is still owed. Only the new material was reviewed: the 14
new grammar points, the 60 new phrases, the 36 new tasks and the 304 variations (old tasks
included). Nothing older was touched.

## What was checked

| File | Items read | Items changed |
| --- | --- | --- |
| `grammar.json` | 14 points: every explanation, 84 examples, 81 drills, 64 error pairs | 9 points (10 drills, 6 error pairs, 2 explanations) |
| `chunks.json` | 60 phrases with their notes and labels | 1 |
| `tasks.json` | 36 new tasks in full; 304 variations (twist, facts, goal, phrases) | 3 new tasks, 5 variations of older tasks |
| `README.md` | the expansion section | status line and two sentences brought up to date |

How: every Spanish string was read for correctness, naturalness, register and variety. Each drill
was attacked for a second answer (synonym, other tense or mood, tú / usted / ustedes, a regional
form) the way `src/qualify` scores it, and each error pair for "is this really wrong in Latin
American Spanish?". Every token of the new Spanish was matched against the built dictionary pack
(57,329 forms): the only misses are proper nouns, inflected forms and the regional words named in
the notes. `targetGrammar` ids, `kind`, and four uniquely named variations per task were checked
by script. `pnpm validate:content es`: 0 errors, 0 warnings.

Sources opened on 2026-12-28: oficinadelperegrino.com (Spanish and English pages on the
Compostela); English and Spanish Wikipedia (Mexico City Metro Lines 2 and 3, Calle Defensa,
Mercado de San Telmo, Tilcara, Quebrada de Humahuaca, Viñales Valley, Cordillera Blanca, Huaraz,
Cuatro, La Calavera Catrina, Day of the Dead, Pachamama, Pico y placa, Province of Soria,
Colonia del Sacramento, Antigua Guatemala, Carne asada, Cut flowers, Air Passengers Rights
Regulation, Rocoto relleno, Sopa de lima, TransMilenio, San Pedro de Atacama, Arequipa); search
results for the UNESCO text on Huascarán, Granada's tourist office on tapas,
Reuters and Asocolflores on Colombian flowers, argentina.gob.ar and Argentine press on paying
buses without SUBE, INE's rent index, Seville recipes, ADO's ticket types, the EFTA and
law-firm notes on Regulation (EU) 2026/2202. **Could not be opened** (HTTP 403 or empty page):
rae.es (DPD, *Buen uso*), dle.rae.es, whc.unesco.org, eur-lex.europa.eu. The DPD wording on *a lo
mejor* was read only as quoted by the search engine.

## The first team's "least sure" list — what was decided

- `gram:es:softening-requests`, "¿Puedo tener la cuenta, por favor?" — it is a calque, not a
  grammar error, and is heard in US Spanish. Kept for the tutor, but now labelled in the sentence
  itself "(a calque of English: understood, but not what Spanish speakers say)", which also keeps
  it out of model scoring; the note says "Not a grammar mistake but…". The explanation's last line
  no longer says Spanish "does not say" it.
- `gram:es:softening-requests`, drill *quería* — "Buenas tardes, ____ hablar con la doctora Ruiz"
  also took *quisiera*, *quiero*, *necesito*, *podría*. Now "Perdón, no me expliqué bien: lo que
  ____ era cambiar la cita, no cancelarla.", where *era* rules out *quisiera* and *quiero*.
- `gram:es:comparing-preferring`, "Es más difícil que pensaba." — **kept as an error.** The RAE's
  *Buen uso* describes only *de lo que* (and *que lo que*) before a clause; the bare *que* is
  heard in casual speech in every country, belongs to no regional norm, and a careful teacher
  changes it. The note now says so ("sometimes heard in casual speech, but it is not standard").
- `gram:es:certainty-probability`, "A lo mejor venga mañana." — **not an error in the taught
  variety.** The DPD (s.v. *mejor*) says *a lo mejor* is built almost always with the indicative
  "si bien, especialmente en el español americano, también es posible su uso con subjuntivo".
  The pair is replaced by "Supongo que venga mañana." → "…viene…"; the explanation no longer says
  "always" and mentions the Latin American subjunctive; the drill "A lo mejor mi jefe ____ razón"
  (which now had two defensible answers) is "Supongo que mi jefe ____ razón…". *A lo mejor* +
  indicative is still drilled by "____ lo mejor llegamos antes que ellos."
- `gram:es:past-progressive` — "Te ____ esperando tres horas y no llegaste." now opens with
  "Ayer" and ends "y al final no llegaste", a closed event that leaves only *estuve*. "¿Qué ____
  haciendo ustedes cuando empezó el temblor?" also took colloquial *andaban*; now "Mis papás ____
  durmiendo cuando empezó el temblor." (same answer, *estaban*).
- `gram:es:discourse-markers`, "Así, ¿vienes o no?" — odd rather than impossible (*así* opens a
  sentence as "thus" in writing). Now marked "(meant as: so, are you coming or not?)", so it guides
  the tutor and is not scored. The drill "No puedo, es ____ tengo examen" could take *porque*; now
  "—¿Vamos a correr mañana? —Ay, es ____ me duele la rodilla.", where no reason has been asked for
  and only *que* fits.
- `gram:es:concession-aunque`, *tengamos* — the sentence now starts "No sé cuánto falta, pero…",
  so the staying late is unknown and the indicative is excluded.
- `chunk:es:para-no-hacerte-el-cuento-largo` — `variety` widened from "Mexico" to "Mexico and
  other parts of Latin America". No dictionary of regional usage could be found for it (see below).
- `task:es:metro-directions-zocalo` — **correct as written.** Hidalgo to Coyoacán on Line 3
  (direction Universidad) is ten stops; Hidalgo to Xola on Line 2 (direction Tasqueña) is eight;
  Line 3 is olive green. `station-closed` (Allende is the stop before Zócalo) is right too.
- `task:es:ask-way-san-telmo`, `lost-on-the-way` — **correct as written.** Perú is two blocks west
  of Defensa (Defensa, Bolívar, Perú), and from México it is four blocks south to Carlos Calvo
  (Chile, Independencia, Estados Unidos, Carlos Calvo).
- `task:es:cancelled-flight-barajas`, `snowstorm` and `voucher-or-money` — **true today.** Under
  Regulation (EC) 261/2004, still the text in force (the revision, Regulation (EU) 2026/2202, OJ
  2 October 2026, applies from 23 October 2027): no compensation when the cause is extraordinary,
  but care and re-routing are still owed (art. 5(3), art. 9); compensation is paid in money, or in
  vouchers only "with the signed agreement of the passenger" (art. 7(3)).
- **Culture notes** — every new `cultureNote` was checked. Confirmed against a source: Granada's
  free tapa, Colombia's flower exports and the Valentine's peak, the cuatro (ten strings in five
  courses; one of Puerto Rico's national instruments), Huaraz (about 3,050 m, base for the
  Cordillera Blanca, "the world's highest tropical mountain range" in UNESCO's words), Viñales
  (World Heritage 1999), Quebrada de Humahuaca (World Heritage 2003; Tilcara is in it), Pachamama
  offerings in August, pico y placa, Posada's Catrina (c. 1910–1913), the Day of the Dead on the
  UNESCO list (2008), Soria (under 9 inhabitants per km²), Antigua's Spanish schools, rocoto
  relleno and Misti in Arequipa, sopa de lima, TransMilenio, astronomy tourism in San Pedro de
  Atacama. Two were wrong or loose and are fixed below (the Compostela, the Colonia ferry).

## Other substantive changes

### grammar.json

- `gram:es:softening-requests` — error pair "¿Te importa si yo abrir la ventana?" differed from its
  fix in two places (*yo*, the verb) — now "¿Te importa si abrir la ventana?".
- `gram:es:discourse-markers` — error pair "No fui a la fiesta; es que esté cansado." → "…estaba…"
  changed tense as well as mood — now "No voy a la fiesta; es que esté cansado." → "…estoy…".
  Drill "es que ____ que trabajar el sábado" also took *hay* — now "es que yo ____ que trabajar".
- `gram:es:advice-suggestions` — drill "¿Por qué no ____ a la fiesta con nosotros?" took *vienes*,
  *vas*, *viene* and *vienen* — now "Oye, Luis, ¿por qué no ____ a cenar aquí con nosotros el
  sábado?" (tú, and *aquí* asks for *venir*).
- `gram:es:ojala-wishes-regrets` — drill "Ojalá el doctor me ____ buenas noticias" took *dé*,
  *tenga* or *traiga* — now "Ojalá el doctor me ____ de alta mañana…", a fixed expression.
- `gram:es:ya-todavia-aun` — drill "No, gracias, ____ tomé dos." also took *me* — now "____ me
  tomé dos."

### tasks.json

- `task:es:turning-point-camino` (cultureNote) — "must cover at least the last 100 kilometres" is
  no longer the rule. The Pilgrim's Office now asks for "100 km continuos en dirección a Santiago
  en un mismo camino", the final stage included. Reworded to that; Sarria is described as "a
  little over 100 kilometres away".
- `task:es:double-booking-colonia` (cultureNote) — the fast ferry takes a little over an hour
  (sources give 1 h to 1 h 30), not "about an hour".
- `task:es:noisy-neighbour-malasana` — the tutor's line "Tampoco está tan alto, ¿no?" refers to
  *la música* — now "tan alta".
- `task:es:ask-way-san-telmo`, `too-tired-to-walk` — "For the buses you need a SUBE card" is out of
  date: since 2025 Buenos Aires buses have been taking contactless bank cards as well. Now: the
  buses do not take cash; you pay with a SUBE card or, on many lines, a contactless bank card, and
  the visitor has only cash.
- `task:es:menu-del-dia-triana`, `no-gluten` — the spinach with chickpeas was listed as free of
  gluten, but the Seville recipe is thickened with fried bread. It is now on the "with gluten"
  side; the coeliac friend still has a full menu (salad or lentils, hake, flan or fruit).
- `task:es:negotiate-lease-valencia`, `rent-increase-a-year-later` — "the official index, which
  this year is about 3%" → "the official reference index, which this year is between 2% and 3%"
  (INE's index for rent updates was reported at 2.57% for October and 2.32% for November 2026).
- `task:es:bus-ticket-tapo-puebla`, `return-ticket` — the fact now names the Mexican term for a
  return, "viaje redondo", which is what the agent would say; the learner's "de ida y vuelta" is
  understood.
- `task:es:cancelled-flight-barajas`, `with-a-small-child` — "Families with children are given
  hotel rooms first" read like a legal right (the regulation gives priority to people with reduced
  mobility and unaccompanied children) — now "This airline's practice is to…".

### chunks.json

- All 60 are real, frequent phrases with true notes. Only the `variety` above was changed.

## Still uncertain

- **"Es más difícil que pensaba."** as an error rests on the *Buen uso* summary and the
  reviewer's judgment; the NGLE paragraph could not be read. If a native reviewer finds it
  acceptable, mark it "(informal)" as the calque is marked.
- **"Supongo que venga mañana."** (the new error pair) is wrong by the standard grammar of
  *suponer*; not looked up for Caribbean speech, where the subjunctive spreads further.
- **Drills still separated only by the English gloss**, because softening is by nature optional:
  *podrías* / *puedes* ("could you"), *Sería* / *Es* ("Would it be"), *diría* / *creo* ("I'd
  say") in `softening-requests`; *Como* / sentence-initial *Porque* ("Since") in
  `cause-consequence-connectors`; *por fin* / *por suerte* ("at last") in `narrative-connectors`;
  *tiene* / *tendrá* ("is right") in the new `certainty-probability` drill. Near-synonyms where the
  stated answer is the usual one: *se hizo* / *se volvió arquitecta*, *volver* / *poner loco*.
  The -ra / -se forms remain interchangeable.
- `chunk:es:para-no-hacerte-el-cuento-largo` — its use outside Mexico is the reviewer's
  knowledge (and the first team's); the only attestation found online was Mexican.
- `task:es:ask-way-san-telmo`, `too-tired-to-walk` — how many Buenos Aires bus lines take bank
  cards is changing month by month; "on many lines" was true in the sources read.
- `task:es:negotiate-lease-valencia` — one source mentions a decree capping rent updates at 2%
  until the end of 2027; not confirmed, and the variation does not depend on it.
- **Language-use notes** in the new tasks (usted in Bogotá and Costa Rica, vos in Uruguay, *piso*,
  *coche*, *quincho*, *menú*, *trancón*, *plata*, *ripio*, *retirar*, *reclamo*, *pasaje*, *la
  luz*) agree with the reviewer's knowledge; dle.rae.es could not be opened to confirm the
  regional marks. "Guadalajara is often called Mexico's Silicon Valley", "la España vaciada", the
  Spanish timetable debate and the Monterrey *carne asada* are common knowledge and were not
  matched to a page.
- Prices, timetables, procedures and medical advice inside `tutorFacts` are scenario material.
  The doses and warning signs in `task:es:sprained-ankle-huaraz` and the pharmacy variations are
  ordinary first-line advice, but they were not checked against a clinical source.

# Task variations, second reading (2026-12-29)

An independent AI second reader, not the author, read the goal steps, facts, roles, twists and hint
phrases of all 304 variations in `tasks.json`, together with the base facts and base phrases that a
variation inherits. No reference work was looked up; no human native speaker has read them yet.

## What was changed

Hint phrases (9 variations):

- `ask-way-san-telmo` / `to-puerto-madero`: "Disculpá, ¿cómo llego…?" → "Disculpa, ¿cómo llego…?";
  `invite-friend-asado` / `fede-invites-you`: "¿A qué hora querés que llegue?" → "…quieres que
  llegue?"; `party-small-talk-montevideo` / `second-meeting`: "¿Hace cuánto que venís…?" →
  "…vienes…?". The learner is not asked to produce vos forms (see `README.md`).
- `dentist-appointment-phone` / `nothing-after-five`: "El jueves puedo salir antes del trabajo." can be
  read as "go out before work" → "…salir temprano del trabajo."
- `tour-refund-san-pedro` / `voucher-only`: "Un vale por un año" reads as a voucher that buys a year →
  "Un vale válido por un año…"
- `plan-surprise-party-santo-domingo` / `rain-forecast`: "¿Y si lo pasamos…?" had no masculine noun to
  refer to → "¿Y si pasamos la fiesta al garaje de tu tía?"
- `meet-hostel-roommate-cusco` / `she-leaves-at-five` ("juntos / juntas") and `pick-series-lavapies` /
  `no-evening-in-common` ("cada uno / cada una"): both genders given, as elsewhere in the pack.
- `open-bank-account-san-jose` / `no-proof-of-address`: it inherited "¿Sirve el contrato de alquiler
  como comprobante?" although the twist says there is no contract. It now has its own six phrases, four
  of them new, which nobody else has read.

Facts, a role and a twist (4 variations):

- `future-plans-guadalajara` / `ten-years-ago`: Fernanda is 31, so ten years ago she was 21, but the knee
  injury that ended her plan was "at twenty" → "at twenty-two".
- `order-tapas-la-latina` / `friend-eats-no-meat`: warned about an ensaladilla that is not among today's
  tapas and left out the boquerones, which are. It now names the boquerones as fish.
- `ask-way-san-telmo` / `he-is-a-visitor-too`: the role said the first man "can only say" that he does
  not know the city, while his facts have him suggest the kiosk. The role now says so too.
- `try-on-jacket-fuencarral` / `zip-sticks`: "the last M" → "the last M in dark green"; the base facts
  also have an M in navy.

No goal or goal step was changed.

## Still uncertain

- **Settled afterwards:** `mostly-your-fault` now has its own phrases (the inherited ones pulled against
  owning up), and the vos forms offered to the learner in the base phrases of
  `ask-way-san-telmo`, `invite-friend-asado`, `choose-trip-patagonia-iguazu`, `party-small-talk-montevideo` and
  `settle-flatmate-conflict-almagro` are now tú forms, as the README asks. "¿Desayunamos juntos
  mañana?" in `meet-hostel-roommate-cusco` has no feminine marked. The five new phrases of
  `mostly-your-fault` and the four of `no-proof-of-address` have not had a second reader.
- **Inherited phrases that do not help much**, though they contradict nothing: present-tense family
  phrases in `family-photos-host-antigua` / `family-when-you-were-ten`, past-tense trip phrases in
  `trip-story-train-granada` / `dream-trip`, future plans in `future-plans-guadalajara` /
  `ten-years-ago`.
- For a native speaker: "di marcha atrás contra un poste" (Argentina), "¿Con cuánto tiempo tendría que
  avisar?" (Spain, where *antelación* is usual), "cuando ven pantallas de noche" (Mexico) and "Me estoy
  quedando en una pensión" (Costa Rica). All are correct; whether they are what people there would say
  is the question.
