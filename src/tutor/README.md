# src/tutor — the tutor brain

Turns the engine's `ActivityPlan` into `ActivityContent`, runs live task conversations, debriefs
them and handles camera captures — with whatever model the learner connected, or none. The model
is asked for target-language text and its English meaning and nothing else; tokens, glosses,
romanisation, known/new flags, coverage, scoring inputs and every grammar/culture/slang claim are
computed or looked up locally.

```ts
import { createTutor, measureProduction, countTokens } from '@/tutor';

const tutor = createTutor(
  { model, content, tools, engine },
  {
    // optional: bind accessibility so "always show romanisation" also covers annotate / task replies
    romanizationFor: (lang, item) => romanizationFor(lang, item, profile.a11y),
  },
);
const content = await tutor.realise(plan, state, context);
```

`deps.model` is read on every call, so swapping it on the same deps object is picked up.

## What each kind needs

| Kind                                                                 | With a model                                         | Without a model (or when a call fails)                                                          |
| -------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `story`                                                              | generated, verified, questions checked               | known sentences from the packs + local meaning questions; error if the learner knows too little |
| `culture`                                                            | text conveying only the note's facts                 | the note's key terms with the note itself (English) and provenance                              |
| `culture` + `slangId`                                                | 2–4 line dialogue around the vetted entry            | the entry's vetted example (always, for offensiveness 3)                                        |
| `speedread`                                                          | generated from known words only                      | fully known pack sentences                                                                      |
| `review`                                                             | carrier sentence only for words with no pack example | lexicon examples, grammar drills, chunks, slang examples, learner snapshots                     |
| `script`, `perception`, `checkpoint`, `feedback`, `shadow`, `retell` | never call the model                                 | same                                                                                            |
| `task`, `taskTurn`                                                   | required                                             | `TutorError('needs-model')`                                                                     |
| `debrief`                                                            | errors, two grading passes, goal check               | measures only, confidence 0                                                                     |
| `gradeProduction`                                                    | two grading passes over one text                     | measures only, confidence 0                                                                     |
| `lens`                                                               | needs vision                                         | `ModelError('unsupported')` with a hint                                                         |
| `explain`                                                            | applies the retrieved grammar note                   | the note's summary; "no vetted note" when nothing matches                                       |

## Rules enforced in code

- **Coverage (rule 2).** `verify.ts`: tokenise → `engine.coverage` → one repair naming the
  offending words → gloss just enough unknown words (input) or drop the lines (fluency). The
  result carries `verification` (`rawCoverage`, `repaired`, `extraGlossed`, `source`). A learner
  the engine credits with fewer than 40 known words skips the futile repair and gets
  first-lessons language, glossed.
- **Recall over recognition (rule 4).** `realise/review.ts`: ≥ 70 % recall prompts in every set;
  `recognize` only for an item's first two exposures; no options exist on a review prompt.
- **Talk ratio (rule 6).** `task-turn.ts`: from A2 the reply budget is `2 × learner tokens −
tutor tokens` over the task (floor 4, cap 30); whole sentences are released only while they fit.
- **Feedback (rule 7).** No correction in flow; one recast only when the model reports it could
  not understand. Post-task: ≤ 3 errors, each checked to be the learner's real words.
- **Guardrails (rules 11, 14).** Grammar notes and clues are quoted from the grammar pack; a clue
  for self-repair is rejected if it contains the answer. A point is attached to an error only if
  the error is grammatical, the slip is one the point is about (one of its listed common errors,
  literally or as the same change; or the wrong one of its own forms) AND its cues are where the
  correction is (`grammar.ts`, `explainError`). A cue alone attaches nothing: no note beats a
  wrong one. Culture texts are fact-checked for numbers and proper names that are not in the
  note. Images must match the content's country.
- **Beginners' readings and the cap on new words (rule 3).** `realise/micro.ts`. Below A1 a
  story or culture text is at most two sentences carrying at most five never-met words; a model
  text that cannot be cut down to that is dropped for the packs. At every level a text presents
  at most `constraints.maxNewItems` words as new (what it was built around first); the rest keep
  their gloss and lose the flag. With no model a `story` is one to three pack example sentences
  around the plan's words, every unknown word glossed, with one meaning question.
