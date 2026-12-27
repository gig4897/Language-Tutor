# French pack: independent cross-check

**Date:** 2026-12-27
**Reviewer:** second, independent AI reviewer (not the authoring team). Not yet reviewed by a human teacher.
**Result:** `pnpm validate:content fr` reports 0 errors (1 expected warning: `images.json` missing).

No `id` was changed, no `imageId` or `images.json` was touched, and nothing was removed.

## What was checked

| File | Items read | Items changed |
| --- | --- | --- |
| `grammar.json` | 60 points: every summary and explanation, 313 examples, 184 common errors, 322 drills | 11 points |
| `script.json` | 33 units: readings, IPA, examples, notes | 6 units |
| `sounds.json` | 8 contrasts, 64 pairs | 1 tip |
| `chunks.json` | 100 chunks and their notes | 1 note |
| `tasks.json` | 40 tasks: facts, phrases, culture notes | 5 tasks |
| `culture.json` | 50 notes; cited pages opened for 18 of them | 5 notes |
| `slang.json` | 30 entries; 18 re-verified against sources | 4 entries |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences, 9 prompts | 1 pseudoword |

Method:

- Every French string was read for correctness, naturalness and register. Typography was checked by
  script: the no-break space before `? ! : ;` and inside `« »` is consistent everywhere, and all
  apostrophes are U+0027.
- Every drill was checked for exactly one gap and for a single reasonable answer, given its hint and
  its English meaning (the model exam shows both).
- Every pair in `commonErrors` was checked: the wrong form is wrong, the right form is right, and the
  two differ only in what the note explains.
- Prerequisite order and `targetGrammar` references were checked by script.
- Culture pages opened and compared with the note: `can-2025` (both pages), `kaizen-inoxtag` (both
  pages), `cannes`, `francophonie`, `wolof-et-francais`, `bd-belge`, `aya-nakamura`, `stromae`,
  `tour-de-france`, `romandie`, `conges-payes`, `langues-du-maroc`, `yamoussoukro`,
  `fete-de-la-musique`, `lutte-senegalaise`, `celine-dion`, `goree`, `nouchi`.
- Slang re-verified against two independent sources: the four flagged entries (`ambianceur`, `go`,
  `goumin`, `aura`) and `wesh`, `cheh`, `avoir-le-seum`, `c-est-carre`, `charo`, `dinguerie`,
  `prompter`, `crush`, `un-vocal`, `tarpin`, `chum`, `niaiser`, `pantoute`, `brol`, `s-enjailler`, `taf`.
- All 60 pseudowords were looked up through the French and English Wiktionary APIs: none has an entry.
- Task details verified on the web: Musée d'Orsay hours, Lausanne to Genève-Aéroport journey time,
  *huitante* in Vaud, woro-woro shared taxis, Maison Antoine and the cafés of place Jourdan.

## Changes

### grammar.json

- `gram:fr:gender-of-nouns` — *le musée* was given as an exception to hints that did not include
  *-ée*, and *le problème* broke no listed hint. Now *-ée* is listed as usually feminine
  (*la journée*), the exceptions are *le musée, le lycée*, and *le problème* is given as proof that
  a final -e alone decides nothing.
- `gram:fr:plural-of-nouns` — the *-al → -aux* and *-eu → -x* rules were stated without exceptions.
  Now: "usually", with *des festivals, des carnavals* and *des pneus*; the error note says "Most nouns".
- `gram:fr:aller-present` — the wrong form *Je vais à le médecin* differed from the right one in two
  ways. Now the wrong form is *Je vais au médecin* (the real learner error), against *chez le médecin*.
- `gram:fr:imperative` — "-er verbs drop the -s" had no exception. Now adds that the -s comes back
  before y and en (*Vas-y ! Parles-en.*).
- `gram:fr:passe-compose-etre` — did not say that *sortir, monter, descendre, rentrer* take avoir
  with a direct object, so the tutor could have marked *J'ai sorti le chien* wrong. Now it says so.
- `gram:fr:comparatives` — *mauvais → pire* was given as the only form. Now notes that
  *plus mauvais* is also correct.
