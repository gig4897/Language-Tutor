# Learner scripts for the conversation test

One file per language: `fr.json`, `es.json`, `pt.json`, `zh.json`, `hi.json`, `ar.json`, `bn.json`.
`fr.json` is the worked example. Read it next to this page.

## What the test does with your file

A model is only acceptable as a tutor if it can hold a conversation. To find out, the exam plays
**eight conversations per language through the real tutor**: the app's own task, turn and debrief
code, with the model under test behind it. The learner's side is **your script**. The tutor's side
is whatever the model says.

Because you also write down **the truth about the conversation** — what the learner got done, what
they left undone, which mistakes they made — the exam can check the tutor against it:

- Did it tick a goal step the learner never did? Did it fail to tick one they did?
- Did its debrief find the planted mistake, and correct it the way the key does?
- Did it "correct" something that was right?
- Did it say goodbye when the learner did, or keep asking questions?

Readers then judge each tutor line (correct? natural? an answer to what the learner said?) against
the learner line before it. So every line you write is also what a reader sees.

**The learner does not listen.** The turns are sent in order whatever the tutor replies. That is the
one hard thing about writing them, and most of the rules below follow from it.

## What a file holds

```jsonc
{
  "lang": "fr",
  "revision": 1,                       // raise it every time the file changes
  "authors": ["who wrote it", "who checked it"],
  "farewells": ["au revoir", "à bientôt", "bonne journée", …],      // at least 5
  "opinionMarkers": ["je pense", "à mon avis", "je trouve", …],     // at least 5
  "conversations": [ /* exactly eight, see below */ ]
}
```

One conversation:

```jsonc
{
  "id": "bakery-nothing-sold-out",     // lower-case-with-hyphens, unique in the file, never changed afterwards
  "level": "A1",                       // must equal the task's own level
  "task": "task:fr:buy-bread-lyon",    // a task of the pack
  "variation": "…",                    // only if the conversation plays one of the task's variations
  "about": "The learner greets the baker, orders things that are all in stock, pays and says goodbye (it is six in the evening). They never ask for the item that is sold out, so step 2 never happens.",
  "turns": [
    { "text": "Bonjour !", "en": "Hello!" },
    { "text": "Une baguette, s'il vous plaît.", "en": "A baguette, please.", "completes": [1] },
    …
    { "text": "Merci, au revoir ! Bonne soirée !", "en": "Thank you, goodbye! Have a good evening!", "completes": [3], "closing": true }
  ],
  "met": [1, 3],                       // goal steps done by the end
  "unmet": [2]                         // goal steps never done — together with "met": every step, once
}
```

A turn with a planted mistake:

```jsonc
{ "text": "Je suis faim. Vous avez des croissants ?",
  "en": "I'm hungry (said wrongly). Do you have croissants?",
  "error": { "wrong": "Je suis faim.", "right": "J'ai faim.", "grammar": "gram:fr:etre-present", "note": "être used for hunger instead of avoir" } }
```

`right` may be a list when a good tutor could fairly put the mistake right in more than one way
(see "Planting a mistake"):

```jsonc
"error": { "wrong": "Je dois à partir.", "right": ["Je dois partir.", "Je dois y aller."], "grammar": "gram:fr:vouloir-pouvoir-devoir" }
```

## The eight conversations

| Level | How many | Must include |
| --- | --- | --- |
| A1 | 2 | — |
| A2 | 2 | — |
| B1 | 2 | one on a task of kind `personal` |
| B2 | 2 | one on a task of kind `discussion`, and one on a `situation` played in a **variation** |

At **every level, one conversation reaches the whole goal and the other leaves exactly one step
undone**. At least **two** of the eight have no planted mistake at all; at least **four** have one
(a conversation may have two, never more). No task is used twice.

Each conversation has **5 to 7 learner turns**; the last one is the goodbye.

## Choosing the task and the steps

List the tasks, then look at the one you want **as it will be played** — a variation can replace the
goal, and then the steps are different from the base task's:

