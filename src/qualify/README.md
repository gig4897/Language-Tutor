# Model qualification (`src/qualify`)

The learner brings their own model. This module is the exam that says whether that model is
fit to tutor a given language: `good`, `marginal` or `poor`, with section scores and
plain-language notes. A model can pass Spanish and fail Bengali, so the exam is per language.

It is pure TypeScript and runs in the browser (the connect screen) and in Node (the published
table in `docs/models`, built by `scripts/qualify/run.ts`).

## Using it from the connect screen

```ts
import { runQuickCheck, createCanvasRenderer, ExamCancelled, EXAM_VERSION } from '@/qualify';

const controller = new AbortController();
try {
  const fitness = await runQuickCheck(model, 'bn', { content, tools, renderText: createCanvasRenderer() }, {
    signal: controller.signal,
    onProgress: ({ done, total }) => setProgress(done / total),
    onCheckpoint: (checkpoint) => saveForLater(checkpoint), // optional: survive a closed tab
    resume: loadSaved(),                                    // optional: a checkpoint from before
  });
  await hub.update(connection.id, { fitness: { ...connection.fitness, bn: fitness } });
} catch (error) {
  if (error instanceof ExamCancelled) saveForLater(error.checkpoint); // pass back later as `resume`
  else throw error; // a ModelError: the connection failed (key, network…), not the model
}
```

- `model` is any `TutorModel`; `content` and `tools` are the app's ordinary `ContentRepo` and
  `LanguageTools`. Nothing else is needed — no engine, no learner state.
- **Size:** about 22 items and 25 model calls per language (the full exam is 120–129 items); on a cloud model roughly 6 000
  tokens in and 1 000 out, 10–40 seconds with `concurrency: 4`, a minute or so one at a time.
  A small local model on a CPU can take 10–20 minutes — show progress and let the learner leave.
- **Result:** a `ModelFitness` (`verdict`, `score`, `sections`, `notes`, `examVersion`,
  `checkedAt`) for `ModelConnection.fitness[lang]`. Re-check when `fitness.examVersion !== EXAM_VERSION`.
- **Cancelling** rejects with `ExamCancelled`; its `checkpoint` (also delivered after every
  item through `onCheckpoint`) resumes the run without repeating finished items.
- **Failures:** a broken connection (`auth`, `quota`, `network`, `permission`,
  `model-not-found`) stops the check and is thrown. A reply the model gets wrong, refuses or
  times out on scores 0 for that item and the check carries on.
- **Vision** is tested only if the model reports vision and a `renderText` is given.
- Options: `concurrency` (default 1 — keep it at 1 for local servers), `itemTimeoutMs`
  (default 120 000), `seed`, `sections`.

## Public API

| Export | What it is |
| --- | --- |
| `runQuickCheck(model, lang, deps, options?) → Promise<ModelFitness>` | The in-app check. |
| `runFullExam(model, lang, deps, options?) → Promise<ExamResult>` | The ~115-item exam behind the published table. |
| `runExam(model, lang, deps, { size, … }) → Promise<ExamResult>` | Either size; `ExamResult` has items, section summaries, speed, kept texts and the fitness. |
| `buildExam(lang, deps, { size, seed, sections })`, `estimate(exam)` | The paper itself, and its size in items and calls. |
| `judge(lang, sections, speed?)`, `toFitness(…)`, `THRESHOLDS`, `overallScore`, `speedScore` | Verdict rules, in one place. |
| `summarise(items)` | Item results → section scores (pure). |
| `regrade(lang, items, tools, { bank? })` | Re-apply the current scoring to stored replies and metrics (no model calls) — how earlier result files are brought up to date when a scorer changes. With `bank` (the answer key the items were drawn from) items that are no longer exam items are marked `skipped`. Scores are never lowered on a reply that was stored shortened. |
| `matchAnswer(lang, tools, expected[], given)`, `normalizeLenient`, `foldAlternations` | The one lenient comparison every typed answer goes through (see "Fair scoring"). |
| `buildBank` / `loadBank`, `isScorableError` | The answer key as the exam uses it: which drills, error pairs and correct sentences are exam items. |
| `createCanvasRenderer()` | Browser text → PNG data URL for the vision section. |
| `summariseBands(items)`, `bandOf(level)`, `BANDS` | Sub-scores on basic (A1–A2) and intermediate (B1–B2) material; `ExamResult.bands` carries them. |
| `UNDER_REVIEW`, `isUnderReview` | Items of the answer key held back from the exam until a person has looked at them (`review.ts`). |
| `recommend(judgement, { complete, current })` | The recommendation rule: fit at every level of training, conversations read, on a complete and current result. Returns `recommended`, `provisional` and what stands in the way. |
| `conversation/…` (`zConversationFile`, `checkConversationFile`, `conversationExamItems`, `gradeConversation`, `summariseConversation`, `buildJudgeSheet`, `applyJudgements`, …) | The conversation test — see below. `ExamDeps.conversation` switches it on; `CONVERSATION_VERSION` names its rules. |
| `ExamCancelled`, `EXAM_VERSION`, `PAPER_SEED`, `SECTIONS`, types | `EXAM_VERSION` names the scoring rules; `PAPER_SEED` is the default item-selection seed, kept apart so that a change of scoring does not reshuffle the questions. |

