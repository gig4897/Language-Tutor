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

# Conversational-track expansion — cross-check (2026-12-28)

**Reviewer:** second, independent AI reviewer (not the team that wrote the expansion). Not yet
reviewed by a human teacher.
**Scope:** only what the expansion added (`git diff fbb2572 -- content/fr/`): 36 tasks, the 303
variations on all 76 tasks, 20 grammar points, 65 set phrases. Older material was not re-reviewed.
**Result:** `pnpm validate:content fr` reports 0 errors, 0 warnings.

No `id` was changed, nothing was removed or reordered, and `images.json` and every `imageId` are
untouched. On the 40 older tasks the only changes are two `variations` facts and a `kind` on five.

## What was checked

| File | Items read | Items changed |
| --- | --- | --- |
| `grammar.json` | 20 points: every summary and explanation, 117 examples, 83 common errors, 120 drills | 10 points |
| `chunks.json` | 65 phrases with their labels and notes | none |
| `tasks.json` | 36 new tasks (facts, 216 phrases, culture notes, `kind`, `targetGrammar`) and all 303 variations (twist, goal, facts, 264 phrases) | 9 new tasks, 2 variations of older tasks, `kind` added to 5 older tasks |

Method:

- Every French string was read for correctness, naturalness, register and variety. Typography was
  checked by script: the no-break space before `? ! : ;` and inside `« »` is used throughout the new
  material, apostrophes are U+0027, and there is no stray double space.
- Every drill: exactly one gap; the stated answer was tested against synonyms, other tenses and
  moods, spelling variants and other agreements, with its hint and its English meaning in view.
- Every `commonErrors` pair: the wrong form is wrong in standard Metropolitan French, the right form
  is right, and the pair differs in what the note explains.
- The new drills and pairs were also run through the model exam's own scoring code
  (`buildBank`, `scoreCloze`, `scoreFix`): all 120 drills score 1 for the pack's answer, given as the
  whole sentence, as the bare answer, or (for the "full written form" drills) as the half after the
  arrow; after one fix, all 69 pairs that enter the exam score 1 for the pack's own correction.
- Tasks: arithmetic of every price and time in the facts and variations, consistency of each
  variation with its base task, `kind`, `targetGrammar` ids (all exist), 3 or 4 variations per task
  with unique ids, and whether each discussion topic is one a learner could find hostile (none is).
- Checked on the web: the renaming of the boulevard Valéry-Giscard-d'Estaing in Abidjan; the periods
  for returning a rental deposit in France (service-public, justice.fr, ADIL); what Luxembourg banks
  ask a new resident for (justarrived.lu, the ABBL guide to the basic payment account); SNCF's
  conditions when a train is cancelled (sncf-connect.com); the year Dutch lessons start in Brussels
  schools (Eurydice, VRT); the five working days for declaring water damage; the fixed book price and
  its 5 % ceiling (vie-publique.fr); the TER journey time from Dakar to Diamniadio (46 to 48
  minutes); the pharmacy at Casablanca airport; stranded prepositions in spoken and Québec French.

## Changes

### grammar.json

- `gram:fr:allais-venais-de-en-train-de` — **an answer the exam could not accept.** The pair
  *Je suis en train d'habiter à Lyon.* → *J'habite à Lyon.* shares too few words for the exam's
  scorer to recognise the correction as a version of the sentence, so a model that gave exactly the
  pack's answer scored 0. Now *Je suis en train d'habiter à Lyon depuis deux ans.* →
  *J'habite à Lyon depuis deux ans.*, which also makes the "lasting situation" plain. In the same
  point, *J'étais cuisinant …* was corrected only to *J'étais en train de cuisiner …*, although the
  plain imparfait is the more natural fix (the note said so): the right form now gives both. The
  gloss of *J'étais en train de dormir* was "fast asleep"; now "sleeping".
- `gram:fr:faire-causative` — "Nothing comes between faire and the infinitive" was contradicted by the
  point's own example *Fais-moi voir tes photos !* Now: faire and the infinitive stay together,
  pronouns before faire, "only a positive command differs (*Fais-le réparer*)".
- `gram:fr:relative-preposition-lequel` — the summary said the preposition "can never" be left at the
  end, and the note on *la fille que je travaille avec* gave no hint that people say it. The summary
  now speaks of standard French; the note adds that the order is heard in very informal speech,
  especially in Québec, and is not accepted in careful French. It stays a `commonErrors` entry.
- `gram:fr:certainty-and-doubt` — "After je ne suis pas sûr(e) que, use the subjunctive" is now "the
  subjunctive is the usual choice" (the indicative is also found: *Je ne suis pas sûr qu'elle pourra
  venir*). The drill *Je ne suis pas sûr qu'elle ____ venir samedi* accepted only *puisse*, though
  *pourra* is good French: the hint is now `(pouvoir, présent)`. *On ____ qu'il va neiger* (*dirait*)
  also fitted *dit* ("people say"): the hint is now `(dire, conditionnel)`. The pair for *sans doute*
  changed the word order as well as the adverb; the right form is now *Il a sans aucun doute raison.*
