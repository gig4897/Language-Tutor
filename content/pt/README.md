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

## Conversational-track expansion (2026-12-28)

Added to give the B1–B2 stretch enough material for several hundred conversations. AI-drafted,
self-reviewed in a second pass and then cross-checked by an independent reviewer (changes and open
points are in the last section of `REVIEW.md`); not yet checked by a human teacher.
Nothing that existed before was changed, except that every earlier task gained a `variations` list
and seven earlier tasks gained a `kind` (see below).
New entries are at the end of each file. `pnpm validate:content pt`: 0 errors, 0 warnings.

| File | Added | New total |
| --- | --- | --- |
| `tasks.json` | 36 tasks, and 295 variations (154 on the 40 earlier tasks, 141 on the new ones) | 76 tasks: A1 12, A2 16, B1 28, B2 20 |
| `grammar.json` | 14 points (9 at B1, 5 at B2), 84 drills | 75 points: A1 20, A2 22, B1 24, B2 9 |
| `chunks.json` | 60 set phrases (46 at B1, 14 at B2) | 160 phrases: A1 46, A2 38, B1 61, B2 15 |

### Tasks

- **12 `personal`** (A2 × 4, B1 × 5, B2 × 3): daily routine (Fortaleza), food you cook and miss
  (Belém), the weekend (Porto), where you live and grew up (Maputo), a trip (Lisbon–Porto train),
  your job (Recife), a childhood memory (Luanda), a problem and how it was solved (Belo Horizonte),
  sport and free time (Curitiba), plans and hopes (Santo Antão), music, films and series (Porto
  Alegre), life at home and abroad (Braga).
- **14 `situation`** (B1 × 8, B2 × 6): a double booking (Pipa), a wrong delivery (Manaus), a noisy
  neighbour (Goiânia), a missed connection (Porto-Campanhã), a refund refused (Luanda), opening a
  bank account (Faro), a flat-share interview (Florianópolis), organising a farewell (Vitória), a
  call on a bad line (Fogo), a deposit dispute with a landlord (São Paulo), a misunderstanding
  with a colleague (Luanda), giving and following instructions (João Pessoa), a police report
  (Rio de Janeiro), a tailor’s mistake (Maputo).
- **10 `discussion`** (B1 × 5, B2 × 5): city or countryside (Tiradentes), cooking or eating out
  (Lisbon), children’s screen time (Maputo), car or public transport (Brasília), how to learn a
  language (Praia), tourism (Funchal), a festival that is changing (Campina Grande), a car-free
  avenue (São Paulo), studying abroad (Matola), cash or Pix (Aracaju).
- New tasks by country: Brazil 19, Portugal 7, Mozambique 4, Angola 3, Cape Verde 3.
- **Variations**: 3 or 4 per task. Each has a permanent `id` unique within its task. `tutorFacts`
  in a variation lead the task’s own facts, or are the whole truth where `factsReplace` is set. In every
  discussion task one variation is `switch-sides`. A few variations reverse the roles (the tutor
  character becomes the candidate, the complainant or the person giving instructions); the twist
  says so.
- Of the 40 earlier tasks, 33 have no `kind` (absent means `situation`). The other seven are
  personal or discussion tasks and were tagged in the cross-check: `personal` for
  `meet-traveller-at-hostel`, `meet-host-family`, `chat-with-driver` and
  `talk-about-work-at-meetup`; `discussion` for `office-return-debate`,
  `discuss-film-ainda-estou-aqui` and `housing-debate-lisbon`. In the last two the variation that
  reverses the positions has another id (`you-did-not-like-it`, `he-defends-tourism`), because ids
  are permanent.
- Prices, times, timetables, shop and bank policies and the characters’ biographies are scenario
  values, as before. Places are real. A `cultureNote` was written only where the fact is certain
  (7 of the 36 new tasks); the others have none.

### Grammar points

B1: `story-connectors`, `narrating-ia-and-tinha`, `softening-requests`, `giving-advice`,
`how-long-faz-ha-desde`, `ficar-acabar-gerund`, `tao-tanto-que`, `cada-vez-mais-quanto-mais`,
`preferring`. B2: `e-que-and-clefts`, `degrees-of-certainty`, `subjunctive-in-relative-clauses`,
`describing-change`, `conceding-a-point`.

Not added, because the pack already had them: reported speech, the forms of the pluperfect, *se* +
imperfect subjunctive, regrets (*se eu tivesse…*), the future subjunctive, *embora / mesmo que /
apesar de*, *acabar de* and *costumar*. The new points build on those and name them as
prerequisites.

Drill conventions are unchanged. Where a second form would also be correct, the drill carries a
hint in brackets: the tense (`poder: imperfect`), the pieces to contract (`a + o`), or the two
candidates (`tão / tanto`). Drills that depend on the variety say `(Brazil)` or `Portugal:`.
Forms that Brazilians really use were not listed as errors: *prefiro X do que Y* is described in
its explanation as everyday speech, and the plural *fazem dois anos* was kept out of the error
list (the explanation only says that careful usage keeps *faz* singular).

### Set phrases

Taking and holding the floor (6), buying time (3), checking that you understood or were
understood (4), asking someone to rephrase (4), getting round a missing word (7), giving and
softening opinions (5), agreeing and disagreeing politely (6), reacting (8), telling a story (5),
changing topic (3), ending a conversation (5), repairing a mistake (4). Brazilian forms carry
`variety: "br"` with the European equivalent in the note; *Se calhar* is labelled `pt`.

## Task variations: goal steps and contradictions (2026-12-29)

Until this date most variations had a goal but no steps, and the app cut the steps out of the goal
sentence. They are now written out. As it stands, of 295 variations:

- **295 have their own `successCriteria`**: things the learner does, which an observer could tick from
  the transcript, in the order they would happen.
- **99 set `factsReplace`**: a fact of the base task contradicted the twist, so the variation’s
  `tutorFacts` are the whole truth for that replay. Otherwise they lead the task’s own facts.
- **25 set `tutorRole`**: somebody else takes the character’s place, two people share it, or the
  twist reverses the person’s attitude.
- **22 set `learnerRole`**: the twist makes the task’s own description of the learner untrue.

A variation’s `usefulChunks` replace the task’s, so they have to stand on their own.
