# French content pack (`content/fr`)

Authored content for the French course. Everything here is AI-drafted and AI-cross-checked,
not yet reviewed by a human teacher; corrections by pull request are welcome.
A second, independent cross-check was done on 2026-12-27: what was checked, what was changed
and what remains uncertain is recorded in [`REVIEW.md`](REVIEW.md).

## Variety

- **Taught variety:** Metropolitan (France) French, in a neutral everyday register.
- **Other varieties** appear in culture notes, tasks and slang, always labelled:
  - `variety` field on chunks and tasks: `Québec French`, `West African French`, `Ivorian French`.
  - `regions` on slang entries: ISO country codes (`FR`, `BE`, `CH`, `CA`, `CI`, `CD`, `CG`, `CM`) or `online`.
  - Québec, Belgian and Swiss usages that a learner will meet (septante / nonante, "Bienvenue" for
    "you're welcome", la fin de semaine, la facture…) are mentioned in `note` / `cultureNote` fields.
- **Spoken vs written French** is flagged where they differ (dropping of *ne*, *on* for *nous*,
  question by intonation, fillers such as *du coup* and *quoi*).

## Conventions

- **No romanisation.** `rom` is omitted everywhere except `script.json`, where the schema requires it
  and it holds a short English-friendly respelling ("oo", "zh", "ahn (through the nose, no n)").
  IPA is given in `ipa` (broad transcription, standard Parisian reference pronunciation).
- **Apostrophes** are the typewriter apostrophe `'` (U+0027), which is what learners type.
- **French punctuation spacing:** a no-break space (U+00A0) precedes `? ! : ;` and `»` and follows `«`
  in French strings, as French typography requires. Normalise whitespace before comparing answers.
- **Gender-marked forms:** phrases are given in the masculine as the citation form
  (*Je suis désolé*, *Enchanté*); the feminine spelling is given in the `note` when it differs.
- **Grammar drills:** exactly one `____` gap. A hint in brackets after the sentence gives the
  infinitive, the choice of forms, or an English cue. When the answer is an elided form
  (`l'`, `d'`, `qu'`, `n'`…), the gap is attached to the following word (`____amie` → `l'amie`).
  Answers are capitalised when the gap starts the sentence.
- **Prices and times in tasks** (`tutorFacts`) use French formats (`2,50 €`, `14 h 21`, `2 000 francs`).
  They are plausible scenario values that create an information gap, not official tariffs.
- **Ids** are permanent, lowercase ASCII slugs, in English or unaccented French.

## Files

| File | Items | Notes |
| --- | --- | --- |
| `grammar.json` | 60 points | A1 ×22, A2 ×19, B1 ×14, B2 ×5, ordered so that prerequisites always come first |
| `script.json` | 33 units | Sound–spelling units: vowels, nasal vowels, consonants, silent letters, linking (élision, liaison, enchaînement), accents and rhythm |
| `sounds.json` | 8 contrasts × 8 pairs | Real-word minimal pairs (three contrasts include short phrase pairs such as *ils ont / ils sont*) |
| `chunks.json` | 100 | Greetings, politeness, conversation management, fillers, reactions, transactions |
| `tasks.json` | 40 | A1 ×12, A2 ×12, B1 ×10, B2 ×6; set in FR, CA, BE, CH, SN, CI, MA |
| `culture.json` | 50 | FR, CA, BE, CH, SN, CI, MA, CD, HT; every factual claim was checked against the cited page |
| `slang.json` | 30 | Each with two or more independent sources that attest the term and its meaning |
| `checkpoint.json` | 60 / 30 / 9 | Pseudowords (none has an entry in the French or English Wiktionary), imitation sentences (about 4 to 18 syllables), prompts |

`images.json` is intentionally absent and no `imageId` is set: images are curated separately.

## Sources consulted

