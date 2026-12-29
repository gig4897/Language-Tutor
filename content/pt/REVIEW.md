# Portuguese content pack: independent cross-check

Date: 2026-12-27. Second, independent review of `content/pt/` (the first team's conventions are in
`README.md`). Taught variety: Brazilian Portuguese; `pt` marks the European norm.
`pnpm validate:content pt` ends with 0 errors (one expected warning: `images.json` is not there yet).
No `id` was changed, and no `imageId` or `images.json` was touched.

## What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | all 61 points: 343 examples, 339 drills, 166 common errors, every summary and explanation | 16 edits in 12 points |
| `script.json` | all 31 units (readings, respellings, IPA, notes, examples) | 4 notes |
| `sounds.json` | all 8 contrasts, 58 pairs (both words real, stated contrast present in Brazilian pronunciation) | 1 pair replaced |
| `chunks.json` | all 100 chunks and notes | 1 note |
| `tasks.json` | all 40 tasks: 207 useful phrases, goals, information gaps, culture notes, local facts | 8 edits in 8 tasks |
| `culture.json` | all 50 notes read; cited sources opened for 20 notes, including the five flagged ones | 4 notes |
| `slang.json` | all 30 entries read; the 7 flagged entries and 11 others confirmed against two opened sources each | 5 entries |
| `checkpoint.json` | 60 pseudowords, 30 imitation sentences, 9 prompts | none |

How things were verified:

- Target-language strings were read one by one for correctness, naturalness, register and variety.
- Every drill was checked for exactly one gap, a correct answer, and whether a second answer fits.
- Slang: Priberam, Dicio, English and Portuguese Wiktionary, and the cited 2026 press articles
  (TNH1/Folhapress, Correio, Correio Braziliense, Itatiaia, RFM, Forbes Portugal, HR Portugal,
  Estado de Minas) were opened.
- Culture: the cited Wikipedia, UNESCO and press pages were opened and each claim compared with the
  page. Notes checked this way: feijoada, acaraje, rio-carnival, festa-junina, sertanejo,
  funk-carioca, pix, o-agente-secreto, big-brother-brasil, chimarrao, forms-of-address,
  brazil-word-of-the-year, bacalhau, palavra-do-ano, kizomba, luanda, kimbundu-words, capulana,
  languages-of-mozambique, sao-tome-cocoa-islands.
- Pseudowords: all 60 were looked up in Dicio and Priberam (none found). The four flagged ones
  (`mesquilha`, `duralha`, `cordalho`, `marquento`) and 12 others that resemble real words were also
  looked up in English and Portuguese Wiktionary (none found).

## Substantive changes

### grammar.json

- `gram:pt:negation-and-yes-no-answers`, drill 5: *Ele ____ chega atrasado* accepted both *não* and
  *nunca*. Now *Ele não chega atrasado ____.* (only *nunca* fits).
- `gram:pt:negation-and-yes-no-answers`, common error 2: a bare *Sim.* was presented as an error. It
  is not one. The pair stays as a naturalness tip and the note now says so.
- `gram:pt:contractions-em-de-a`, drill 6: *Vamos ____ mercado?* accepts *no* as readily as *ao* in
  Brazilian speech (the pack itself teaches *ir em*). Now *Bem-vindo ____ Brasil!* → *ao*.
- `gram:pt:ir-and-future-with-ir`, common error 2: the note said *vou ir* is "avoided". It is normal
  casual speech; the note now says so and still recommends *vou*.
- `gram:pt:gostar-de`, drill 5: *Você gosta ____ sua cidade?* also accepts *de*, because the article
  before a possessive is optional in Brazil. Now *Você gosta ____ cidade onde mora?* → *da*.
- `gram:pt:estar-gerund`, explanation and common error 2: said the progressive is "not" used for
  future plans. That is too absolute for Brazilian speech (*Tô indo amanhã* is heard). Now "not the
  normal way to talk about future plans"; the recommended forms are unchanged.
- `gram:pt:tudo-vs-todo`, drill 6: *Passei a noite ____ acordado* also accepts *inteira*. A
  `(todo)` hint was added, so the answer *toda* is unique and tests agreement.
- `gram:pt:colloquial-imperative`, explanation: added that in parts of the North-East the *Fale!*
  type is common among friends too (the *Fala!* type is a regional pattern, not nationwide).
- `gram:pt:prepositions-time-place-transport`, common error 3: *Ele chega em duas horas* was marked
  wrong. It is ordinary Brazilian usage. Replaced by a real error: *no maio* → *em maio*.
