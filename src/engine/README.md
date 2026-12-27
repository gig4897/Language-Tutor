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

- each item also carries `memAt`, `lastRating`, `reviews`, `successes`, `credits`, `doubt`,
  `failedLast`, `everKnown`, `explicit`, `deferUntil`, `lookupAt`;
- each error also carries `skill` and `activityId`;
- `state.engine` holds `retention` (0.90 or 0.85), `recent` activities, `kindMs` / `windowMs`
  for the trailing week, `kindCount`, the strand `targets` and `languageCap` in force,
  `bootstrap`, `startedLevel`, `checkpoints`, `timeZone`, `asOf`.

The optional contract fields are filled in too: `strands.target` (the targets in force) and
`canDo` (tasks whose goal was met, with the first date).

All of it is plain data. Every function also accepts a bare `LearnerState` and falls back sensibly.

## Files

| File                                                                                           | Responsibility                                                                 |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `params.ts`                                                                                    | All tunables.                                                                  |
| `reduce.ts`                                                                                    | Replay: order, de-duplicate, fold events into state.                           |
| `memory.ts`                                                                                    | FSRS-6 (via `ts-fsrs/models/fsrs-6`): stability, retrievability, intervals.    |
| `ability.ts`                                                                                   | The Elo/IRT ability model, production grades, headline, cross-skill reporting. |
| `fluency.ts`                                                                                   | Daily history, smoothing, band, peak, vocabulary estimate, hours-to-next.      |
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
  least a quarter of the interval later. It never changes stability.
- `item.encounter` with a lookup is implicit testing: the item becomes due at once and is not
  counted as known until the next unassisted success. Stability is untouched — the review decides.
- A word met in passing and never looked up is not tracked at all.

**Stages.** `introduced` → `learning` on the first unassisted recall → `known` when there are
≥ 2 recalls, ≥ 10 spaced-meeting credits and stability ≥ 21 days → `lapsed` on a failed review of
a known item. A meeting earns credit only if ≥ 8 h after the last credited one; a successful
unassisted recall earns 2. Recognition prompts are not recall for words (they are for script and
sound items).

**pKnown.** With a memory record: FSRS retrievability, capped at 0.5 after a failure or lookup
and at 0.8 until there has been one unassisted success. Without one: a logistic of receptive
ability versus difficulty, flattened by the uncertainty of the estimate; capped at 0.8 for items
introduced as new and 0.3 for items the learner looked up or captured. `isKnown` is `≥ 0.85`.
A learner placed at B1 is taken to know roughly the 500–900 most frequent words — the ones a
level below them — and not the ones at their own level, of which they know about half.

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
`1/σ'² = 1/σ² + w · 1.7² · P(1 − P)`. Time without evidence adds variance (σ widens) and never
moves θ. A skill with far less evidence than its sibling (listening ↔ reading, speaking ↔ writing)
is _reported_ as borrowing from it, 0.2 lower and less sure, so learners without a microphone or
audio still get a meaningful score; evidence itself is never shared.

**Reviews do not move ability.** FSRS holds review success near 90 % by design, so a review
outcome is not information about level. Treating it as evidence was implemented and measured:
the score drifted to the difficulty of the words under review (writing 3.2 for a simulated
learner whose true ability was 1.5). `record.review` therefore emits no evidence and the reducer
ignores `origin: 'review'`.

**Fluency.** Headline = `100 × (0.30 L + 0.30 S + 0.20 R + 0.20 W)`, 0–600. The daily history
holds an exponentially smoothed value (14-day constant) that advances only on days with new
evidence; the band is ± 1.28 standard errors from the four σ; `peak` is the highest smoothed
value. Consequences, all tested: inactivity leaves the score where it was and widens the band;
lapses and memory decay never touch it; time on the app never touches it; evidence of lower
ability lowers it.

## `record` — one helper per outcome

Each returns `NewEvent[]` for `EventStore.append`. `now` is optional; when given, the events are
stamped `now, now+1, …` so they replay in the order listed.

