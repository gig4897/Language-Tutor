# src/engine — the learning engine

Pure and deterministic. No DOM, no IndexedDB, no network, no model. Everything is a function of
`(events, lexicon, now)` — plus a time zone for day buckets — so it gives the same answer on
every device, and scoring never depends on which LLM the learner plugged in.

```ts
import { createEngine, record, params } from '@/engine';

const engine = createEngine(); // device time zone; tests pass { timeZone: 'UTC' }
const state = engine.reduce(lang, events, lexicon, Date.now());
const plan = await engine.nextActivity({
  state,
  profile,
  content,
  now,
  hasModel,
  canListen,
  canSpeak,
  avoid, // optional: kinds that have just failed to build
});
// … the tutor realises the plan, the learner does it …
await store.append(
  record.storyFinished({
    plan,
    state,
    sentences,
    lookedUp,
    answers,
    mode: 'read',
    ms,
    completed: true,
    now,
  }),
);
```

## Public surface (`index.ts`)

| Export                                                                                          | What                                                                              |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `createEngine(options?)`                                                                        | The contract's `Engine`. `options.timeZone` (IANA) sets the zone for day buckets. |
| `record`                                                                                        | The only way to turn an outcome into events — see below.                          |
| `params`                                                                                        | Every tunable number, each tagged `[brief]`, `[library]` or `[design]`.           |
| `nextProbeRank`, `placementTargets`                                                             | The adaptive vocabulary probe for onboarding.                                     |
| `romanizationFor(lang, item, a11y)`                                                             | Per-item romanisation fading (rule 10).                                           |
| `selectActivity`, `loadPacks`                                                                   | The selector without the async pack loading, for tests and tooling.               |
| `errorItemId`, `retrievability`, `intervalDays`, `expectedScore`, `cefrLabel`, `createDayClock` | Small helpers.                                                                    |
| types `EngineState`, `EngineItem`, `EngineError`, `EngineExtras`, `RecentActivity`              | The engine's richer state.                                                        |

`engine.reduce` returns an `EngineState`, a superset of the contract's `LearnerState`:

- each item also carries `memAt`, `freshAt`, `lastRating`, `reviews`, `successes`, `credits`,
  `doubt`, `failedLast`, `everKnown`, `explicit`, `deferUntil`, `lookupAt`;
- each error also carries `skill` and `activityId`;
- `state.engine` holds `retention` (0.90 or 0.85), `recent` activities, `kindMs` / `windowMs`
  for the trailing week, `kindCount`, the strand `targets` and `languageCap` in force,
  `bootstrap`, `startedLevel`, `checkpoints`, `timeZone`, `asOf`, and three things worth showing:
  - `evidenced` — the four abilities as the evidence supports them, memory fully refreshed
    (`state.abilities` is this minus what time away has taken);
  - `memory` — `{ tracked, expected, slipping, untracked, deficit }`: words recalled so far, how
    many the learner can be expected to recall now, how much of them is overdue, the vocabulary
    credited outside our records, and the lexical level forgetting has cost;
  - `vocabulary` — the level of that outside vocabulary (see pKnown).

The optional contract fields are filled in too: `strands.target` (the targets in force) and
`canDo` (tasks whose goal was met, with the first date).

All of it is plain data. Every function also accepts a bare `LearnerState` and falls back sensibly.

## Files

| File                                                                                           | Responsibility                                                                 |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `params.ts`                                                                                    | All tunables.                                                                  |
| `reduce.ts`                                                                                    | Replay: order, de-duplicate, fold events into state.                           |
| `memory.ts`                                                                                    | FSRS-6 (via `ts-fsrs/models/fsrs-6`): stability, retrievability, intervals.    |
| `vocabulary.ts`                                                                                | Vocabulary ↔ level, word knowledge against frequency rank, the away loss.      |
| `ability.ts`                                                                                   | The Elo/IRT ability model, production grades, headline, cross-skill reporting. |
| `fluency.ts`                                                                                   | Daily history, smoothing, band, peak, vocabulary estimate, hours-to-next.      |
| `material.ts`                                                                                  | Fully known example sentences in the lexicon: is there anything to read?       |
| `known.ts`                                                                                     | `pKnown`, `isKnown`, `coverage`.                                               |
| `selector.ts`                                                                                  | `nextActivity`.                                                                |
| `record.ts`                                                                                    | The `record` helpers.                                                          |
| `placement.ts`, `profile.ts`, `context.ts`, `romanization.ts`, `time.ts`, `ids.ts`, `state.ts` | As named.                                                                      |
| `testkit.ts`                                                                                   | In-memory `ContentRepo`, event log, seeded simulated learner (tests only).     |