- `gram:pt:prepositions-time-place-transport`, common error 4: the note listed *à uma* and
  *ao meio-dia* as the only exceptions; *à meia-noite* was added.
- `gram:pt:future-subjunctive`, common error 2: *Se você quer, eu te ajudo amanhã* is acceptable
  Portuguese (a present condition). Replaced by *Se chove amanhã…* → *Se chover amanhã…*.
- `gram:pt:infinitive-after-prepositions`, drill 6: *____ chegar ao hotel* also accepts *Quando*.
  An `(a + o)` hint was added.
- `gram:pt:verbal-periphrases`, common error 2: *Eu usualmente acordo cedo* is grammatical. Replaced
  by a real error: *Eu costumo de acordar cedo* → *Eu costumo acordar cedo*.
- `gram:pt:verbal-periphrases`, drill 1: *____ de almoçar* accepts *Acabo* as well as *Acabei*. The
  hint now reads `(acabar: eu, simple past)`.
- `gram:pt:ter-vs-haver`, drill 1: *Cheguei ao Brasil ____ três semanas* also accepts *faz*. An
  `(a / há)` hint was added.

### script.json

- `script:pt:acute-accent`: "the acute means an open vowel" has an exception that learners meet
  early. Added: in final *-ém / -éns* (*também, parabéns*) the *é* is nasal, not open.
- `script:pt:r-between-vowels`: said r is a tap "after a consonant", which is false after n, l, s
  (*honra, Israel*). Now "in clusters such as br, pr and tr", with the exception stated.
- `script:pt:final-r`: checked against Wikipedia's *Portuguese phonology*. The fricative is also the
  norm in Belo Horizonte and the North, and the tap in the South; both were added. The rest stands.
- `script:pt:ei-and-ou`: the respelling *pree-MEH-roo* used the pack's own symbol for open *é*, but
  *primeiro* has closed *ê*. Reworded to "a plain closed ê with no glide (primeiro, beijo, peixe)".

### sounds.json

- `sound:pt:l-vs-lh`: *óleo / olho* does not contrast l with lh. It contrasts *li* + vowel with
  *lh*, which many Brazilians merge, and the stressed vowels differ too. Replaced by the true
  minimal pair *mola / molha* (spring / wets).

### chunks.json

- `chunk:pt:so-estou-olhando`: the note now says a woman says *obrigada* (README convention).

### tasks.json

- `task:pt:buy-metro-ticket-sao-paulo`: São Paulo's magnetic single tickets were withdrawn on
  31 October 2026. The tutor fact now says the *bilhete unitário* is printed with a QR code. Ticket
  offices still sell it, and the R$ 5,40 fare is the real 2026 fare (Diário do Transporte).
- `task:pt:order-at-padaria`: the *pingado* was "in a glass" but the goal is a take-away order. The
  fact now says it comes in a paper cup to take away.
- `task:pt:cachupa-breakfast-mindelo`: "understood everywhere" softened to "almost everywhere".
- Gendered phrases given in both forms: `task:pt:enrol-in-course-coimbra` (*sozinho / sozinha*),
  `task:pt:churrasco-invitation` (*Obrigado / Obrigada*), `task:pt:delayed-luggage-sal`
  (*hospedado / hospedada*), `task:pt:housing-debate-lisbon` (*obrigado / obrigada*),
  `task:pt:job-interview-maputo` (*Muito obrigado / Muito obrigada*).

### culture.json

- `cult:pt:forms-of-address`: the note is tagged Brazil but described the European system (*tu*
  familiar, *você* distant), contradicting the grammar pack. Rewritten from the same source: in much
  of Brazil *você* is the everyday "you", *tu* remains regional; the Portugal contrast is kept.
- `cult:pt:languages-of-mozambique`: said Emakhuwa is "followed by other Bantu languages". The cited
  page puts Portuguese second among first languages. Corrected. "For most people it is a second
  language" was also wrong (about half do not speak it at all); now "most of the people who speak
  it learned it as a second language".
- `cult:pt:chimarrao`: the etiquette came from a general mate article whose etiquette section rests
  on an Argentine source. Added a Brazilian source (TVT News, 2025) and limited the wording to what
  the two pages support. "Drunk mainly in the south" was not on the cited page; it now reads "a
  symbol of Rio Grande do Sul and of the whole south of Brazil".