- `gram:fr:concession-meme-si-pourtant` — "Bien que means the same as même si" was too strong (même si
  can be hypothetical, bien que cannot). Now: "Bien que ("although") needs the subjunctive."
- `gram:fr:regrets-and-wishes` — "As after any si" repeated the over-generalisation that the first
  cross-check removed from `si-clauses`. Now "As after si meaning "if"".
- `gram:fr:dislocation` — the drill *____, je ne suis pas d'accord (as for me)* also fitted
  *Personnellement*: the hint now says "stressed pronoun".
- Five pairs whose only listed correction was not the smallest natural fix now give both fixes with a
  slash, as the older pack does (*Quoi tu fais ?* → *Qu'est-ce que tu fais ? / Tu fais quoi ?*);
  pairs written this way are left out of the model exam:
  `mise-en-relief` *C'est pourquoi que …* (→ *c'est pour ça que* / *c'est pourquoi*);
  `cause-connectors` *À cause de il pleut …* (→ *Comme il pleut* / *À cause de la pluie*);
  `concession-meme-si-pourtant` *Malgré il pleut …* (→ *Même s'il pleut* / *Malgré la pluie*);
  `devoir-supposition` *Elle était supposée de m'appeler* (→ *devait* / *était censée*);
  `dislocation` *Le problème, il est que …* (→ *Le problème, c'est que* / *Le problème est que*).

### tasks.json — new tasks

- `task:fr:convince-colleague-hobby-abidjan` — **out-of-date place name.** The boulevard
  Valéry-Giscard-d'Estaing was renamed boulevard Félix-Houphouët-Boigny (decided in 2023, new signs
  since spring 2025). The setting now gives the new name, with the old one and "le VGE" in brackets.
- `task:fr:refund-refused-tadoussac`, variation `leaving-tonight` — **the goal could not be reached.**
  The bus left at 17 h, but the goal offered a seat on the 15 h 30 cruise, which lasts three hours.
  The bus now leaves at 19 h.
- `task:fr:open-bank-account-luxembourg` — the missing document was put right with a French
  *attestation d'hébergement*, which could not be confirmed for Luxembourg. It is now a *certificat de
  résidence* from the commune. The Fondation ABBL's guide to the basic payment account asks for "une
  pièce d'identité et un certificat de résidence" and for proof of address "au nom de la personne
  faisant la demande", which is also why the flatmate's bill is refused.
- `task:fr:deposit-inspection-aix` — the landlord's "within a month" is lawful but could be taken for
  the rule. The fact now adds it: one month when nothing is deducted, two months when something is.
- `task:fr:water-leak-neighbour-clermont` — "within five days" is now "five working days".
- `task:fr:discuss-how-to-learn-a-language-brussels` — Bruno grew up in Brussels, where Dutch lessons
  start in the third year of primary school, yet he had "eight years of Dutch" and "started at ten".
  Now ten years, from the age of eight.
- `task:fr:discuss-local-shops-or-online-angers` — "the price is fixed by law" now says how: the
  publisher sets it, and no seller may take off more than 5 %.
- `task:fr:discuss-city-or-countryside-rennes`, variation `with-a-baby` — "In Rennes, the waiting list
  for a nursery place is a year long" was an invented statistic about a real city. Now it is what the
  nursery nearest their flat has told the couple.
- `task:fr:seat-mate-coach-quebec`, variation `homes` — "on the first floor" is ambiguous, and doubly
  so in Québec, where *le premier étage* is the ground floor. Now "on the middle floor of a
  three-storey house, reached by an outside staircase".

### tasks.json — older tasks

- `kind` added, with no other change: `housewarming-bordeaux` and `weekend-chat-liege` → `personal`;
  `debate-remote-work-paris`, `film-discussion-lyon` and `anglicisms-debate-quebec` → `discussion`.
- `task:fr:friterie-brussels`, variation `no-egg` — the contents of a real shop's sauces were stated
  as fact. Now the server says that the four sauces are mayonnaise-based and so contain egg.
- `task:fr:train-cancelled-montparnasse`, variation `cheap-ticket` — confirmed: when a train is
  cancelled, SNCF lifts the fees even on tickets that cannot normally be exchanged or refunded, and a
  ticket bought from another seller is refunded by that seller. "The exchange can be made here" could
  not be confirmed and is now "she says that she can still give the passenger a seat on a later train
  today".

### chunks.json

No change. `genre`, `fait-que`, `c-est-correct` and `c-est-pas-faux` are real, frequent, and labelled
honestly (colloquial or informal, the two Québec ones marked as such and *genre* and *fait que* given
for recognition).

## The first team's "least sure" list

- `spoken-french-reductions` — the forms are what people say, the register claims are honest
  ("informal, not rude; restore the full forms in anything formal"), and all six examples keep the
  label `variety: "Informal spoken French"`. Its six drills restore the full form and are unambiguous.
- `certainty-and-doubt` — the moods are right after each expression; see the changes above.
- `cause-connectors`, *Tu peux m'aider, ____ tu es là ?* — *parce que* and *car* would be French, but
  the hint offers only `(puisque / comme)`, and *comme* cannot follow the main clause. Unchanged.
- `concession-meme-si-pourtant`, the *alors que* drill — the hint `(whereas — a…)` rules out
  *tandis*. Unchanged.
- `advice-and-softening`, *Il vaudrait mieux de réserver* — kept as an error. Reference descriptions
  give *il vaut mieux* + bare infinitive; *de* belongs only before a second infinitive after *que*
  (*Il vaut mieux partir que de rester*), which the pair does not touch.
- `relative-preposition-lequel` — see above.
- `faire-causative` — see above; the rule that *fait* does not agree before an infinitive is right.
- `dislocation` — accurate; the two examples that a model could fairly rewrite keep their label.
- `bad-line-lodge-saloum`, `missed-connection-casablanca`, `hometown-changes-tunis`,
  `organise-farewell-party-abidjan` — the procedures and local details are plausible scenario facts,
  none is a false statement about the place, and what a character believes is worded as his view.
  Checked for arithmetic: the 7 h 40 flight does land in Dakar at about 10 h 05 local time.
- `fondue-gruyeres/no-alcohol` — white wine and kirsch are the usual recipe; the alcohol-free
  version is this restaurant's offer. Unchanged.
- The five multi-word drill answers (*à cause d'*, *grâce à*, *Parce qu'*, *à cause du*,
  *quand même*) read naturally, are unambiguous with their hints, and are accepted by the scorer.

## What remains uncertain

- *Il vaudrait mieux de* + infinitive: no reference page that rules on it could be opened (the OQLF's
  page on *que de* shows only the bare infinitive after *il vaut mieux*). The judgement that it is not
  standard rests on the usual description of the construction and on this reviewer's French.
- *La fille que je travaille avec* in Québec: supported by the linguistic literature on stranded
  prepositions in North American and spoken French (found in bibliographies, not read in full), not
  by a dictionary or OQLF page. The note says "especially in Québec", not "only".
- `chunk:fr:fait-que` and `chunk:fr:c-est-correct`: confirmed from popular glossaries and from this
  reviewer's knowledge; the Usito entries were not opened.
- `open-bank-account-luxembourg`: banks differ. Guides agree on an identity document, proof of
  address and an employment contract; whether a given bank opens the account before the certificate
  arrives is invented.
- `train-cancelled-montparnasse/be-there-by-six`: boarding another train without a seat is what SNCF
  usually allows when a train is cancelled, but it depends on the measures announced for the day. The
  fact is worded as what the agent says.
- `missed-connection-casablanca`: the airport has a pharmacy; "open until midnight" is invented.
- Scenario details that are invented and cannot be checked remain, as the README says: prices, times,
  people, and what a fictional shop, bank or lodge offers.
- Several drills have one answer only among the choices their hint offers; another word would also be
  French: *Ce film est ____ long* `(si / tellement de)` (*tellement* alone), *Il y avait ____ de
  monde* `(tellement / si)` (*tant*), *Tu peux m'aider, ____ tu es là ?* `(puisque / comme)`.
- *Il ____ que le nouveau musée est magnifique* expects *paraît*; the 1990 spelling *parait* is
  accepted by the answer checker as an accent slip, not as fully correct.
- Pairs that stay in the model exam may have a second good correction (*Je préfère celui* →
  *celui-ci*; *Il y avait si de monde* → *tant de monde*; *… si on est restés* → *alors*). The exam
  gives part credit for these.
- *Merci ! J'ai trouvé un appartement à cause de toi* is wrong by meaning, not by grammar, and in
  Québec *à cause de* is used neutrally. The note says "sounds like blame", which is fair for France.

## For the maintainers (outside this directory, not changed here)

- **Three older pairs have the fault fixed above** — the exam scores the pack's own correction 0
  because it shares too few words with the wrong sentence (`versionOf` in
  `src/qualify/sections/correction.ts` needs an overlap above 0.4): `gram:fr:recent-past-venir-de`
  *J'ai juste arrivé.* → *Je viens d'arriver.*; `gram:fr:pronoun-y` *J'ai y habité.* → *J'y ai
  habité.*; `gram:fr:conditional-past` *Je devrais avoir téléphoné.* → *J'aurais dû téléphoner.* They
  are older material and were left alone. Either lengthen the pairs or accept a reply that equals
  `right` before the overlap test; other languages probably have such pairs too.
- A `right` with two fixes joined by " / " never matches in `pointForError`
  (`src/tutor/grammar.ts`), which looks for the whole string in the corrected sentence. Splitting on
  " / " there would let these pairs attach their note. The note is still found from `wrong`.
- `public/packs/fr/authored/` still holds the pack as it was before the expansion (40 tasks, 60
  grammar points): `pnpm packs:authored` has to be run.
- The "Files" table at the top of `README.md` and its sentence "`images.json` is intentionally absent
  and no `imageId` is set" describe the pack before the expansion and before the images were added.
- `kind` is not yet read anywhere in `src/`.

# Task variations, second reading (2026-12-29)

A second AI reader who had not written them read the goal steps, facts, roles, twists and phrases of
all 303 variations. No human teacher has read them yet, and nothing was looked up on the web for this
reading.

## What was checked

- Every new phrase (284 of them): grammar, agreement, subjunctive, tu / vous against the register of the
  task, local usage (Québec, Belgium, Switzerland, West Africa), who is speaking, the English, and by
  script the no-break spaces and typewriter apostrophes.
- Every variation against its own twist, facts and role and, where the task's own facts still apply,
  against those too; prices, dates and times were added up again.
- Every list of steps: spoken by the learner, visible in a transcript, in order, not repeated.

Gendered phrases are in the masculine, as in the rest of `tasks.json`. The phrases of a task have no
`note` field, so the feminine (*désolée*, *arrivée*, *tombée*) is not shown there.

## Changes

| Where | Before | After | Why |
| --- | --- | --- | --- |
| `discuss-pedestrian-street-montreal/his-daughter`, phrase | *Et les anciens clients, tu y as pensé ?* | *Et les clients de longue date, tu as pensé à eux ?* | *Les anciens clients* are former customers, not long-standing ones; and `gram:fr:pronoun-y` teaches that *y* is not used for people. |
| `choose-series-flatmate-brussels/playlist`, phrase | *Après le dîner, …* | *Après le repas, …* | In Belgium *le dîner* is often the midday meal. |
| `deposit-inspection-aix/previous-flatmate`, twist | The damage dates from the first six months | The broken blind dates from the first six months | The facts and the phrases say that the carpet stain was there before the tenants. |
| `directions-brussels/not-from-here`, fact | "Désolé, je ne suis pas d'ici." | "Désolée, …" | The passer-by is a woman in the new role. |
| `order-coffee-paris/in-a-hurry`, step 3 | Pays straight away instead of waiting for the bill | Pays straight away, or asks for the bill at once | The twist tells the learner to ask for the bill, which the step did not count. |
| `weekend-plans-neighbour-namur/invitation`, fact | barbecue in the courtyard from 13 h to 17 h | the same, moving indoors when the rain comes | The task's own facts forecast rain from 15 h. |
| `discuss-how-to-learn-a-language-brussels/twenty-minutes-a-day`, fact | A colleague in Antwerp … at lunch | A future colleague in Antwerp … on the phone at lunchtime | Chloé starts that job only in six months. |
| `bad-line-lodge-saloum/voicemail`, role | a curly apostrophe | a typewriter apostrophe | Pack convention. |

`hotel-complaint-montreux/noise-from-next-door` was read and left alone; no fault was found in it.

## What remains uncertain

- `seasonal-job-chamonix/restaurant-instead` offered 2 000 € gross a month for about forty hours a week.
  That is under the French minimum (about 2 136 € for 39 hours in hotels and restaurants since
  1 December 2026); it is now 2 250 €.
- *J'attends depuis quatre heures* (`emergency-triage-annecy/long-wait`) is correct and usual, but it can
  also mean "since four o'clock".
- *Une place sur la croisière* (`refund-refused-tadoussac/leaving-tonight`) and *deux liqueurs*
  (`poutine-quebec/eat-in-for-two`) should be heard by a Québec speaker.
- *Je ne trouve plus mon téléphone depuis que j'ai pris le tramway* (`stolen-phone-nice/lost-or-stolen`)
  is natural in speech; a teacher might prefer *Je n'ai plus mon téléphone depuis …*

## For the maintainers (outside this directory, not changed here)

- A variation can replace `tutorRole` but not `learnerRole`, and the prompt still gives the task's own.
  It is wrong in a few variations, among them `emergency-triage-annecy/for-a-friend` ("An injured
  cyclist"), `water-leak-neighbour-clermont/you-are-the-victim` ("The tenant of the flat where the leak
  started") and `discuss-train-or-car-dakar/switch-sides` ("A colleague who comes to work by train").
- `public/packs/fr/authored/` has to be rebuilt with `pnpm packs:authored`.