## How state is derived

**Replay.** Events for the language (plus account-level `profile.set`) are de-duplicated by id
and sorted by `(ts, id)`. Arrival order and repeats make no difference. Events with an unknown
`v`, a non-finite `ts` or an unknown `type` are skipped.

**Memory.** `item.review` is one FSRS-6 step (default weights, fractional days; gaps under half a
day use the short-term update). Due dates are derived at the end from stability and the
retention in force: 0.90, or 0.85 when reviews took more than 25 % of the trailing week's active
time. A failed review comes back after 10 minutes.

- `item.encounter` without a lookup counts as a meeting and postpones the next review to at
  least a quarter of the interval later. It never changes stability, but it does count as a
  successful recognition: retrievability is counted from it (`freshAt`).
- `item.encounter` with a lookup is implicit testing: the item becomes due at once and is not
  counted as known until the next unassisted success. Stability is untouched — the review decides.
- A word met in passing and never looked up is not tracked at all.

**Stages.** `introduced` → `learning` on the first unassisted recall → `known` when there are
≥ 2 recalls, ≥ 10 spaced-meeting credits and stability ≥ 21 days → `lapsed` on a failed review of
a known item. A meeting earns credit only if ≥ 8 h after the last credited one; a successful
unassisted recall earns 2. Recognition prompts are not recall for words (they are for script and
sound items).

**pKnown.** With a memory record: FSRS retrievability since the item was last met successfully,
capped at 0.5 after a failure or lookup and at 0.8 until there has been one unassisted success.
`isKnown` is `≥ 0.85`.

Without one, a **word** is judged in frequency-rank space. The engine keeps an estimate of the
vocabulary the learner has _outside our records_ (`state.engine.vocabulary`, a level λ with an
uncertainty): `P(knows word of rank r) = 1 / (1 + (r / N)^2.5)`, where `N` is the vocabulary
that level stands for (the shared mapping from A1 up; a straight line from 0 words to 500 below
it), evaluated half a σ below the estimate. λ is set by placement and corrected by:

- a **lookup or capture** of an untracked word (it was not known) — which never costs score;
- the hardest few untracked words of a text **read without lookups and understood** (every
  comprehension answer right; needs `lexicon` passed to `record.storyFinished`);
- **checkpoint** yes/no answers on words the learner has not studied here.

It is not a skill and never enters the score. Any other item without a memory record (grammar,
chunk, script …) is judged by receptive ability against its CEFR-tagged difficulty. Both are
capped at 0.8 for items introduced as new and 0.3 for items the learner looked up or captured.

Why rank space: the 500 commonest words all have difficulties between 0.2 and 1.0, so "ability
minus difficulty" credited a learner placed at A2 with 1 of them. Words credited to a freshly
placed learner (top 100 / 500 / 1,000 / 2,500 of the frequency list):

| Self-report | before                | now                   | now, with a probe that agrees |
| ----------- | --------------------- | --------------------- | ----------------------------- |
| new         | 0 / 0 / 0 / 0         | 0 / 0 / 0 / 0         | 0 / 0 / 0 / 0                 |
| A1          | 0 / 0 / 0 / 0         | 100 / 162 / 162 / 162 | 100 / 173 / 173 / 173         |
| A2          | 1 / 1 / 1 / 1         | 100 / 429 / 429 / 429 | 100 / 453 / 453 / 453         |
| B1          | 100 / 500 / 580 / 580 | 100 / 500 / 911 / 911 | 100 / 500 / 935 / 935         |

That is about a third of each level's nominal vocabulary: the words the learner is at least 85 %
likely to know. A learner who started from nothing is never credited with untracked words.