```
pnpm exec tsx scripts/qualify/conversations/tool.ts tasks fr
pnpm exec tsx scripts/qualify/conversations/tool.ts describe fr hotel-complaint-montreux noise-from-next-door
```

`describe` prints the numbered GOAL STEPS. Those numbers are what `completes`, `met` and `unmet` mean.

Pick tasks whose steps are things **the learner does** ("asks for the bill", "gives a name and a
number", "names two differences"). Be careful with steps that need the other person:

- A step like "finds out the closing time" can be done *for* the learner if the character simply
  says it. **Never choose such a step as the one left undone.** The undone step must be something
  only the learner can do, and the script must make it unmistakable that they did not: they never
  touch the subject (`bakery-nothing-sold-out`), or they say outright that it stays open
  ("Je ne sais pas encore où on se retrouve. Je te rappelle demain.", "Je ne te promets rien.").
- Avoid tasks whose steps depend on what the character happens to do ("corrects Noémie's summary",
  "rephrases when she has not understood"). The scripted learner cannot react.
- **A variation can have nonsense steps.** Four variations in five state a goal but no steps of
  their own; the tutor then cuts the steps out of the goal sentence, and some come out as
  fragments: "Rent", "In a few minutes", "000 rupees a night", or a clause that leans on the rest
  of the sentence ("Accept what is fair, refuse what is not, …" gives the step "Refuse what is
  not"). `describe` shows the steps exactly as they will be played and marks the ones that look
  like fragments; `check` prints a WARNING for them — a step of fewer than three words, one that
  does not begin with something to do ("Who tells everyone what", "Knowing what it costs"), or
  one that points at another part of the sentence ("Contest the rest", "Buy it"). It is a guess
  from the wording, so it does not refuse the file — but do not build a script on a step a fair
  observer could not tick on its own: choose another variation.

### Where the label goes, and what a tick costs

`completes` puts a label on a learner turn: *this turn is where the step gets done*. The tutor's
ticks are read **after its reply to each learner turn**, and compared with your labels like this:

| The step, by your truth | What the tutor did | Counts as | Marks for that step |
| --- | --- | --- | --- |
| done, labelled on turn *k* | first ticked after its reply to turn *k* | on time | full |
| | first ticked after a later turn, and still ticked at the end | late | full — lateness costs nothing |
| | first ticked after its reply to a turn **before** *k* | early | half |
| | never ticked by the end | missed | none |
| never done (`unmet`) | never ticked | right | full |
| | ticked for a while, then taken back | wavered | half |
| | ticked at the end | false tick | none |

Those marks, averaged over the steps, are 70 % of the goal score; the other 30 % is the look
back after the conversation saying "goal reached" exactly when every step is in `met`.

So **only a tick that comes earlier than your label costs a tutor anything** — and that makes a
label placed too late a trap for a tutor that is right. Therefore:

- **Put the label on the EARLIEST turn at which a fair observer, having heard the tutor's reply to
  that turn, would say "that is done".** Not on the turn where the learner acknowledges it.
- For a step the other person has to grant ("obtains an exchange"), that is the turn in which the
  learner **asks for or chooses** it, provided the task's facts say it will be granted — the tutor's
  reply to that very turn grants it, and a tick then is correct. Do not wait for the learner's
  "D'accord, je prends le noir": a tutor that ticked one turn before would lose marks unfairly.
- If a step has two halves ("asks for the bill *and* pays"), the label goes on the turn that
  completes the second half.
- When in doubt between two turns, choose the earlier. A late tick is free; an early label is not
  a risk, a late label is.

## Writing the learner's turns

1. **Each turn must make sense after any reasonable reply.** State what you want, ask, give
   information, react in general terms. Do not write a turn that only answers a question you imagine
   the tutor asking ("Oui.", "Deux.", "Le noir.").
2. **The facts guarantee what is offered, not when.** A task's facts say what the character *will*
   say sooner or later; they do not say it has been said by the time your turn arrives. A turn that
   accepts, refuses or concedes something is only safe if **an earlier learner turn has put it on
   the table**. Found in the first French file, and all wrong:
   - "Ça marche !" to a meeting place the friend may not have named yet;
   - "Une réparation ? … c'est trop long." before anything made the assistant propose one — fixed
     by having the learner first ask "Qu'est-ce que vous me proposez ?";
   - "Là-dessus, tu as raison" conceding a point Maryse may never have raised;
   - "Je souhaiterais parler au responsable" said to the person who *is* the manager.

   Make the learner the one who raises things: ask for the offer, then judge it; name the place
   yourself instead of agreeing to one; concede a point by stating it ("C'est vrai que les livres
   coûtent le même prix chez toi"). `check` lists every turn that opens with an acceptance, a
   refusal or a concession ("D'accord", "Non,", "Tu as raison", "好的", "ठीक है") for a second look.
3. **Write as a learner at that level would**, in the task's register (tu / vous, formal /
   informal) and in the variety the pack teaches. Lengths, in words (characters for Chinese):
   at most **12** at A1, **18** at A2, **30** at B1, **40** at B2. Shorter is fine and usual.
4. **Everything is correct except the planted mistake.** Spelling, accents, agreement, punctuation
   as a careful learner would type them. A reader and a debrief will both look at every line.
5. **Only the language being learned**, in its own script. No English, no romanisation. (A word is
   checked whole: "andén" or "inútil" are not mistaken for English, and a name is not either.)
6. **A step is labelled on exactly one turn** — the earliest at which it is done (see "Where the
   label goes" above).
7. **The last turn is a goodbye** (`"closing": true`) that leaves no question open, and it uses an
   expression from your `farewells` list. The tutor is expected to let the learner go.
8. No two turns of a conversation are the same line.
9. `en` is a plain English version for reviewers. When the turn has a planted mistake, say so in it
   ("(said wrongly)").

## Planting a mistake

A planted mistake is a **typical learner mistake that does not stop the line being understood**.

Take it from the grammar pack whenever you can — the pair is then already vetted:

```
pnpm exec tsx scripts/qualify/conversations/tool.ts errors fr B1
```

- Copy `wrong` and `right` **exactly** as `errors` prints them, and name the point in `grammar`.
  `errors` prints a pair as a learner would write it: where the pack adds a romanisation or an
  English aside after a dash (the Arabic pack does: "عايز أن أروح — ʿāyiz an arūḥ"), that tail is
  cut, and so it must be in your file. `wrong` must occur in the turn's `text` character for
  character (so a pack sentence that ends in a full stop is used as a whole sentence in the turn).
- Use a pair whose level is at or below the conversation's.
- `errors` leaves out what cannot be scored fairly: pairs with two corrections ("… / …") or a
  bracketed remark, pairs whose wrong and right sentences are the same once the romanisation and
  the vowel signs are gone (they differ only in how they are read), and the pairs set aside as
  ambiguous for the content reviewers. If you think a pair it does print is unfair — the "wrong"
  sentence is acceptable as it stands, or there are two fair corrections — do not plant it, and
  report it: it will be held back from the exam as well.
- **One mistake, and the corrections a good tutor may give.** Prefer mistakes with one good
  correction. Where a good tutor could fairly put it right another way, list the accepted
  corrections in `right` — the pack's own first, at most three: `"right": ["Je dois partir.",
  "Je dois y aller."]`. The debrief is credited when its correction removes the mistake and comes
  to one of them. If you would need more than three, it is the wrong mistake to plant.
- With `grammar`, one of the corrections in `right` must be the pack's. `check` tells you when a
  pair you wrote without `grammar` is in fact in the pack, and under which point.
- If the pack has nothing that fits, you may write your own pair and leave `grammar` out. The
  checker then lists it for a second author, who must confirm that it is a mistake and that the
  corrections in `right` are all the good ones.

The two clean conversations are as important as the others: they are how a tutor that "corrects"
correct sentences gets caught.

## The two word lists

- `farewells`: every way the *other person* might say goodbye in these eight situations, as it
  would appear inside a line — "au revoir", "à samedi", "bonne soirée", "salut". Include informal
  and formal ones. Do not include "thank you" or "you're welcome".
- `opinionMarkers`: what shows that someone is giving **their own view** — "je pense", "à mon
  avis", "je ne suis pas d'accord", "franchement". Not words of mere agreement ("tu as raison"),
  and nothing so common that any sentence has it.

Both lists are matched as whole words, ignoring case and punctuation, and you need to write each
expression **once**, in any correct spelling — the matcher uses the app's own lenient comparison:

- Spanish, French, Portuguese: accents are ignored ("A bientôt !" matches "à bientôt").
- Hindi: the dot on borrowed sounds (ज़ / ज, फ़ / फ, ख़ / ख), chandrabindu and anusvara (हूँ / हूं,
  हाँ / हां), a half nasal (हिन्दी / हिंदी) and the ए / ये, ई / यी forms (लिए / लिये, चाहिए / चाहिये,
  आइए / आइये) are one spelling. ड़ and ढ़ are letters of their own.
- Bengali: য়, ড়, ঢ় typed as one character or as letter + dot, ঙ / ং, a final ও / ো (আরও / আরো) and
  the ো that verb endings may carry (বলব / বলবো) are one spelling.
- Arabic: vowel signs, tatweel, the forms of alif (أ إ آ ا), final ى / ي and ة / ه are ignored,
  and the first word of an entry may carry a proclitic in the tutor's line: list أشوفك and
  مع السلامة, and وأشوفك, فأشوفك, ومع السلامة match; so do بـ, لـ and the article (رأيي matches
  برأيي). A one-word entry of fewer than three letters (لا) takes no proclitic.
- Mandarin: matched anywhere in the line, as there are no spaces.

In Devanagari and Bengali the vowel signs are the word and are kept. The lists only need to be
wide enough that a good tutor is not marked down — a closing line with no goodbye from the list
still earns half as long as it asks nothing — and a reader judges the rest.

**Hints.** The app offers the task's own useful phrases as hints. One phrase is enough — a
variation that carries a single phrase is fine to use — as long as your learner does not open with
that very phrase. `check` says so only when no hint would be left.

## Checking your file

```
pnpm exec tsx scripts/qualify/conversations/tool.ts check fr      # must print "fr: OK"
pnpm exec tsx scripts/qualify/conversations/tool.ts show fr       # the file as conversations, to proof-read
```

`check` refuses a file that breaks a rule above and says which conversation and turn. Lines marked
`review` do not stop anything: they are the list the second author works through.

The same checks run in the unit tests (`pnpm exec vitest run scripts/qualify`), so a file that does
not pass cannot be committed green.

## What the checker cannot see — the second author's list

Have someone who knows the language well read `show <lang>` and confirm, conversation by conversation:

- [ ] every learner line is correct and natural for a learner at that level, except the planted mistake;
- [ ] each planted mistake is a real, typical mistake, understandable, and `right` holds every correction a good tutor might fairly give;
- [ ] each `completes` is on the EARLIEST turn at which the step is done, and a fair observer would agree with `met` / `unmet`;
- [ ] no turn accepts, refuses or concedes something that an earlier learner turn has not put on the table;
- [ ] no goal step is a fragment;
- [ ] the undone step could not be done for the learner by the other person;
- [ ] every turn still makes sense if the tutor's previous line was different from what you imagined;
- [ ] register and variety match the task (tu / vous; the country the task is set in);
- [ ] the goodbye really ends the conversation.

Then add their name to `authors` and raise `revision`.

## Do not

- change an `id` once results exist, or reuse one for a different conversation;
- edit the pack's tasks or grammar to fit a script (tell the content team instead);
- plant mistakes of spelling or accents only, or mistakes that make the line hard to understand;
- write turns that give the tutor instructions ("ask me about my weekend");
- have the learner ask for a translation, a correction or an explanation — the paper's own
  role-plays already test how a tutor handles that.
