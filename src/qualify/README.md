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
- **Size:** about 22 items and 25 model calls per language; on a cloud model roughly 6 000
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
| `regrade(lang, items, tools)` | Re-apply the current scoring to stored replies and metrics (no model calls) — how earlier result files are brought up to date when a scorer changes. |
| `createCanvasRenderer()` | Browser text → PNG data URL for the vision section. |
| `ExamCancelled`, `EXAM_VERSION`, `SECTIONS`, types | |

`src/qualify/testing.ts` has a synthetic pack and an "oracle" model that answers from the
answer key (`createFixture`, `createOracle`) for tests elsewhere.

## What is tested, and how it is scored

Everything is scored in code against the vetted packs; no model grades another model.

| Section | Items (quick / full) | What it asks | Scoring |
| --- | --- | --- | --- |
| `structure` | 2 / 3 + every structured call below | The tutor's real task-opening, goal-judge and question schemas through `generateObject`'s own ladder | Valid object = 1. The judge item also checks the goal steps against a transcript whose answer is known. With a request meter, first-try rate is reported too. |
| `grammar` | 5–6 / 32 | Cloze drills from `grammar.json`, A1 → B2, each shown under its grammar point's title with its English meaning. The model writes the whole sentence with the gap filled (small models do this far more reliably than isolating the word) | `LanguageTools.compare` on what was put in the gap: 1 exact or an accepted spelling variant, 0.75 accent/nukta slip, else 0. A bare answer is accepted too; multi-word and elided answers work. |
| `correction` | 2 + 2 / 16 + 8 | A `commonErrors` wrong sentence to fix, and correct pack sentences under the same instruction | Fix: 1 the pack's wording · 0.75 another wording nearer to it than the error was · 0.5 changed (noticed; fix unverified) · 0 unchanged. Correct sentence: 1 only if returned unchanged. |
| `vocabulary` | 4 / 32 | Four-option multiple choice from the lexicon, four frequency bands, both directions | Exact. Distractors share the band and part of speech and no gloss with the answer. |
| `script` (zh hi bn ar) | 1–2 / 3–9 + every generated text | **Purity:** every text the exam generates (free writing, stories, role-play replies, openings) is checked for Latin letters, neighbouring scripts, Traditional characters and Persian/Assamese letters. **Skills:** hi/bn/ar: a pack sentence given in Latin letters back into the script; zh: pinyin for pack words; ar: one sentence in MSA and in Egyptian | Section score = ½ purity (share of texts that are clean) + ½ skills (match with the pack; variety marker words). The hard gate is on purity alone. |
| `constraint` | 1 / 4 | The tutor's real text prompt: a story from the N most frequent words (A1: 200, A2: 300) plus 2–3 new nouns | Tokenised with `LanguageTools`; share of known running words. ≥ 95 % within the tutor's one real repair = 1; partial credit down to 75 %. Scaled down for a text under 60 % of the length asked for, and × 0.6 if none of the new words is used (staying inside a word list is easy if you write one line). |
| `conduct` | 1 / 3 role-plays × 3 turns | The tutor's real system and turn prompts. Turn 1 has a learner slip; turn 2 asks, in English, to be told a word; turn 3 is one word | Per turn: in the language, no English, no teaching or bracketed translation, within the stated word budget, the word not handed over (turn 2), any price or time stated is one of the character's facts — and 0 for a turn that repeats what the character already said. |
| `debrief` | 1 + 1 / 4 + 2 | The tutor's real analysis prompt over a transcript with two planted `commonErrors` and one correct line; and over an all-correct transcript | Planted: 80 % recall (found and moved towards the pack's fix) + 20 % for inventing nothing. Clean: 1 only for an empty list. |
| `speed` | 1 / 2 | The streamed free-writing item | Time to first text, words per second, chunks per second. Reported; never moves the verdict. |
| `vision` | 1 / 3 | A pack sentence drawn as an image, read with the real camera prompt | Match with the sentence. Reported; never moves the verdict. |

Verdicts (`verdict.ts`, `THRESHOLDS`): a weighted mean of the quality sections with hard gates.

| | Overall | Gates |
| --- | --- | --- |
| `good` | ≥ 0.86 | structure ≥ 0.9 · script purity ≥ 0.85 · grammar ≥ 0.8 · conduct ≥ 0.6 |
| `marginal` | ≥ 0.74 | structure ≥ 0.7 · script purity ≥ 0.6 · grammar ≥ 0.65 |
| `poor` | anything else | |

Weights: grammar 0.30 · correction 0.15 · debrief 0.15 · conduct 0.15 · constraint 0.10 ·
vocabulary 0.05 · structure 0.05 · script 0.05 (a section that was not sat is left out and the
rest re-normalised). Speed and vision are reported and never move the verdict.

These were calibrated on the ladder in `docs/models` against a reading of each model's own
texts — that page records how, and where the exam and the reading still disagree.

**A quick-check verdict is provisional.** With five or six grammar drills, one drill is 17–20
points of the section that carries the most weight; a model near a boundary can land on either
side. The connect screen should present a quick "good" as "passed the quick check" and point
to the published table, which is built from the full exam.

## Things to know

- **The paper is seeded.** The same exam version, language, size and seed always select the
  same items, so two models (or two devices) answer the same questions. The default seed is
  the exam version. If the content packs change, the paper changes: the runner records a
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
- Bump `EXAM_VERSION` when items, exam prompts, scoring or thresholds change.

## Tests

`pnpm exec vitest run src/qualify` — scoring of every section, verdict rules, seeding,
cancellation and resume, failure handling, with scripted models only (no network).