**Placement.** A self-report stands for the level _achieved_ ("A2" = 2.0); the anchors stop
about 7 % short of it. Productive skills are placed 0.3 lower. The vocabulary probe
(`nextProbeRank`) is a staircase over the frequency list and moves each skill by its share.

**Abilities.** Four skills on the CEFR scale (1.0 = A1 achieved), each `(θ, σ, n)`.

| Source                            | Event                                     | How it is read                                                                                                         |
| --------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Comprehension answers             | `ability.evidence` origin `comprehension` | Elo step with a 0.3 guessing floor, weight 0.35                                                                        |
| Task goal met / missed            | origin `task`                             | weight 0.5 (productive skill), 0.25 (receptive)                                                                        |
| Checkpoint vocabulary / imitation | origin `checkpoint`                       | weight 0.5 × test reliability / 0.8                                                                                    |
| Rubric-graded production          | `production.scored`                       | Kalman pull towards the level; weighted by grader agreement and length; capped by what the sample can objectively show |
| Placement                         | origin `placement`                        | identical "half right at level b" anchors; σ floored at 0.5; not counted in `n`                                        |
| **Scheduled reviews**             | origin `review`                           | **ignored** — see below                                                                                                |

The step is `P = logistic(1.7 (θ − b))`, `θ += K(σ) · w · (score − P)` with `K = 1.7 σ'²` and
`1/σ'² = 1/σ² + w · 1.7² · P(1 − P)`. Time without evidence adds variance (σ widens). Evidence is
read against what we expect of the learner _today_ — the estimate minus the away loss below —
so being rusty is not counted twice. A skill with far less evidence than its sibling (listening ↔ reading, speaking ↔ writing)
is _reported_ as borrowing from it, 0.2 lower and less sure, so learners without a microphone or
audio still get a meaningful score; evidence itself is never shared.

**Reviews do not move ability.** FSRS holds review success near 90 % by design, so a review
outcome is not information about level. Treating it as evidence was implemented and measured:
the score drifted to the difficulty of the words under review (writing 3.2 for a simulated
learner whose true ability was 1.5). `record.review` therefore emits no evidence and the reducer
ignores `origin: 'review'`.

**Fluency.** Headline = `100 × (0.30 L + 0.30 S + 0.20 R + 0.20 W)`, 0–600. `history` has a
point for **every calendar day** from the first day to today, days away included, each with
that day's `studyMs`. The estimate has two parts:

1. **What the evidence says** — the headline of the evidenced abilities, as an exponential
   average over the learner's study days (7-day constant). It stands still on days away.
2. **What time away has taken** — never smoothed:
   - `expected` = Σ FSRS retrievability over the words the learner has recalled;
   - `slipping` = Σ max(0, 0.90 − retrievability): what is overdue. The scheduler never lets a
     word fall below 0.90, so this is exactly zero for a learner who keeps up;
   - `deficit` = level(untracked + expected + slipping) − level(untracked + expected), through
     the vocabulary → level mapping;
   - each skill is lowered by `deficit × factor`: 1.0 for speaking and writing (retrievability
     is the probability of _recall_), 0.6 for listening and reading (recognition outlasts
     recall). Half of each lowering is added to that skill's σ.

`score` is today's estimate; `awayLoss` is part 2 in points; `lastStudiedAt` / `atLastStudy`
say when the learner last studied and the estimate then; `peak` is the highest estimate so far.
The band is ± 1.28 standard errors.

What follows, all tested: the estimate declines smoothly and monotonically during time away and
flattens (FSRS forgetting is a power law; stable memories barely move); it never reaches zero;
a beginner with fragile memories loses proportionally more than an established learner (3.3 %
against 0.3 % over 60 days in the test scenarios); reviewing what is overdue — or reading it
without needing a lookup — wins the loss back, and never more than the loss; lapses on a study
day do not jolt it; time on the app never touches it; evidence of lower ability lowers it.

Vocabulary credited at placement is not decayed: there is no memory data on it. Its
uncertainty widens instead.

## `record` — one helper per outcome

Each returns `NewEvent[]` for `EventStore.append`. `now` is optional; when given, the events are
stamped `now, now+1, …` so they replay in the order listed.