- Slang and new words: Le Robert, *Dico en ligne* (<https://dictionnaire.lerobert.com>); French Wiktionary
  (<https://fr.wiktionary.org>); Usito for Québec French (<https://usito.usherbrooke.ca>); press coverage
  of the Petit Larousse 2027 and Petit Robert 2027 word lists (May 2026); Le Robert's "mots de l'année"
  for 2025 and 2026; the ZHAW "mot jeune de l'année" 2026 for French-speaking Switzerland.
  Every URL is in `slang.json`.
- Culture: Wikipedia (English and French), UNESCO intangible-heritage and world-heritage pages, and the
  French foreign ministry's page on the 2026 OIF report. Every URL is in `culture.json`.
- Pseudowords: checked for absence from the French and English Wiktionary.

Grammar, script, sound, chunk and task content was drafted from the standard description of French
(the level assignments follow the usual CEFR progression of French courses) and was **not** checked
line by line against a printed grammar. Reviewers may want to compare it with *Le Bon Usage*
(Grevisse & Goosse) and the Banque de dépannage linguistique of the Office québécois de la langue française.

## Review dates

Slang carries `asOf: 2026-12-27`. Fast-moving youth and internet terms are due for review on
2027-06-27, stable colloquialisms on 2027-12-27.

## Conversational-track expansion (2026-12-28)

Added to give the B1–B2 range enough material for several hundred conversations. Nothing that
existed was changed, reordered or removed: new entries are appended at the end of each file, and
the 40 earlier tasks gained only a `variations` field (and five of them a `kind`, see below).
`images.json` and `imageId` were not touched,
and the new tasks carry no `imageId`. AI-drafted and self-checked, then cross-checked by a second,
independent AI reviewer on 2026-12-28: what was checked, what was changed and what remains
uncertain is in the last section of [`REVIEW.md`](REVIEW.md). Not yet reviewed by a human teacher.

| File | Added | New total |
| --- | --- | --- |
| `tasks.json` | 36 tasks; 303 variations (159 on the 40 earlier tasks, 144 on the new ones) | 76 tasks: A1 ×12, A2 ×16, B1 ×28, B2 ×20 |
| `grammar.json` | 20 points (B1 ×14, B2 ×6), 120 drills | 80 points: A1 ×22, A2 ×19, B1 ×28, B2 ×11 |
| `chunks.json` | 65 set phrases (B1 ×48, B2 ×17) | 165: A1 ×59, A2 ×30, B1 ×59, B2 ×17 |

### Tasks

- **12 `kind: "personal"`** (A2 ×4, B1 ×5, B2 ×3): daily routine, family, weekend plans, a dish from
  home, your job, a trip, a problem and how it was solved, a childhood memory, films and series,
  plans for the future, your home town, a hobby.
- **14 `kind: "situation"`** (B1 ×8, B2 ×6), all about something going wrong or having to be
  negotiated: a double booking, a wrong delivery, a noisy neighbour, a missed connection, a refund
  refused, the deposit on moving out, opening a bank account, a flat-share interview, a
  misunderstanding with a colleague, the emergency department, organising a leaving party, following
  instructions by phone, a bad phone line, a water leak.
- **10 `kind: "discussion"`** (B1 ×5, B2 ×5): city or countryside, cooking or eating out, car or
  train, how to learn a language, screen time for children, tourism, traditions worth keeping, a
  pedestrian street, local shops or online, translation apps and language learning.
- New settings: FR (Lille, La Rochelle, Saint-Malo, Bordeaux, Aix-en-Provence, Nantes, Annecy,
  Clermont-Ferrand, Rennes, Toulouse, Angers, Nancy, the A75), CA (Montréal, Tadoussac, the
  Montréal–Québec coach), BE (Namur, Liège, Brussels), CH (Geneva, Lausanne, Grimentz), SN (Dakar, the
  Saloum delta), CI (Abidjan), MA (Casablanca, Essaouira), LU (Luxembourg City), TN (Sidi Bou Saïd).
- **Variations** (3–4 per task, on every task): each has a permanent `id`, a `twist`, and — where the
  twist changes them — its own `tutorFacts`, `goal` and `usefulChunks`. The usual moves are a missing
  item, a budget, a hurry, a misunderstanding, an order to change, a different angle on a personal
  topic, and `switch-sides` on the discussions. Prices in variations are consistent with the base
  task's `tutorFacts`.
- Of the 40 earlier tasks, five are really personal or discussion tasks and were given a `kind` at
  the cross-check: `housewarming-bordeaux` and `weekend-chat-liege` (`personal`);
  `debate-remote-work-paris`, `film-discussion-lyon` and `anglicisms-debate-quebec` (`discussion`).
  The other 35 have no `kind`, which the schema reads as `situation`. Pack totals: 14 personal,
  13 discussion, 49 situation.

### Grammar

B1: `verbs-a-de-infinitive`, `celui-celle-ceux`, `mise-en-relief`, `cause-connectors`,
`consequence-connectors`, `concession-meme-si-pourtant`, `advice-and-softening`,
`certainty-and-doubt`, `allais-venais-de-en-train-de`, `past-infinitive`, `ca-fait-que`,
`de-plus-en-plus`, `preferring-plutot-que`, `spoken-french-reductions`.
B2: `regrets-and-wishes`, `devoir-supposition`, `dislocation`, `faire-causative`,
`relative-preposition-lequel`, `subjunctive-past`.

Reported speech, the plus-que-parfait, si clauses, the past conditional, the gérondif, pronoun
order and the subjunctive after conjunctions were already in the pack and were not repeated.

- Drill hints give the choice of forms or the tense wherever a second answer would otherwise fit
  (`(à cause de / grâce à)`, `(valoir, conditionnel)`, `(avoir, présent)`).
- A few `commonErrors` are wrong only in the stated sense or setting; they carry a note in brackets,
  as elsewhere in the pack: `(= I'm certain he's right)`, `(in a formal email)`.
- Forms that many native speakers say but that the norm rejects were kept out of `commonErrors`
  (*c'est moi qui a*, *elle s'est faite couper les cheveux*, *je préfère le thé que le café*,
  *peut-être il viendra*, *après manger*).
- **New label:** the examples of `spoken-french-reductions`, and two of `dislocation`, carry
  `variety: "Informal spoken French"`. They are correct but informal (*Je sais pas. T'as fini ?*), and
  the label keeps them out of the model exam's "leave a correct sentence alone" pool, where a model
  could fairly restore the full form.

### Set phrases

Taking and holding the floor, buying time, checking and rephrasing, getting round a missing word
(*C'est un truc pour …, Ça sert à …, C'est le contraire de …, Ça se dit, … ?*), giving and softening
opinions, agreeing and disagreeing, reacting, telling a story, changing topic, ending a
conversation, repairing a mistake, and two phone phrases. Two are labelled `Québec French`
(*C'est correct. Fait que …*). *Genre* and *Fait que* are `colloquial` and meant for recognition.

### Checked on the web on 2026-12-28

The Wazemmes market days in Lille; the Namur–Dinant train time; the playground of the parc des
Bastions; pirogues to Mar Lodj leaving from Ndangane; the TER journey time between Dakar and
Diamniadio; the summer closure of avenue du Mont-Royal to cars (2026 edition confirmed); the five
working days for declaring water damage to an insurer in France; *essencerie* as a Senegalese word
for a petrol station; *c'est plate* in Québec. Other place names are well-known ones given from
general knowledge; prices, times and people are invented, as in the rest of the pack. The
cross-check verified further points (the renamed boulevard in Abidjan, the deposit-return periods,
what Luxembourg banks ask for, Dutch in Brussels schools, the fixed book price): see `REVIEW.md`.

## Task variations: goal steps and contradictions (2026-12-29)

Until this date most variations had a goal but no steps, and the app cut the steps out of the goal
sentence. They are now written out. As it stands, of 303 variations:

- **303 have their own `successCriteria`**: things the learner does, which an observer could tick from
  the transcript, in the order they would happen.
- **102 set `factsReplace`**: a fact of the base task contradicted the twist, so the variation’s
  `tutorFacts` are the whole truth for that replay. Otherwise they lead the task’s own facts.
- **24 set `tutorRole`**: somebody else takes the character’s place, two people share it, or the
  twist reverses the person’s attitude.
- **14 set `learnerRole`**: the twist makes the task’s own description of the learner untrue.

A variation’s `usefulChunks` replace the task’s, so they have to stand on their own.
