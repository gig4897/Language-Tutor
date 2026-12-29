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
  `bootstrap`, `startedLevel`, `checkpoints` (old logs only), `timeZone`, `asOf`, and two things
  worth showing:
  - `lexical` — `{ held, words, lapsed, tracked, outside, gain }`: what the learner can
    demonstrably recall. `held` is in word-equivalents (a letter or a sound contrast counts
    half), `words` the words among them, `lapsed` those held once and failed since, `outside`
    the vocabulary credited outside our records, `gain` what the held items add to each skill;
  - `vocabulary` — the level of that outside vocabulary (see pKnown).
- each item also carries `held` / `everHeld` (see "Recall is scored as state").

The optional contract fields are filled in too: `strands.target` (the targets in force) and
`canDo` (tasks whose goal was met, with the first date).

All of it is plain data. Every function also accepts a bare `LearnerState` and falls back sensibly.

## Files

| File                                                                                           | Responsibility                                                                 |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `params.ts`                                                                                    | All tunables.                                                                  |
| `reduce.ts`                                                                                    | Replay: order, de-duplicate, fold events into state.                           |
| `memory.ts`                                                                                    | FSRS-6 (via `ts-fsrs/models/fsrs-6`): stability, retrievability, intervals.    |
| `vocabulary.ts`                                                                                | Vocabulary ↔ level, word knowledge against frequency rank, the held-items record. |
| `ability.ts`                                                                                   | The Elo/IRT ability model, production grades, headline, cross-skill reporting. |
| `fluency.ts`                                                                                   | Daily history (measured and carried days), band, peak, vocabulary estimate, hours-to-next. |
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
- in logs from before set exams were dropped, **checkpoint** yes/no answers on words the
  learner had not studied here.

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

**Abilities.** Four skills on the CEFR scale (1.0 = A1 achieved). A skill's level is the sum of
two things: what its **answers** say (a stream estimate `(θ, σ, n)`) and what the items the
learner can **recall** add (`lexical.gain`, below). `state.abilities` is that sum, as reported.

| Source                            | Event                                     | How it is read                                                                                                         |
| --------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Comprehension answers             | `ability.evidence` origin `comprehension` | Elo step with a 0.3 guessing floor, weight 0.5                                                                         |
| Task goal met / missed            | origin `task`                             | weight 0.5 (productive skill), 0.25 (receptive)                                                                        |
| Rubric-graded production          | `production.scored`                       | Kalman pull towards the level; weighted by grader agreement and length; bounded by what the sample can objectively show (below) |
| Recall of items                   | `item.review`                             | not a stream: moves `lexical.gain` when an item becomes held or lapses (below)                                         |
| Placement                         | origin `placement`                        | identical "half right at level b" anchors; σ floored at 0.5; not counted in `n`; a STARTING estimate, not a measurement |
| Old logs                          | origin `checkpoint`                       | ordinary evidence, weight as written                                                                                   |
| Old logs                          | origin `review`                           | ignored                                                                                                                |

The step is `P = logistic(1.7 (level − b))`, `θ += K(σ) · w · (score − P)` with `K = 1.7 σ'²` and
`1/σ'² = 1/σ² + w · 1.7² · P(1 − P)`, where `level = θ + gain`: evidence is read against the
level **as it is reported** — never against a prediction of what time away may have cost.
Answering as that level predicts changes nothing; answering worse lowers it at once.

Two things make a wrong estimate correct itself quickly, both driven by events, never by "now":

- σ widens with the days between a skill's scored events (`SIGMA_DRIFT_PER_DAY`), so the first
  answers after a long gap move the estimate about twice as far as in steady study;
- a run of answers that surprise the estimate in one direction widens σ again (`STREAK_*`, a
  CUSUM of the standardised residual). Measured in `measured.test.ts`: a learner who claims B1
  and answers like A1 is within half a level after 26 scored answers (day 3); one who claims
  nothing and answers like B1 after 67 (day 5). Without it: 60, and not within twelve days.