| Helper                                                                                                                        | Emits                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `grade({ correct, close?, assisted?, effortless? })`                                                                          | an FSRS `Rating` (not events): wrong 1 · near miss or helped 2 · correct 3 · effortless 4                                                                                                                                                                                                                                                                                                                                         |
| `review({ state, itemId, prompt, skill, rating, ms, assisted, activityId?, source?, snapshot?, now? })`                       | `item.introduced` if untracked, `item.review`                                                                                                                                                                                                                                                                                                                                                                                     |
| `scriptTrial({ state, unitId, prompt, correct, ms, assisted?, activityId?, now? })`                                           | as `review`, skill taken from the prompt                                                                                                                                                                                                                                                                                                                                                                                          |
| `perceptionFinished({ plan, state, trials, ms, completed, now? })`                                                            | `item.introduced` if new, ONE `item.review` for the whole block (≥ 85 % good, ≥ 70 % hard, else again), `activity.completed`                                                                                                                                                                                                                                                                                                      |
| `storyFinished({ plan, state, sentences, lookedUp?, answers?, mode, ms, completed, coverage?, lexicon?, now? })`              | `item.introduced` for the plan's new items, grammar and slang; `item.encounter` per tracked item (once per text, with `lookedUp`); `item.introduced` source `lookup` for tapped untracked words; `ability.evidence` per answer; with `lexicon`, an `item.encounter` for the hardest five untracked words read without a lookup in a text that was understood; `activity.completed`. Use it for `story`, `culture` and `speedread` |
| `fluencyFinished({ plan, state, sentences, lookedUp?, mode?, ms, completed, coverage?, now? })`                               | encounters, `activity.completed` (for `retell` and `shadow`)                                                                                                                                                                                                                                                                                                                                                                      |
| `taskFinished({ plan, state, task, debrief?, skill, measures?, tutorTokens, learnerTokens, ms, completed, assisted?, now? })` | per error (≤ 3): `item.introduced` source `error` if new, `error.logged`; `production.scored`; two `ability.evidence` origin `task` if completed; `activity.completed`                                                                                                                                                                                                                                                            |
| `feedbackRetry({ state, error, move, correct, close?, ms, assisted?, skill?, activityId?, now? })`                            | `item.review` on the error's item; `move: 'model'` is assisted                                                                                                                                                                                                                                                                                                                                                                    |
| `activityFinished({ plan, ms, completed, now? })`                                                                             | `activity.completed` — closes `review`, `script`, `feedback`                                                                                                                                                                                                                                                                                                                                                                      |
| `checkpointFinished({ plan, state, vocab, imitation?, production?, ms, completed, now? })`                                    | `ability.evidence` origin `checkpoint` per real word and per imitation sentence (listening + speaking), `production.scored`, `activity.completed`, `checkpoint.completed` (needs ≥ 12 answers)                                                                                                                                                                                                                                    |
| `scoreVocabTest(vocab)`                                                                                                       | the yes/no summary on its own: `vocabEstimate`, `falseAlarmRate`, `yesCredit`, `reliability`                                                                                                                                                                                                                                                                                                                                      |
| `dictionaryLookup({ state, itemId, snapshot?, now? })`                                                                        | `item.introduced` source `lookup`, or `item.encounter` with `lookedUp: true` if tracked                                                                                                                                                                                                                                                                                                                                           |
| `lensCapture({ state, mode, items, now? })`                                                                                   | per item `item.introduced` source `lens-text` / `lens-object` with its snapshot (or a plain encounter if tracked), then `lens.captured`                                                                                                                                                                                                                                                                                           |
| `introduce({ lang, itemId, source, snapshot?, now? })`                                                                        | `item.introduced`                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `setActiveLang`, `setReason`, `setInterests`, `setWeeklyGoalDays`, `setA11y(current, change)`, `setStartedLevel(lang, level)` | `profile.set`                                                                                                                                                                                                                                                                                                                                                                                                                     |

Things to know when calling them:

- `answers` passed to `storyFinished` must be **first attempts only**.
- Errors without a matching pack item get a synthetic, stable item id (`chunk:<lang>:err-<hash>`,
  see `errorItemId`) with the corrected form as its snapshot, so "errors become scheduled items".
  An error counts as repaired on each later unassisted success on its item.