- `gram:fr:imparfait-vs-passe-compose` — *hier* was listed as a passé composé signal (it is not:
  *Hier, il faisait beau*). Removed, and the signals are now called tendencies. The drill
  *Hier soir, nous ____ au restaurant* accepted only *sommes allés*, though *sommes allées* is
  equally correct; the subject is now *Marc et moi*, which forces the masculine plural.
- `gram:fr:si-clauses` — "never the future or conditional after si" was over-general. Now limited
  to si meaning "if", with *Je ne sais pas s'il viendra* as the "whether" case.
- `gram:fr:relative-qui-que` — the error note "Directly before a verb, use qui" was a false rule
  (*l'homme qui me parle*, *le livre que lit Paul*). Now explains that qui is the subject of the verb.
- `gram:fr:reported-speech` — the "wrong" example *Il a dit qu'il viendra* is acceptable French when
  the event is still to come. Replaced by *Il avait dit qu'il viendra, mais il n'est pas venu* /
  *… viendrait …*, which is unambiguously wrong / right; the note mentions the spoken exception.
- `gram:fr:past-participle-agreement` — the summary listed only *le, la, les* as preceding
  direct-object pronouns. Now includes *me, te, nous, vous*. Rules, examples and drills were checked
  and are correct.

### script.json

- `script:fr:au-eau` — the note said French *au* is never "ow" as in English "Paul" (which has no
  such sound). Rewritten: one steady "o", no glide towards "oo" as in English "go" or "beau".
- `script:fr:eu-oeu` — closed/open rule now marked as a tendency, with *-euse* as the exception.
- `script:fr:oi` — "always wa" now adds that *oin* is nasal (*loin, point*).
- `script:fr:ill` — respelling "tra-vay" suggested the vowel of English "day". Now "tra-vahy",
  rhyming with "eye".
- `script:fr:elision` — the list of words that elide left out *ce* (*c'est*). Added.
- `script:fr:accents-on-a-o-u-i` — `rom` said the accented vowels sound the same as the plain ones,
  which is untrue of *ô* (*côte* / *cote*). Now "mostly the same", and the note explains ô.

### sounds.json

- `sound:fr:e-aigu-vs-e-grave` — the tip glossed *parlait* as "I was speaking". Now "spoken"
  (*parlé*) against "was speaking" (*parlait, parlais*). All eight pairs are real words with the
  stated contrast in the reference pronunciation; the caveat about speakers who merge them stays.

### chunks.json

- `chunk:fr:bonne-arrivee` — "the standard welcome in Côte d'Ivoire, Burkina Faso, Togo, Benin" was
  stronger than the sources. Now "a very common welcome across French-speaking West Africa", and adds
  its use for someone coming back from a trip.
- `chunk:fr:on-dit-quoi` — verified (Jeune Afrique, Ivorian lexicons), including the reply
  *On est là*. Unchanged.

### tasks.json

- `task:fr:meet-host-family-tours` — "first floor" is ambiguous for American learners. The fact now
  says *au premier étage*, one floor up, and names *le rez-de-chaussée*.
- `task:fr:parcel-strasbourg` — "you usually take a numbered ticket" is true only of larger post
  offices. Reworded.
- `task:fr:shared-taxi-abidjan` — metered taxis are orange-red and are called *taxis-compteurs*. Added.
- `task:fr:friterie-brussels` — participating cafés are marked by a "frites acceptées" sign or a
  fries-cone sticker. Added the sticker.
- `task:fr:return-headphones-brussels` — the note implied that *ticket de caisse* is a Belgian term.
  It is the French term too; reworded.

### culture.json

- `cult:fr:kaizen-inoxtag` — **factual error**: "17 million views within 24 hours". Both cited pages
  give more than 11 million. Corrected.
- `cult:fr:bd-belge` — "Spirou … from Belgian authors": Spirou was created by the French artist
  Rob-Vel for a Belgian publisher. Now "all first appeared in Belgian publications".
- `cult:fr:can-2025` — verified against both cited pages: Senegal 1–0 Morocco after extra time
  (18 January 2026); CAF Appeal Board awarded Morocco a 3–0 forfeit win on 17 March 2026; the Court of
  Arbitration for Sport reinstated Senegal on 24 November 2026. The note now states the March ruling
  explicitly, and the walk-off is "about a quarter of an hour" (14 to 17 minutes), not "several minutes".
- `cult:fr:fete-de-la-musique` — "more than 120 countries"; the source says 120. Now "about 120".
- `cult:fr:goree` — "a major centre of the Atlantic slave trade" as plain fact; the cited Wikipedia
  page records a scholarly dispute about the numbers. Now attributes the claim to UNESCO and mentions
  the debate.
- Verified and unchanged: `cult:fr:cannes` (Palme d'Or 2026: *Fjord*, Cristian Mungiu, 23 May 2026),
  `cult:fr:francophonie` (396 million speakers, fourth, 65% in Africa, 90 states and governments).

### slang.json

- `slang:fr:go` — origin stated as fact ("From Bambara"); sources call it uncertain. Now hedged,
  with its route through Nouchi and its entry into the Petit Robert 2023. Region `CM` added
  (Wiktionary labels Côte d'Ivoire, Cameroon, France). A third source was added.
- `slang:fr:goumin` — region `FR` added: the ZHAW page says the word spread through West African
  communities in France. Meaning, origin and the 2026 Swiss youth-word award are confirmed.
- `slang:fr:ambianceur` — regions were `CI, CD, CG, CM`. `CM` had no source and was removed; `CD` and
  `CI` are confirmed by the Office québécois de la langue française (now cited). Origin made precise:
  from *ambiance* meaning "party" in the French of Zaire. First attestation 1989 confirmed.
- `slang:fr:aura` — confirmed by both press sources and the ZHAW page. "School protests" made precise:
  "high-school student protests" (*manifestations lycéennes*). The example sentence is natural.

### checkpoint.json

- Pseudoword `chistre` replaced by `plistre`: *chistr(e)* is the Breton word for cider and appears on
  cider labels in France. `plistre` has no entry in either Wiktionary.

## What remains uncertain

- **Le Robert pages could not be opened** (the site refuses automated requests), so no Robert URL in
  `slang.json` was read directly. Each entry checked was confirmed from Wiktionary plus press
  coverage, Usito or the OQLF instead. `https://dictionnaire.lerobert.com/definition/go` in
  particular should be opened by a human: the word is in the Petit Robert since 2023, but the URL may
  show another sense. The 12 slang entries not listed above rest on the first team's checks and on
  this reviewer's own knowledge of French.
- `slang:fr:ambianceur` — region `CG` rests on the name of the Congolese *Société des ambianceurs et
  des personnes élégantes* (la Sape), not on a dictionary label.
- `slang:fr:mdr` — `firstSeen: "1990s"` was not verified.
- `chunk:fr:bonne-arrivee` — sourced for Benin and Côte d'Ivoire; Burkina Faso and Togo are named
  from general knowledge.
- `task:fr:museum-tickets-orsay` — hours and closing day are confirmed, the 16 € price is not. The
  museum's entrance is being rebuilt from March 2026 to 2028, so the way visitors buy tickets on site
  may differ from the scene.
- Task prices are invented, as the README says. The 300-franc woro-woro fare matches press reports
  (200 to 700 francs); the Swiss fare and the parcel prices were not confirmed.
- **Drills with more than one word in the gap** (19, for example *à la*, *de l'*, *il y a*,
  *ce que*, *sommes allés*, *grande maison*). They are correct, but the model exam in
  `src/qualify/sections/grammar.ts` tells the model that the gap is "ONE missing word or word
  ending". That prompt should say "one or more words", or a correct model may be marked down.
- A few drills have one answer only because of the English meaning shown with them:
  *Elle rentre ____ bureau* (*du*; *au* is also French), *Il ____ froid ce matin* (*faisait*;
  *a fait* is also French). They are fine as long as the meaning stays visible.
- Standard teaching simplifications were left in place: "aller is the only irregular -er verb"
  (*envoyer* has an irregular future), liaison "always" after *très*, and Gorée's role (see above).
- The é / è contrast at the end of a word is not made by many speakers, including some in Paris.
  The tip says so; the drill should not be scored harshly.