A skill with far less evidence than its sibling (listening ↔ reading, speaking ↔ writing) is
_reported_ as borrowing from it, 0.2 lower and less sure, so learners without a microphone or
audio still get a meaningful score; evidence itself is never shared.

**A graded sample moves the estimate no further than its own measures support.** Upwards, the
rubric level is cut to the sample's ceiling: `1 + log2(tokens / 5)` levels for its length, and
less at a high error rate. Downwards, a sample graded above what its LENGTH can show says only
"at least that much": for a learner who already stands there it is ignored, so a brief answer
never costs a learner anything (many errors still do: they are evidence). The first
conversation of a learner we know nothing about is the largest move there is — σ = 1, so a
19-token sample graded 2.4 at 0.54 agreement has a Kalman gain of 0.29: +0.69, held to +0.4 by
`MAX_THETA_STEP`, with the band still 0–95 afterwards.

**Recall is scored as state.** A review outcome is not an IRT observation: the scheduler holds
success near 90 % whatever the level, and reading outcomes against "ability minus difficulty"
made the score drift to the difficulty of the words under review (measured: writing 3.2 for a
simulated learner at 1.5). So reviews are not a stream of evidence. What is scored is which
items the learner **holds**:

- a recall attempt is a **retention test** when it comes at least 8 hours after the learner
  last met the item (`RETENTION_TEST_GAP_MS`), on a recall prompt, and is either unassisted or
  failed. Anything sooner is practice and changes nothing; a hinted success says nothing;
- a passed test makes the item **held** — once: passing it again, daily or for years, adds
  nothing. A failed test on a held item makes it **lapsed** until it is passed again;
- an answer the learner judged themself (`selfChecked`: "I had it", "Matches", "I said it")
  cannot make an item held for the first time — only a checked answer (typed and compared,
  spoken and recognised, chosen among options) adds to the score. For an item a checked
  answer has already made held, the learner's own verdict does count: "Not yet" makes it
  lapse, and "I had it" wins a lapsed one back. Memory and scheduling follow it either way;
- each change moves `lexical.gain` of the item's skills by `level(N after) − level(N before)`,
  through the shared vocabulary → level mapping, with `N` = outside vocabulary + held. A word,
  chunk, slang item or grammar point is one word for all four skills; a script unit half a
  word for reading and writing; a sound contrast half a word for listening. A lapse takes away
  exactly what holding added, and re-passing restores it exactly. Rare words are worth no more
  than common ones. The learner's own logged errors (`chunk:…:err-…`) are practice, not items;
- a retention test also narrows σ of the skill it was taken in (down to 0.35 at most), and
  marks the day as measured. It never counts towards `n`.

It cannot be farmed (each item counts once; cramming and hints count for nothing) and it does
not double count: because answers are read against `θ + gain`, held words that the learner
cannot use are paid back by their answers, and answers the held words already explain add nothing.

Alternatives weighed and dropped: IRT evidence from review outcomes (drift, above; 10 % of
scheduled reviews fail by design, which would pull every learner down); a recent recall rate
applied to all tracked words (that extrapolates to words nobody tested — an assumption, which
is what this design removes); only a deficit from failed words (gives a learner with no model no
upward evidence for speaking and writing); a maximum-likelihood vocabulary size from pass/fail
by rank (studied words are not a sample of the frequency list).

**Fluency.** Headline = `100 × (0.30 L + 0.30 S + 0.20 R + 0.20 W)` of the reported levels,
0–600. `history` has a point for **every calendar day** from the first day to today, each with
that day's `studyMs` and `measured`:

- `measured: true` — the learner was scored that day (an answer, a retention test, a
  conversation, graded production). The point is the headline as it stood at the end of it.
  There is no smoothing.