- Slang taught in a culture activity is introduced as an item whatever its offensiveness; the
  selector never puts entries above offensiveness 1 into a review.
- Fluency-strand activities (speedread, shadow, retell, a repeated task) never produce ability
  evidence: the material is known by design.
- Checkpoints have no strand. The contract requires one on `activity.completed`, so `'language'`
  is written and the reducer leaves checkpoints out of the strand balance.
- **Always pass `lexicon` to `storyFinished`.** Without it a text that was read without lookups
  and understood says nothing about the words we had only assumed the learner knew.
- **Always pass `itemId` with each real word in `checkpointFinished`'s `vocab`.** Without it a
  placeholder id naming the rank is written, and the answer cannot be told apart from one about
  a word studied here. Both this and `lexicon` feed the estimate of the vocabulary the learner
  has outside our records.
- **Pass `assisted: true` to `taskFinished`** when the learner used a hint, the phrase list or a
  translation. Everything is recorded as usual, but reaching the goal is then not evidence of
  ability. It defaults to `false`, so leaving it out overstates a helped learner.
- **Pass `mode: 'spoken' | 'typed'` with each `imitation` result in `checkpointFinished`.** Spoken
  is evidence of listening and speaking, typed of listening and writing. It defaults to
  `'spoken'`, so leaving it out credits speaking to a learner without a microphone.
- Looking a word up never costs score. It marks that word unknown, queues it for practice and,
  if we had assumed it known, lowers what we assume about its neighbours.

## `nextActivity`

In order:

1. **Checkpoint** when 5 study hours have passed since the last (1 hour for the first one if the
   learner placed themselves above "new"). Offered once per sitting.
2. **Feedback** straight after a task that logged errors (rule 7).
3. Otherwise the **strand** furthest below its target share of the trailing 7 days (rule 1),
   then the kind within it.

| Rule                                                              | Where                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1 Strand balance, 30 % cap (40 % fading out over the first ~10 h) | `strandScore`, `languageCapped`, `strandTargets`                                               |
| 2 Coverage bands                                                  | `constraints.coverage`                                                                         |
| 3 Context first                                                   | new items go into stories; into reviews only when there is no model                            |
| 5 Review load                                                     | `state.engine.retention`; new-item allowance shrinks with the backlog                          |
| 6 Task every sitting                                              | forced by the third activity, or when ≤ 9 minutes are left                                     |
| 7 Feedback                                                        | step 2                                                                                         |
| 8 Fluency on known material                                       | `coverage [0.99, 1]`, `maxNewItems 0`, known items only                                        |
| 9 Perception                                                      | first language-focused slot of each sitting in the first ~10 h; forced after 4 activities      |
| 10 Script and romanisation                                        | script first for script languages; `constraints.romanization`; `romanizationFor`               |
| 12 No streaks                                                     | `week` is a count of days this week against a goal; nothing is lost                            |
| 13 Own captures first                                             | `ownUnpractised`, `byUrgency`                                                                  |
| 14 Slang                                                          | from A2, every third culture slot, never offensiveness 3, ≥ 2 never in `newItemIds` or reviews |

Variety: never the same kind three times running. If nothing else can run, constraints are
relaxed in this order: time fit, the language cap, practice ahead of schedule (below), variety.

**Which task** (`task-choice.ts`, pure). Only tasks at the learner's level: the CEFR band they
are working towards, plus the next once it is within `TASK_MAX_ABOVE` (0.6: about half a level).
Each task can be played as written and in its authored variations, and every such way is
remembered (`seenVariations`: `<taskId>#<variationId>`, `<taskId>#` as written). Something not
yet played always comes first: a task never played (as written), then a variation not yet played
of the task left alone longest; once everything has been played, the one played longest ago.
Kinds are mixed: never two discussions running (a variation of something else comes in between),
and from A2 every third conversation is a personal one. `seed.variationId` names the variation.
A `retell` of a conversation (rule 8) carries the task AND the variation that was just played:
fluency comes from repeating the same thing, and that path never goes through the chooser.