| Helper                                                                                                                        | Emits                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `grade({ correct, close?, assisted?, effortless? })`                                                                          | an FSRS `Rating` (not events): wrong 1 · near miss or helped 2 · correct 3 · effortless 4                                                                                                                                                                                                           |
| `review({ state, itemId, prompt, skill, rating, ms, assisted, activityId?, source?, snapshot?, now? })`                       | `item.introduced` if untracked, `item.review`                                                                                                                                                                                                                                                       |
| `scriptTrial({ state, unitId, prompt, correct, ms, assisted?, activityId?, now? })`                                           | as `review`, skill taken from the prompt                                                                                                                                                                                                                                                            |
| `perceptionFinished({ plan, state, trials, ms, completed, now? })`                                                            | `item.introduced` if new, ONE `item.review` for the whole block (≥ 85 % good, ≥ 70 % hard, else again), `activity.completed`                                                                                                                                                                        |
| `storyFinished({ plan, state, sentences, lookedUp?, answers?, mode, ms, completed, coverage?, now? })`                        | `item.introduced` for the plan's new items, grammar and slang; `item.encounter` per tracked item (once per text, with `lookedUp`); `item.introduced` source `lookup` for tapped untracked words; `ability.evidence` per answer; `activity.completed`. Use it for `story`, `culture` and `speedread` |
| `fluencyFinished({ plan, state, sentences, lookedUp?, mode?, ms, completed, coverage?, now? })`                               | encounters, `activity.completed` (for `retell` and `shadow`)                                                                                                                                                                                                                                        |
| `taskFinished({ plan, state, task, debrief?, skill, measures?, tutorTokens, learnerTokens, ms, completed, now? })`            | per error (≤ 3): `item.introduced` source `error` if new, `error.logged`; `production.scored`; two `ability.evidence` origin `task` if completed; `activity.completed`                                                                                                                              |
| `feedbackRetry({ state, error, move, correct, close?, ms, assisted?, skill?, activityId?, now? })`                            | `item.review` on the error's item; `move: 'model'` is assisted                                                                                                                                                                                                                                      |
| `activityFinished({ plan, ms, completed, now? })`                                                                             | `activity.completed` — closes `review`, `script`, `feedback`                                                                                                                                                                                                                                        |
| `checkpointFinished({ plan, state, vocab, imitation?, production?, ms, completed, now? })`                                    | `ability.evidence` origin `checkpoint` per real word and per imitation sentence (listening + speaking), `production.scored`, `activity.completed`, `checkpoint.completed` (needs ≥ 12 answers)                                                                                                      |
| `scoreVocabTest(vocab)`                                                                                                       | the yes/no summary on its own: `vocabEstimate`, `falseAlarmRate`, `yesCredit`, `reliability`                                                                                                                                                                                                        |
| `dictionaryLookup({ state, itemId, snapshot?, now? })`                                                                        | `item.introduced` source `lookup`, or `item.encounter` with `lookedUp: true` if tracked                                                                                                                                                                                                             |
| `lensCapture({ state, mode, items, now? })`                                                                                   | per item `item.introduced` source `lens-text` / `lens-object` with its snapshot (or a plain encounter if tracked), then `lens.captured`                                                                                                                                                             |
| `introduce({ lang, itemId, source, snapshot?, now? })`                                                                        | `item.introduced`                                                                                                                                                                                                                                                                                   |
| `setActiveLang`, `setReason`, `setInterests`, `setWeeklyGoalDays`, `setA11y(current, change)`, `setStartedLevel(lang, level)` | `profile.set`                                                                                                                                                                                                                                                                                       |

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
relaxed in this order: time fit, the language cap, variety. With no model only `review`,
`script`, `perception`, `shadow`, `speedread` and `checkpoint` are served, and language-focused
and fluency work are balanced against each other (language ≤ 60 %).

## Tests

```
pnpm exec vitest run src/engine
pnpm exec tsc --noEmit -p tsconfig.json 2>&1 | grep src/engine
```

`simulation.test.ts` runs seeded 30-day learners in five languages and checks the product rules
as outcomes. `testkit.ts` has the fake content and the simulated learner.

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