- `cult:pt:festa-junina`: "a record for the festival" now says which record (Guinness, largest
  celebration of the festival).

### slang.json

- `slang:pt:cota`: Priberam labels it Portugal only; English Wiktionary gives separate Angolan
  senses (an older person, a respected elder) and Portuguese senses (old person, parent). The entry
  now separates the two usages, cites Wiktionary, and drops the unsupported "also written kota".
- `slang:pt:bue`: origin stated as fact; Priberam says "perhaps from Kimbundu". Now "Probably…".
- `slang:pt:uai`: neither dictionary cited ties it to Minas Gerais. Added an Estado de Minas
  article (2025) that does.
- `slang:pt:role`: the Dicio page cited is the entry *rolé*. Added the Wiktionary entry *rolê*.
- `slang:pt:gambiarra`: example *…para funcionar* lacked a subject; now *…para ele funcionar*.

## Flagged items: result

- Slang `gag`, `farmar-aura`, `delulu`, `tankar`: each confirmed in two of the cited 2026 articles;
  meanings, examples and origins match. *Farmar* was a 2026 Palavra do Ano finalist in Portugal
  (third, 9.5%). Left unchanged.
- `maningue`: Priberam and Wiktionary both label it Mozambique. Unchanged. `cota`, `uai`: see above.
- `big-brother-brasil`: the 2026 winner (Ana Paula Renault, final on 21 April 2026) is confirmed by
  Wikipedia and several news sites. `o-agente-secreto`: Cannes prizes, two Golden Globes and four
  Oscar nominations confirmed; it won none of the four, which the note does not claim.
  `brazil-word-of-the-year`: confirmed in the cited articles.
- Tasks: invented prices and times are plausible. Checked online and correct: the São Paulo metro
  fare and ticketing, FEIMA in the Parque dos Continuadores, the buy-then-cook system at Maputo's
  Mercado do Peixe. Consistent with the reviewer's own knowledge, but not re-opened: the São Paulo
  route (Sé, Paraíso, Trianon-Masp), the two Lisbon–Porto services and the Campanhã–São Bento rule,
  the walking route in Porto, the Benfica craft market and the Pensador figure.
- `tu-forms`: the regional claims match Wikipedia's *Portuguese personal pronouns and possessives*.
  `colloquial-imperative` and `script:pt:final-r`: adjusted as listed above.
- Pseudowords `mesquilha`, `duralha`, `cordalho`, `marquento`: absent from Dicio, Priberam and both
  Wiktionaries.

## What remains uncertain

- **dicionarioinformal.com.br could not be opened** (HTTP 403 to automated requests). It is the
  second source for `cara`, `mano`, `valeu`, `treta`, `gambiarra`, `biscoiteiro`, `tmj`, `kkk`,
  `legal`, `perrengue` and `tankar`. The meanings agree with the other dictionary cited in each
  entry, but the `firstSeen` years marked "or earlier" (`tankar`, `flopar`, `biscoiteiro`, `tmj`,
  `sextou`) appear to come from that site and were not re-verified. `kkk` (2002) is confirmed by a
  dated Wiktionary quotation.
- `slang:pt:perrengue`: Dicio gives only the older adjective sense; the "tough spot" sense rests on
  Wiktionary (and on the unopened Dicionário inFormal page). The sense is current and correct.
- `slang:pt:cota`, `bue`, `bazar` in Angola: supported by Wiktionary only; Priberam labels all three
  Portugal.