- `measured: false` — nothing scored them. The point repeats the day before, to the last
  digit. Only the band (± 1.28 standard errors) is wider, by the days since each skill was last
  scored: not having measured is a reason to be less sure, never a loss.

`score` is the last point; `lastMeasuredAt` when the learner was last scored; `lastStudiedAt`
when they last studied; `peak` the highest point so far. A placement is a starting estimate:
its days are not `measured` and it sets no `lastMeasuredAt`.

**The rule, tested as a property** (`measured.test.ts`): for any event log, the score, each
skill's θ, `peak`, the level, the vocabulary estimate and every history value are identical
whether `now` is one hour or 400 days after the last event. FSRS still schedules by the clock,
and `pKnown` / `isKnown` / coverage still use predicted memory to choose material — selection
may look at the calendar, the score may not. A learner coming back after a week or more gets
what is overdue first (`RETURN_AFTER_MS`), which is how a setback gets measured promptly.

Six weeks away, in the test scenario (60 days of study first): 166.5 before (band 150–183);
166.5 on every day away (band 143–190 by the end); 161.7 after a first sitting back in which
24 of 40 overdue words were failed; a week later 163.6 if the learner answers as before, 139.1
if they answer half a level worse.

**What each activity scores.**

| Kind                | With a model                                                                     | Without                                             | Skills                                              |
| ------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------- |
| `review`            | retention tests on each item                                                     | the same                                            | all four through held words; σ of the prompt's skill |
| `script`            | retention tests on each symbol                                                   | the same                                            | reading, writing                                    |
| `perception`        | one retention test per contrast per drill                                        | the same                                            | listening                                           |
| `story`             | answers to its questions; words read without a lookup (outside vocabulary)       | the same, on one or two meaning questions           | reading, or listening when heard                    |
| `culture`           | answers to its questions                                                         | none at the time; its key terms when recalled later | reading / listening; then as `review`               |
| `speedread`         | the answer to its quick check (the speed itself is never scored)                 | the same                                            | reading                                             |
| `task`              | graded production; the goal met or missed, unassisted                            | not planned                                         | speaking or writing; the receptive skill used       |
| `retell`            | the first telling, graded, if it was heard or typed and the text was not in view | not planned                                         | speaking, or writing if typed                       |
| `feedback`          | none at the time (same sitting); its grammar points when recalled later          | not planned                                         | as `review`                                         |
| `shadow`            | none: rehearsal with the sentence in view                                        | the same                                            | —                                                   |
| `checkpoint`        | never planned                                                                    | never planned                                       | —                                                   |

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
| `fluencyFinished({ plan, state, sentences, lookedUp?, mode?, production?, ms, completed, coverage?, now? })`                  | encounters, `activity.completed` (for `retell` and `shadow`); for a `retell` with a graded `production` of enough length, `production.scored`                                                                                                                                                                                                                                                                                     |
| `taskFinished({ plan, state, task, debrief?, skill, measures?, tutorTokens, learnerTokens, ms, completed, assisted?, now? })` | per error (≤ 3): `item.introduced` source `error` if new, `error.logged`; `production.scored`; two `ability.evidence` origin `task` if completed; `activity.completed`                                                                                                                                                                                                                                                            |
| `feedbackRetry({ state, error, move, correct, close?, ms, assisted?, skill?, activityId?, now? })`                            | `item.review` on the error's item; `move: 'model'` is assisted                                                                                                                                                                                                                                                                                                                                                                    |
| `activityFinished({ plan, ms, completed, now? })`                                                                             | `activity.completed` — closes `review`, `script`, `feedback`                                                                                                                                                                                                                                                                                                                                                                      |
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
- `review` emits one `item.review` whatever the gap, rating or help: whether it was a retention
  test is decided when the log is folded, so it is the same on every device.
- Pass `production` to `fluencyFinished` only for a retell's FIRST telling, made without the
  text in view, and only when a model graded it (`confidence > 0`). Shadowing is never graded.