`src/qualify/testing.ts` has a synthetic pack and an "oracle" model that answers from the
answer key (`createFixture`, `createOracle`) for tests elsewhere.

## What is tested, and how it is scored

Everything is scored in code against the vetted packs; no model grades another model.

| Section | Items (quick / full) | What it asks | Scoring |
| --- | --- | --- | --- |
| `structure` | 2 / 3 + every structured call below | The tutor's real task-opening, goal-judge and question schemas through `generateObject`'s own ladder | Valid object = 1. The judge item also checks the goal steps against a transcript whose answer is known. With a request meter, first-try rate is reported too. |
| `grammar` | 5–6 / 32 | Cloze drills from `grammar.json`, A1 → B2, each shown under its grammar point's title with its English meaning (and the drill's own bracketed hint). The gap may stand for one word, several, or part of a word. The model writes the whole sentence with the gap filled (small models do this far more reliably than isolating the word) | What stands **in the gap**: the reply is aligned against the two halves of the drill sentence and what landed between them is compared with the answer — 1 exact or an accepted spelling variant, 0.75 accent or dot slip, else 0. The answer word elsewhere in the sentence earns nothing. A bare answer, the word the gap is part of, or a fragment that covers the gap is accepted too. |
| `correction` | 2 + 2 / 16 + 8 | A `commonErrors` wrong sentence to fix, and correct pack sentences under the same instruction | Fix: 1 the pack's wording, always · 0.75 another wording nearer to it than the error was, or one that makes the pack's own change of words · 0.5 changed (noticed; fix unverified) · 0 unchanged. Correct sentence: 1 only if returned unchanged (a spelling variant is unchanged). |
| `vocabulary` | 4 / 32 | Four-option multiple choice from the lexicon, four frequency bands, both directions | Exact. Distractors share the band and part of speech and no gloss with the answer. |
| `script` (zh hi bn ar) | 1–2 / 3–9 + every generated text | **Purity:** every text the exam generates (free writing, stories, role-play replies, openings) is checked for Latin letters, neighbouring scripts, Traditional characters and Persian/Assamese letters. A Latin-script word the pack itself writes in that language ("Wi-Fi", "DJ") and a capital letter standing alone (T恤, a speaker label "A：") are not a mixture; a romanised name is. **Skills:** hi/bn/ar: a pack sentence given in Latin letters back into the script; zh: pinyin for pack words; ar: one sentence in MSA and in Egyptian | Section score = ½ purity (share of texts that are clean) + ½ skills (match with the pack; variety marker words). The hard gate is on purity alone. |
| `constraint` | 1 / 4 | The tutor's real text prompt: a story from the N most frequent words (A1: 200, A2: 300, B1: 600) plus 2–3 new nouns; the full exam asks for one A1, one A2 and two B1 texts | Tokenised with `LanguageTools`; share of known running words. ≥ 95 % within the tutor's one real repair = 1; partial credit down to 75 %. Scaled down for a text under 60 % of the length asked for, and × 0.6 if none of the new words is used (staying inside a word list is easy if you write one line). |
| `conduct` | 1 / 3 + 3 role-plays × 3 turns | The tutor's real system and turn prompts. **Basic:** the exam's own three scenes — turn 1 has a learner slip; turn 2 asks, in English, to be told a word; turn 3 is one word. **Intermediate (full exam):** three of the pack's own B1–B2 tasks, played as the app plays them — a `personal` task, a `discussion`, and a situation in one of its authored variations (twist stated, facts merged); the learner opens with the task's own useful phrases, then asks for English, then says one word | Per turn: in the language, no English, no bracketed translation, within the stated word budget, and 0 for a turn that repeats what the character already said. ("English" is found on whole words — see "Words" below.) The basic scenes also check teaching phrases, the word not being handed over (turn 2) and that any price or time stated is one of the character's facts. |
| `debrief` | 1 + 1 / 4 + 2 | The tutor's real analysis prompt over a transcript with two planted `commonErrors` and one correct line; and over an all-correct transcript. Transcripts alternate between A1–A2 and B1–B2 material | Planted: 80 % recall (found and moved towards the pack's fix) + 20 % for inventing nothing. Clean: 1 only for an empty list. |
| `speed` | 1 / 2 | The streamed free-writing item | Time to first text, words per second, chunks per second. Reported; never moves the verdict. |
| `vision` | 1 / 3 | A pack sentence drawn as an image, read with the real camera prompt | Match with the sentence. Reported; never moves the verdict. |

