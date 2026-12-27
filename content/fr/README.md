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