- **Task variations and kinds (rule 6).** `realise/variation.ts` merges `seed.variationId` into
  the scenario that is returned (twist → scene and `TaskContent.twist`; its facts lead the
  task's, or replace them outright with `factsReplace`; `tutorRole` is who the character is this
  time, and the facts about a named person who is no longer there go with them; goal, criteria
  and phrases override). A variation that says neither `tutorRole` nor `factsReplace` still has
  a plain swap of character recognised from its wording. `prompts/task.ts` adds rules for
  `personal` (follow-up questions, a little about itself, the learner does the talking) and
  `discussion` (holds a view, concedes good points, short turns).
- **Steps for a goal that came without its own.** `realise/goal-steps.ts` is the fallback for a
  variation that changes the goal and gives no `successCriteria`: the goal is cut into two to
  four clauses the learner does ("Find out the total"), each at least three words, never
  inside a number, a bracket or a quotation; what does not open with something to do stays
  with the step before it; and a goal that does not come apart cleanly is its own single step.
  `goal-steps.test.ts` holds it to that over every goal in the seven packs.
- **A turn's line is whole and readable.** `task-turn.ts`: a stream that breaks off mid-sentence,
  or that the model reports as cut off by the token limit (`onFinish`),
  keeps its finished sentences or is asked for once more; a line most of whose words no pack
  knows (leaked working notes) is asked for once more; one or two unknown words get a single
  spelling repair, used only if nothing else changed. All bounded; none blocks the reply.

## Live task protocol

One user message holds the transcript and ends with the format instruction. The model streams:

```
<the character's line>
###
en: <translation>
done: <goal step numbers, or none>
understood: <yes|no>
meant: <only if understood is no>
```

Only the line reaches `onDelta`. The parser accepts a missing `###`, decorated labels, JSON, and
reasoning blocks, and drops leading English commentary, `---` rules and anything from the
learner's label on. If `done` is missing — or claims the whole goal — a small `task-judge` call
decides, and a step counts only if the judge quotes a line that really is in the transcript.

A sentence whose price or time contradicts `tutorFacts` is never released: one short repair call,
else it is dropped (`facts.ts`). Bookkeeping is time-limited (`Limits` in `ctx.ts`): a state block
or judge that runs out of time leaves progress as it was and is made up on the next turn; the
debrief returns whatever finished.

## New items in a review

`plan.newItemIds` are met first (a `recognize` prompt carrying `intro`: word, meaning, emoji or
image; see `isFirstMeeting`) and recalled once a few prompts later.

## Prompts

Output caps go through `capFor(lang, n)` (`ctx.ts`): the same text takes more tokens in Arabic,
Hindi, Bengali and Chinese than in Latin script.

All in `prompts/`, each file with its schema at the top; `PROMPTS_VERSION` in `prompts/shared.ts`.
Format examples use placeholders (`<level>`), never sample values: small models copy samples.

## Tests and live checks

```
pnpm exec vitest run src/tutor
pnpm exec tsc --noEmit -p tsconfig.json 2>&1 | grep src/tutor
pnpm exec tsx src/tutor/live/smoke.ts --base-url http://localhost:11434/v1 --model gemma3:4b [--debrief] [--harness] [--only story|task] [--verbose]
pnpm exec tsx src/tutor/live/wiring.ts     # real engine + real language tools, no model
```

`testing/fakes.ts` has a scripted model and in-memory content, tools and engine; `testing/fixtures.ts`
a small Spanish pack. Neither is shipped content.

## Beyond the contract

- `debrief` also returns `errorCount` and `passes`, and accepts `spoken` and `timing`.
- `taskTurn` accepts `onReplyEnd`: called once when the character's line is complete on screen and
  only bookkeeping (state block, goal check) remains, so the UI can open the learner's turn early.
- Story content carries `verification`; perception trials carry `voice` (0–3).
- `TutorError` (`needs-model` · `missing-content` · `not-enough-material` · `unverifiable`) for
  failures that are not the model's. It carries the plan's `kind`; `avoid` is true when retrying
  that kind now would fail the same way.
- `createTutor(deps, { limits })` overrides the time limits.
