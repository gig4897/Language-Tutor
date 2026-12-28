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
  the error is grammatical and the point's cues cover a corrected word (`grammar.ts`). Culture texts are fact-checked for
  numbers and proper names that are not in the note. Images must match the content's country.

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