**Readings for beginners (rule 3).** Below A1 (`MICRO_BELOW_LEVEL`) a story or culture plan is a
micro-text: `lengthTokens` 14 (two short sentences), at most three planned new items, and
`maxNewItems` 5 — room for the words that carry them. From A1 the length grows from 30 tokens to
the table's over half a level. `maxNewItems` is the most words a text may PRESENT as new (the
plan's own, a note's key terms, words that had to be glossed); it is the plan's own count unless
the plan says more. Culture plans carry no words from the frequency list: their new language is
the note's key terms (five below A1, else eight).

**No model.** `review`, `script`, `perception`, `shadow`, `speedread`, `checkpoint` — and
readings from the packs: a `culture` note read as written with its key terms (every third
reading, while unread notes at the level last), and otherwise a `story` built from example
sentences (`needsModel: false`, up to three new words that HAVE an example, plus words being
learned; `lengthTokens` 14 below A1, else 24). Reading gets a fifth of the time
(`INPUT_TARGET_NO_MODEL`); language-focused and fluency work share the rest (language ≤ 60 %).
Conversations, retells and feedback are never planned without a model.

- **Fluency work needs sentences.** `speedread` and `shadow` are planned only when the lexicon
  holds at least `FLUENCY_MIN_SENTENCES` (8) different example sentences in which every word is
  known (`material.ts`). `reviewItemIds` then names the words whose examples those are.
  `retell` always needs a model.
- **A `review` plan may carry `newItemIds`.** Readings from the packs carry only a few new
  words, so reviews introduce them too ("4 new words to start on"), sometimes with no `reviewItemIds` at all. They are
  not to be tested cold: the tutor builds a first-meeting prompt for each, then a recall.
- **There is always something to do.** When nothing is due and no new words may be added, the
  plan is practice ahead of schedule: tracked words, then script, then a sound contrast. Only
  empty packs give an empty review.

**`avoid`** lists kinds that must not be planned now; pass a kind that has just failed to build
and ask again. The best remaining kind is served, down to `review`, `script` and `perception`
ahead of schedule (whatever each needs: a lexicon or tracked items, a script pack, audio). It
covers checkpoints and feedback too. If it rules out everything that could run, it is ignored
and the plan is the one you would have had without it, so keep your own count of retries: a
returned kind that is in your `avoid` list means there was nothing else. The engine does not
remember the list between calls.

## Tests

```
pnpm exec vitest run src/engine
pnpm exec tsc --noEmit -p tsconfig.json 2>&1 | grep src/engine
```

`simulation.test.ts` runs seeded 30-day learners in five languages and checks the product rules
as outcomes. `no-model.test.ts` checks 200 plans in a row without a model, and `avoid`.
`testkit.ts` has the fake content and the simulated learner.

## Known gaps

- Day buckets (history, days this week) depend on the device's time zone, so two devices in
  different zones can draw the same day's point on different dates, and the smoothed score can
  differ by a fraction of a point. Items and abilities do not depend on it.
- The language cap is enforced when an activity is chosen. Because the window rolls, the share
  can still drift as old days leave it; a 2-point margin absorbs this in every simulated run,
  but it is not a mathematical guarantee.
- Item difficulty is the pack's rank-based `b`; it is not yet refined from pooled evidence.
- A learner who placed themselves high is assumed to read the script. There is no separate
  script placement.
- The yes/no vocabulary correction is the classic `(h − f) / (1 − f)`; a test with more than
  half the pseudowords claimed is given a fifth of its weight and no vocabulary estimate.
- A "first exposure pre-test" (the learner already knows a word the first time it is shown)
  is not used as evidence.
- The away loss uses FSRS-6's default weights, not weights fitted to the learner. Its
  forgetting curve has a long tail, so predicted losses over long breaks are gentle (about 6 %
  after three months for a two-month learner, under 1 % for an established one); the band
  widens far faster, and the first evidence after a return corrects the estimate quickly.
- Only vocabulary the learner has recalled here can decay. Skills of a learner who placed high
  and tracks few words barely decline; their band widens.
- An established learner's words fall due over months, so their decline starts slowly: nothing
  is counted as lost until it is overdue.
- A word read without a lookup is taken as recognised. A learner who never taps unknown words
  will look fresher than they are until the next review or comprehension question says otherwise.
- The sub-A1 part of the vocabulary → level mapping (a straight line from 0 words to 500) is
  the engine's own; the shared mapping has no anchor there.