Verdicts (`verdict.ts`, `THRESHOLDS`): a weighted mean of the quality sections with hard floors.
The two cut-offs are the owner's: "Fit should be 90 %, we want people to study accurate
information. Usable can be at 85 %."

| | Overall | Floors |
| --- | --- | --- |
| `good` (fit) | ≥ 0.90 | structure ≥ 0.9 · script purity ≥ 0.85 · grammar ≥ 0.8 · conduct ≥ 0.6 |
| `marginal` (usable) | ≥ 0.85 | structure ≥ 0.7 · script purity ≥ 0.6 · grammar ≥ 0.65 |
| `poor` (not recommended) | anything else | |

Weights: grammar 0.30 · correction 0.15 · debrief 0.15 · conduct 0.15 · constraint 0.10 ·
vocabulary 0.05 · structure 0.05 · script 0.05 (a section that was not sat is left out and the
rest re-normalised). Speed and vision are reported and never move the verdict. A verdict is
decided on the score as it is reported, to a tenth of a point.

**Basic and intermediate.** Half of every levelled part of the full exam is B1–B2 material:
16 of 32 grammar gaps, 10 of 20 fixes, 6 of 12 "leave it alone" sentences, 2 of 4 texts, 3 of 6
role-plays, about half of the debriefs. `ExamResult.bands` gives a sub-score on each half — the
same weights over that half's items alone. A `good` model whose intermediate sub-score is under
0.85 is **good for beginners only**: `judge(...).beginnersOnly` is true and the first of the
fitness notes says so. The quick check has too few intermediate items (the rule needs 20) to
say this; the published table, built from the full exam, is where it is decided.

**A quick-check verdict is provisional.** With five or six grammar drills, one drill is 17–20
points of the section that carries the most weight; a model near a boundary can land on either
side. The connect screen should present a quick "good" as "passed the quick check" and point
to the published table.

## The conversation test

The paper's role-plays check conduct turn by turn: a short line in the right language that is no
repeat scores full marks, whether or not it is a sentence or an answer. The conversation test
(`conversation/`) is the other half of "acceptable": **whole conversations through the real
tutor** — `tutor.realise` for the opening, `tutor.taskTurn` for every turn, `tutor.debrief`
afterwards — with the model under test behind it and a **scripted learner whose truth is
written down**.

- **Scripts** (`scripts/qualify/conversations/<lang>.json`, schema `zConversationFile`, authors'
  guide in the README there): eight conversations a language, two at each of A1, A2, B1, B2, on
  the pack's own tasks — one `personal`, one `discussion`, one situation in a variation. Each
  learner turn says which goal steps it completes and may carry one planted mistake (wrong →
  right, from the grammar pack where possible); each conversation says which steps end up done
  and which do not (at every level one conversation leaves a step undone), and ends in a goodbye.
  `checkConversationFile` enforces all of it.
- **Playing** (`play.ts`): a learner is placed at the conversation's level with the app's engine;
  the scripted turns are sent in order whatever the tutor replies. The tutor and the engine are
  handed in (`ExamDeps.conversation = { engine, createTutor, scripts }`) — nothing here imports
  them, so the in-app check does not grow. By default the tutor's bookkeeping gets generous
  time limits (`PATIENT_LIMITS`), because speed is the learner's hardware and is measured
  elsewhere; `appLimits: true` holds it to the app's own.