- `slang:pt:mano` ("women use *mana*") and `slang:pt:kkk` ("in Portugal people write *ahah* or
  *lol*") are plausible but not confirmed by an opened source.
- `gag`, `farmar-aura`, `delulu`, `tankar` rest on 2026 press coverage only; keep their short
  `reviewBy`.
- `cult:pt:chimarrao`: that *obrigado* means "no more" is on the Wikipedia page (in a section tagged
  as resting on one source) and is a well-known gaúcho custom, but the Brazilian page added here
  does not mention it.
- Task prices, fares and timetables are scenario values (see README), not verified, apart from the
  São Paulo metro fare. MASP prices and hours match the values the reviewer knows from 2025 and were
  not re-checked for late 2026.
- Sound pairs that are near-minimal rather than minimal, left in place because they do contrast the
  stated sounds: *ela / ele*, *essa / esse*, *nova / novo*, *bola / bolo* (the final vowel differs
  as well), and *moro / morro*, *tela / telha* (the stressed vowel differs as well).
- Many drills are unambiguous only together with their English line (for example *mais / menos
  barato*, *Ela ____ convidou*). That is the README convention; they were left as they are.
- `gram:pt:estar-gerund`: how far Brazilians use the progressive for future plans was softened on
  the reviewer's judgement; teaching sources still advise against it.
- Grammar reference works named in the README were not re-opened by either team.

## Conversational-track expansion — cross-check (2026-12-28)

Second, independent review of what the expansion added (`git diff fbb2572 -- content/pt/`): the 36
new tasks, the 295 variations on all 76 tasks, the 14 new grammar points and the 60 new phrases.
Older material was not re-reviewed. `pnpm validate:content pt` ends with 0 errors, 0 warnings. No
`id` was changed, no `imageId` or `images.json` was touched, and no phrase `text` was changed.

### What was checked

| File | Checked | Changed |
| --- | --- | --- |
| `grammar.json` | 14 points: 84 examples, 84 drills, 51 common errors, every summary and explanation | 9 edits in 5 points |
| `chunks.json` | 60 phrases with their notes, register and variety labels | 1 note |
| `tasks.json`, new tasks | 36 tasks: 217 useful phrases, goals, facts, success criteria, 7 culture notes, 141 variations (8 phrases) | 9 edits in 5 tasks |
| `tasks.json`, earlier tasks | 154 variations on the 40 earlier tasks (14 phrases, all facts and sums) | 1 variation; `kind` added to 7 tasks |

- Every target-language string was read for correctness, naturalness, register and variety,
  including the Portuguese questions quoted inside `tutorFacts`.
- Every drill was checked for one gap, a correct answer, and a second answer that would also fit.
- Every `wrong` example was checked for being wrong in educated Brazilian usage, not just informal.
- Sums in variations were recomputed (padaria order R$ 60, MASP three tickets R$ 149, senior
  fare €39, box of six tarts €9, Lisbon dinner budgets).
- Local facts were looked up on 2026-12-28. Pages opened: masp.org.br/visite and Priberam
  (*calhar*, *virar*). Checked through web searches, reading the result summaries and not each
  page: cp.pt (senior discount, assistance service, Porto suburban trains), Agência Brasil and the
  Rio city guide (DEAT), A União, Jornal da Paraíba and O Povo (São João in Campina Grande), Diário
  do Pará and Band (açaí), Prefeitura de São Paulo (Ruas Abertas), Club of Mozambique (Junta),
  Santander and DECO Proteste (bank documents), CNN Brasil (samba-school costumes), TNH1 and O Povo
  (*Ainda Estou Aqui*, book and film).

### Substantive changes

#### grammar.json

- `gram:pt:narrating-ia-and-tinha`, drill 2: *Eu ____ (ir) te mandar uma mensagem ontem, mas fiquei
  sem bateria* also accepts *fui* (“I went to send it, and the battery died”). Now *…mas esqueci
  completamente*, where only *ia* fits.
- `gram:pt:subjunctive-in-relative-clauses`, drill 2: *Estamos procurando uma casa que ____ (ter)
  quintal* also accepts *tem* when a particular house is meant. Now *Ainda não achamos, mas estamos
  procurando uma casa que ____ (ter) quintal*.
- `gram:pt:subjunctive-in-relative-clauses`, explanation: it did not say what speech does. Added:
  in casual Brazilian speech the indicative often replaces the present subjunctive here; careful
  speech and writing keep the subjunctive, which is never wrong.
- `gram:pt:subjunctive-in-relative-clauses`, common error 1 (*Não tem nada que eu posso fazer*):
  kept, but the note no longer presents it as impossible; it says the form is heard in casual
  speech and counts as a slip.
- `gram:pt:giving-advice`, drill 4 (*É melhor vocês ____ (sair) cedo*): the answer *saírem* is a
  personal infinitive, which the point never mentioned. The hint now reads `(sair: personal
  infinitive)` and `gram:pt:personal-infinitive` (also B1) was added to the prerequisites.
- `gram:pt:conceding-a-point`, explanation and common error 2: “after the verb, *até* means
  ‘even’” was too broad, since *é até bom* concedes as well. Both now say that with *ser* the word
  may follow the verb, and that it means ‘even’ in front of the noun phrase (*até de praia*).
- `gram:pt:preferring`, common error 1 (*prefiro mais*): the note now says the form is heard in
  careless speech and is treated as a mistake.

#### chunks.json

- `chunk:pt:como-e-que-fala-mesmo`: the phrase and *Como é que chama mesmo?* both drop *se*. The
  note now says so and gives the careful form, *Como é que se diz mesmo?*

#### tasks.json, new tasks

- `task:pt:missed-connection-campanha`: (1) Braga–Porto trains are suburban *urbanos*, not
  regional trains; the scene now says so. (2) “One ticket, so the change is free” could not be
  confirmed as a CP rule (passenger complaints point the other way), so it is now the clerk’s own
  decision in this scene and not a rule to quote. (3) Variation `separate-tickets` sold a
  second-class seat on a train the task says is full in second class; the fact now says there are
  seats this time. (4) Variation `elderly-relative` said station staff help if asked twenty
  minutes ahead; CP’s assistance service has to be booked at least six hours ahead. The fact now
  says that, and that the clerk can only ask a colleague to help informally.
- `task:pt:police-report-rio`: Rio’s Civil Police call the document a *registro de ocorrência*
  (RO); *boletim de ocorrência* is the everyday name. A tutor fact was added so that the officer
  can use the official name and accept either. The rest of the procedure stands: foreign visitors
  are sent to the DEAT, which is in Leblon; *furto* and *roubo* are distinguished as described.
- `task:pt:festival-traditions-campina-grande`: “bonfire smoke” in the scene and “more women play
  in the trios” could not be confirmed and were replaced (paper flags; “better organised, and
  feels safer”). Confirmed: the Parque do Povo, pop and sertanejo headliners on the main stage and
  the argument about the space left to forró (the 2023 Flávio José episode), small forró stages.
- `task:pt:open-bank-account-faro`, variation `no-tax-number`: “without a NIF the account cannot
  be opened” is now “this bank does not open an account without a Portuguese NIF”. The list of
  documents in the task matches what banks and DECO Proteste publish.
- `task:pt:sport-and-free-time-curitiba`, variation `as-a-teenager`: the goal asks the learner to
  find out the same about Marcos, who had nothing to tell. One tutor fact was added.

#### tasks.json, earlier tasks

- `task:pt:museum-tickets-masp`, variation `closing-soon`: last admission was given as half an
  hour before closing; the museum’s page says one hour (*entrada até as 17h*). The twist now starts
  at 4:45 p.m. and last admission is at 5 p.m.
- `kind` added to seven earlier tasks: `personal` for `meet-traveller-at-hostel`,
  `meet-host-family`, `chat-with-driver`, `talk-about-work-at-meetup`; `discussion` for
  `office-return-debate`, `discuss-film-ainda-estou-aqui`, `housing-debate-lisbon`.

`README.md`: the expansion section now mentions the cross-check and the seven `kind` tags.

### The first team’s list: result

- *virou em professor*: wrong. Priberam gives *virar* ‘become’ as a copulative verb with the noun
  directly (*a lagarta virou borboleta*) and has no *virar em*. *Que tal vamos…* and *para dois
  anos*: wrong, left as they are.
- `conceding-a-point`: *até* and *Agora, …* are analysed correctly; the placement note was refined
  as listed above.
- Phrases `nao-peguei-a-ultima-parte` and `aquele-negocio-de`: natural Brazilian speech with the
  right labels. `se-calhar`: labelled `pt`; Priberam marks it [Portugal] with no register label,
  so `neutral` stays.
- Maputo: Xai-Xai is about 210–220 km and three hours or more from Maputo by road; Junta is the
  city’s largest terminal. Belém: the açaí note is confirmed.
- CP senior discount: 50% from the age of 65 on showing an identity document, as the variation
  says. MASP: free all day on Tuesdays, open until 8 p.m., a ticket is still required and the
  ticket office is open. Film facts in `central-do-brasil` and `book-and-film`: correct.
  `costumes-and-money`: community wings and commercial wings work as the fact says.

### What remains uncertain

- `task:pt:museum-tickets-masp` (earlier material, not changed): the museum’s page now gives
  R$ 85 / R$ 42, where the task says R$ 75 / R$ 37. By the README these are scenario values, but
  the first review treated them as the real prices; they are out of date.
- `task:pt:train-seatmate-travel-stories`: Aveiro is nearer half an hour than forty minutes after
  Coimbra. Left as a scenario time.
- `task:pt:hometown-language-exchange-maputo`: that the Xai-Xai buses leave from Junta rests on
  general coverage of the terminal, not on an opened timetable.
- `task:pt:open-bank-account-faro`: a bank branch on Rua de Santo António rests on one directory
  listing.
- Common errors that are wrong in careful usage but can be heard: *Fui eu que fez*
  (`e-que-and-clefts`), *Quanto mais cedo você chega amanhã* (`cada-vez-mais-quanto-mais`),
  *prefiro mais*, *nada que eu posso fazer*. They were kept as errors.
- *Que tal vamos…* was judged wrong on the reviewer’s own knowledge; no grammar was opened for it.
- In `subjunctive-in-relative-clauses`, drills 1, 4 and 6 have the subjunctive as the only
  standard answer; a learner who writes the colloquial indicative is marked wrong.
- The grammar works named in the README were again not re-opened.

## Task variations, second reading (2026-12-29)

An independent AI reader, not the author, read all 295 variations in `tasks.json` against their
base tasks: 440 new phrases, the steps, the facts, the roles and the twists. No human teacher has
read them.

**Checked.** Each phrase for correctness, variety (Brazilian for `br` tasks, the European norm for
Portugal, Angola, Mozambique and Cape Verde), register, gender marking, object pronouns, future
subjunctive, and whether it fits its own variation. Sums, prices and times were added up again.
No Brazilian and European mix was found inside a phrase.

**Changed** (5 phrases, 5 steps, 6 facts, 1 twist; 4 roles added):

- Phrases
  - `lost-phone-metro` / `handed-in`: *O que eu preciso para levar?* dropped the *de* that
    *precisar* needs before a noun or pronoun. Now *O que mais eu preciso fazer para levar o
    celular?*
  - `deposit-dispute-landlord-sao-paulo` / `the-agency`: *Até quando eu vou ter uma resposta?* reads
    as “until when”. Now *Até quando vocês me dão uma resposta?*
  - `tailor-capulana-maputo` / `my-own-request`: *Fui eu que pedi justa* left out the object, as
    Brazilian speech does; the task is set in Mozambique. Now *Fui eu que a pedi justa*.
  - `pharmacy-headache` / `upset-stomach`: *Comi na rua* means “I ate out”; the English said street
    food. Now *Comi comida de rua ontem.*
  - `order-at-padaria` / `no-dairy`: the English “I don’t have milk” (and the same wording in the
    twist) could be read as having none left. Now “I don’t drink milk”.
- Roles. Four variations turn the character round, but the base role still applied and contradicted
  them: `he-criticised-you` (Domingos was still “hurt”, the author of a report), `you-follow` (Dona
  Graça still “writes everything down”), `roles-reversed` (Thiago “taken by surprise” at his own
  complaint) and `leo-interrupts` (“a good listener”). Each now has its own `tutorRole`.
- Steps
  - `pharmacy-headache`: three steps began “Understands…”, which nobody can tick from a transcript.
    They now say what the learner asks or finds out.
  - `typical-day` (“Gets her verdict”) and `passport-too` (“Obtains the report”) were things only the
    other person can do. The learner now asks for them.
- Facts
  - `collect-parcel-from-doorman` / `tomorrow`: the learner says they will come in the evening, but
    the doorman goes off duty at 7 p.m. The night doorman now hands parcels out.
  - `right-model-damaged`, `bar-cancelled`, `you-follow`: a phrase asks about something the character
    had no fact for (the display model’s guarantee, the price of a pizza, the alarm going off).
  - `leaving-soon`: collection by a friend contradicted the base rule of collection in person; it is
    now stated as the exception.
  - `return-too`: “a return ticket” means a round trip in British English; now “the ticket back”.

`cracked-worktop` was read and not touched. No fault was found in it.

**Uncertain, for a native speaker**

- `wrong-level` (Coimbra): *fácil demais* is used in Portugal, but *demasiado fácil* may be the more
  expected form. Kept.
- `run-out` (Mindelo): *O que há mais para o pequeno-almoço?* or *Que mais há…?* Kept.
- `very-fit` (Lençóis): *Estou bem em forma* is colloquial; *em ótima forma* is the set phrase. Kept.
- `card-swallowed` (Faro): *uma caixa multibanco*, feminine. Kept.
- `cannot-come` (Porto Alegre): some Brazilians think it unlucky to wish someone a happy birthday
  early. Kept, as the learner will not see him on the day.
- `for-a-child`: the facts give no dose on purpose, so the character has to refer to the leaflet or
  make up a figure. Whoever owns the task should decide whether that is acceptable.