- A speed read's quick check is evidence like any other answer; its speed is not.
- Old `activity.completed` events of kind `checkpoint` are left out of the strand balance.
- **Always pass `lexicon` to `storyFinished`.** Without it a text that was read without lookups
  and understood says nothing about the words we had only assumed the learner knew.
- **Pass `assisted: true` to `taskFinished`** when the learner used a hint, the phrase list or a
  translation. Everything is recorded as usual, but reaching the goal is then not evidence of
  ability. It defaults to `false`, so leaving it out overstates a helped learner.
- Looking a word up never costs score. It marks that word unknown, queues it for practice and,
  if we had assumed it known, lowers what we assume about its neighbours.

## `nextActivity`

In order:

1. **Feedback** straight after a task that logged errors (rule 7).
2. Otherwise the **strand** furthest below its target share of the trailing 7 days (rule 1),
   then the kind within it.

There are no set exams: `checkpoint` is never planned, and nothing else in the stream is one.
A learner back after a week or more (`RETURN_AFTER_MS`) with reviews overdue gets those first,
before new script, sounds or texts ("Picking up again: 20 words due").

| Rule                                                              | Where                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1 Strand balance, 30 % cap (40 % fading out over the first ~10 h) | `strandScore`, `languageCapped`, `strandTargets`                                               |
| 2 Coverage bands                                                  | `constraints.coverage`                                                                         |
| 3 Context first                                                   | new items go into stories; into reviews only when there is no model                            |
| 5 Review load                                                     | `state.engine.retention`; new-item allowance shrinks with the backlog                          |
| 6 Task every sitting                                              | forced by the third activity, or when ≤ 9 minutes are left                                     |
| 7 Feedback                                                        | step 1                                                                                         |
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

**No model.** `review`, `script`, `perception`, `shadow`, `speedread` — and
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
covers feedback too. If it rules out everything that could run, it is ignored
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
`measured.test.ts` holds the fluency rules: the clock-independence property over random logs,
setbacks measured and not assumed, recall scored once and not farmable, old logs with
checkpoints, the placement-correction counts and the six-weeks-away scenario.
`testkit.ts` has the fake content and the simulated learner.

## Known gaps

- Day buckets (history, days this week) depend on the device's time zone, so two devices in
  different zones can draw the same day's point on different dates. Items, abilities and the
  score do not depend on it.
- The language cap is enforced when an activity is chosen. Because the window rolls, the share
  can still drift as old days leave it; a 2-point margin absorbs this in every simulated run,
  but it is not a mathematical guarantee.
- Item difficulty is the pack's rank-based `b`; it is not yet refined from pooled evidence.
- A learner who placed themselves high is assumed to read the script. There is no separate
  script placement.
- A "first exposure pre-test" (the learner already knows a word the first time it is shown)
  is not used as evidence.
- A learner can still talk a lapsed word back with "I had it" (a self-checked answer wins back
  what a checked one once earned). It cannot take them above where checked answers put them.
- A setback is measured only as fast as the learner is asked: one review holds about twelve
  items. After a long break, the first sitting therefore shows the words asked for and the
  answers given, not the whole of what may have gone.
- A word met in the days before a break and never recalled after a gap is not "held", so
  failing it on return costs nothing: it was never counted.
- For a learner who placed themselves, a held word that lies inside the vocabulary the
  placement already credits adds a little on top (about 0.05 of a level per 100 words at B1)
  until their answers correct it.
- A simulated learner with a FIXED true ability who keeps learning words is scored a little
  above that ability until answers pull the stream down; a real learner's ability rises with
  the words.
- The streak rule (`STREAK_*`) was tuned on simulated learners only.
- A word read without a lookup is taken as recognised. A learner who never taps unknown words
  will look fresher than they are until the next review or comprehension question says otherwise.
- The sub-A1 part of the vocabulary → level mapping (a straight line from 0 words to 500) is
  the engine's own; the shared mapping has no anchor there.