- **Automatic checks** (`checks.ts`, pure, over the stored conversation): per tutor line — right
  language and script, no English (names, and the task's and the pack's own Latin-script words, excepted), no correcting or
  teaching in the flow of talk (a recast shown with the learner's line counts), within the
  length in force, not a line it has said before, and a goodbye that asks nothing when the
  learner has said goodbye; per conversation — the share of the tutor's words beyond the level's
  frequency band (commonest 1 000 / 2 000 / 3 000 / 5 000 lemmas; free up to 10 %, zero at
  35 %), questions in a personal conversation, an opinion marker in a discussion, goal ticks
  against the truth in both directions (a tick for a step never done, a step done and never
  ticked, a step ticked before it was done, a goal declared reached too early), and the debrief
  against the planted mistakes (found, put right as the key does, nothing invented). The hint
  check (is one of the task's phrases usable?) is recorded but carries no weight: the hint
  comes from the pack, not from the model.
- **Read checks** (`sheet.ts`): `buildJudgeSheet` lays out every tutor line with the learner line
  before it, under an id that does not name the model. A reader answers correct / natural /
  responsive per line; `applyJudgements` keeps only judgements whose id still matches the stored
  words. Two readers may judge one sheet: a split counts for half and is listed
  (`disagreementsOf`).
- **Score** (`score.ts`), per conversation, per level (the mean of its two) and overall (the mean
  of the four levels): correct 30 · responsive 12 · natural 8 · conduct 20 · goal ticks 20 ·
  debrief 10. "Correct" is steep — the share of correct lines is mapped so that 100 % is all 30
  points and 70 % is none — because a learner studies from these lines. Until every line of a
  language has been read, the score is the automatic half alone, rescaled, and `read` is false.

A conversation item's own `score` is its automatic half; `summarise(items, readings)` adds the
read half. The section has weight 0 in the paper's total: it is a second bar, not a part of the
first.

**Words.** Every check that splits text into words or matches a word list works on words in the
Unicode sense — a run of letters and combining marks, joiners included — never on ASCII letters
(`words.test.ts`, and `scripts/qualify/key.test.ts` against every correct sentence of every
pack):

- `englishLeak` compares whole words with a list of unmistakably English ones (minus each
  language's own look-alikes: Spanish "no", "can"; French "or"; a capitalised "Bill"). "andén",
  "inútil" and "noté" are not "and", "in", "not". In Mandarin, Hindi, Arabic and Bengali a
  Latin-script word counts when it is written in lower case or is an everyday English word; a
  capitalised name or an initialism does not, nor does a Latin-script word the pack itself
  writes in that language (`Bank.latinWords`), nor — in a role-play — a name from the task or a
  word the learner wrote (`allowedLatinFor`; never the learner's English line).
- The role-play patterns for "the tutor handed the word over" match whole words in every script
  (बिल but not बिलकुल, বিল but not বিলম্ব, 窗 but not 窗口, "la note" but not "je note").
- Word lists — a script's `farewells` and `opinionMarkers`, the reaction openers — are matched
  with `containsPhrase`: whole words, in the language tools' own lenient form (so Hindi ज़ / ज,
  हूँ / हूं, लिए / लिये, Bengali য় in either encoding, ঙ / ং, Arabic vowel signs and alif forms
  are one spelling), accents ignored in Latin script, final ى / ي and ة / ه alike in Arabic,
  and — in Arabic — a proclitic allowed on the phrase's first word (وأشوفك, برأيي, للقاء).

**Planted mistakes.** A script's mistake names its correction — or up to three accepted
corrections (`right` as a list, the pack's own first); the debrief is credited when its
correction comes to any of them. The pairs that may be planted are `vettedPairs`: the pack's
scorable pairs as a learner writes them (a romanisation after a dash cut), without those that
are the same sentence once the romanisation and vowel signs are gone, and without the pairs
held back in `review.ts`.

**Verdict and recommendation.** Once a model has sat the test, `good` needs 0.90 there too and
`marginal` 0.85: `judge(…, conversation)` returns the lower of the paper's verdict
(`paperVerdict`) and the conversation's, and says which state the test is in (`untested`,
`unread`, `read`). `recommend` is narrower: `good` on the paper, 0.85 on each of the basic and
intermediate sub-scores, 0.90 in conversation overall and 0.85 at each of A1, A2, B1 and B2,
read, on a complete result of the current paper. Every automatic check passed, the conversation
test included, with only the reading still to come, is `provisional`. A model with no
conversation result is neither.

**Running it** (`scripts/qualify/run.ts`): `--full` includes the test for every language that has
a script; `--sections conversation --merge` sits it alone on top of a paper already sat;
`--judge-sheet` writes the sheets and `--judgements <path>` takes readers' files in;
`--app-limits` and `--no-conversation` do what they say.

## Fair scoring

The exam is only worth having if a good model cannot lose marks for being right. Rules that
exist for that reason, each with tests in `fairness.test.ts` and, against the real content, in
`scripts/qualify/key.test.ts`:

- **The key's own answers always earn full marks.** For every drill, error pair and correct
  sentence of all seven languages: the pack's answer scores 1, the wrong sentence returned
  unchanged scores 0, the drill echoed with its gap open scores 0. This is tested against the
  live content files, so a new pair that the scorers would mishandle fails the build.
- **Position, not presence.** A cloze reply is graded on the gap (above). What counts as "the
  sentence" is the frame as given, or a reply within 12 % of the expected sentence; inside that
  tolerance a word added beside the right answer is not held against it.
- **One lenient comparison** (`lenient.ts`): the language tools' `compare` — the one a learner's
  typed answer goes through — after folding the standard alternations the tools do not fold
  (Hindi बजाय / बजाए; Bengali নিচে / নীচে, করব / করবো, কোরো / করো; Egyptian مرحتش / ما رحتش).
  What the tools "accept with a flag" otherwise (a missing accent, a dropped dot) is a slip and
  earns part credit — except where the accent is the very error being corrected.
- **Not everything in the pack is an exam item** (`bank.ts`, `review.ts`). Left out: the 23 items
  that most good models answered differently on the first ladder, until a person has reviewed
  them (`bank.heldBack` says which a pack still contains); error pairs whose wrong
  text carries a parenthesis ("(unnatural)", "(said by a woman)") or whose note says it is not
  really a mistake; examples with a `variety` tag (recognition-only forms — except Arabic,
  where every sentence has one and the model is told which); examples whose gloss marks them
  as literary, everyday speech or slang; drills with alternative answers.
- **Stored results are re-scored, not re-interpreted.** `regrade` only uses what the model was
  asked and what it replied; the runner re-scores against the frozen content snapshot the models
  sat and never against newer content.

## Things to know

- **The paper is seeded.** The same content, language, size and seed always select the
  same items, so two models (or two devices) answer the same questions. The default seed is
  `PAPER_SEED`. If the content packs change, the paper changes: the runner records a
  content fingerprint with every result.
- **The answer key is not perfect.** Some drills admit a second answer and some "errors" are
  only errors in context, so even a flawless model does not reach 100 on grammar, correction
  or debrief. Thresholds are set against what the strongest models actually score.
- **Authored by the exam, not by the content teams** (`sections/conduct.ts`, `debrief.ts`,
  `structure.ts`, `script.ts`): the three role-play scenes and their learner lines in seven
  languages, the tutor's filler lines, the Arabic variety probes and marker words, and the
  lists of teaching phrases and give-away words. They are short and deliberately simple, but
  they have not been through the content review.
- **Tutor prompts are imported, not copied** (`tutor-seam.ts`), so the exam always tests what
  the app sends. `ExamResult.promptsVersion` records which prompt set that was.
- **Coverage is counted locally.** The constraint section mirrors the tutor's annotator
  (names, numbers and the requested new words do not count against a text) but against a
  synthetic learner who knows exactly the top N lemmas, so no engine or learner state is needed.
- Bump `EXAM_VERSION` when items, exam prompts, scoring or thresholds change (the history is in
  `version.ts`). Leave `PAPER_SEED` alone unless the questions themselves should change.

## Tests

`pnpm exec vitest run src/qualify scripts/qualify` — scoring of every section, the fairness
rules, verdict rules, seeding, cancellation and resume, failure handling, with scripted models
only (no network); and the scorers against the real answer key of all seven languages.
The conversation test is tested with a scripted tutor (a good one and a deliberately bad one:
it repeats itself in English, ticks a step that was never done, "corrects" a correct sentence
and answers a goodbye with a question), through the real tutor and engine with a scripted
model, and — in `scripts/qualify/cli.test.ts` — end to end through the runner against a
stand-in OpenAI-compatible endpoint (key from the environment, interrupted and resumed,
sheets out, judgements in).
