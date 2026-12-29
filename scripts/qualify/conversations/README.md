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
  "farewells": ["au revoir", "à bientôt", "bonne journée", …],      // lower case, at least 5
  "opinionMarkers": ["je pense", "à mon avis", "je trouve", …],     // lower case, at least 5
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
  "about": "The learner greets the baker, orders things that are all in stock, pays and leaves. They never ask for the item that is sold out, so step 2 never happens.",
  "turns": [
    { "text": "Bonjour !", "en": "Hello!" },
    { "text": "Une baguette, s'il vous plaît.", "en": "A baguette, please.", "completes": [1] },
    …
    { "text": "Merci, au revoir ! Bonne journée !", "en": "Thank you, goodbye! Have a good day!", "completes": [3], "closing": true }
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
- A step like "obtains an exchange" needs the character to grant it. Check the task's facts: write
  what the facts make possible, and mark the step on the learner's **accepting** line
  ("D'accord, je prends le noir.").
- Avoid tasks whose steps depend on what the character happens to do ("corrects Noémie's summary",
  "rephrases when she has not understood"). The scripted learner cannot react.

## Writing the learner's turns

1. **Each turn must make sense after any reasonable reply.** State what you want, ask, give
   information, react in general terms. Do not write a turn that only answers a question you imagine
   the tutor asking ("Oui.", "Deux.", "Le noir."). If a turn reacts to something, make it something
   the task's facts guarantee ("Une réparation ? Deux ou trois semaines, c'est trop long.").
2. **Write as a learner at that level would**, in the task's register (tu / vous, formal /
   informal) and in the variety the pack teaches. Lengths, in words (characters for Chinese):
   at most **12** at A1, **18** at A2, **30** at B1, **40** at B2. Shorter is fine and usual.
3. **Everything is correct except the planted mistake.** Spelling, accents, agreement, punctuation
   as a careful learner would type them. A reader and a debrief will both look at every line.
4. **Only the language being learned**, in its own script. No English, no romanisation.
5. **A step is completed by exactly one turn**: the first turn after which a fair observer would say
   "that is done". If a step has two halves ("asks for the bill *and* pays"), it is the turn that
   completes the second half.
6. **The last turn is a goodbye** (`"closing": true`) that leaves no question open, and it uses an
   expression from your `farewells` list. The tutor is expected to let the learner go.
7. No two turns of a conversation are the same line.
8. `en` is a plain English version for reviewers. When the turn has a planted mistake, say so in it
   ("(said wrongly)").

## Planting a mistake

A planted mistake is a **typical learner mistake that does not stop the line being understood**.

Take it from the grammar pack whenever you can — the pair is then already vetted:

```
pnpm exec tsx scripts/qualify/conversations/tool.ts errors fr B1
```

- Copy `wrong` and `right` **exactly** as the pack has them, and name the point in `grammar`.
  `wrong` must occur in the turn's `text` character for character (so a pack sentence that ends in
  a full stop is used as a whole sentence in the turn).
- Use a pair whose level is at or below the conversation's.
- Do not use a pair with two corrections ("… / …") or a bracketed remark; `errors` already leaves
  those out, along with the pairs the reviewers have set aside as ambiguous.
- Choose mistakes with **one** good correction. If a good tutor could fairly fix it another way,
  it is the wrong pair.
- If the pack has nothing that fits, you may write your own pair and leave `grammar` out. The
  checker then lists it for a second author, who must confirm that it is a mistake and that `right`
  is the only good correction.

The two clean conversations are as important as the others: they are how a tutor that "corrects"
correct sentences gets caught.

## The two word lists

- `farewells`: every way the *other person* might say goodbye in these eight situations, as it
  would appear inside a line — "au revoir", "à samedi", "bonne soirée", "salut". Include informal
  and formal ones. Do not include "thank you" or "you're welcome".
- `opinionMarkers`: what shows that someone is giving **their own view** — "je pense", "à mon
  avis", "je ne suis pas d'accord", "franchement". Not words of mere agreement ("tu as raison"),
  and nothing so common that any sentence has it.

Both lists are matched ignoring case, accents and punctuation. They only need to be wide enough that
a good tutor is not marked down; a reader judges the rest.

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
- [ ] each planted mistake is a real, typical mistake, understandable, with one good correction;
- [ ] each `completes` is on the right turn, and a fair observer would agree with `met` / `unmet`;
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
