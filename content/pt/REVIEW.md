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
