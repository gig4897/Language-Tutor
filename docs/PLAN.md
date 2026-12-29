# Continuo — plan

_Working name; change it in `src/app/brand.ts`. Plan dated 2026-12-27._

A language-learning harness: an installable web app where **any LLM the learner chooses** acts as
the tutor, while the teaching method, scheduling and scoring are fixed by the app and grounded in
second-language-acquisition research.

## 1. Is this new?

Researched 2026-12-27 across ~40 commercial and open-source products.

| Part of the idea | Status |
| --- | --- |
| Open tutor that accepts any LLM | **Exists** (FreeLingo, Sotto, Sprigo, DeepGlottt, Lector) — all self-hosted or home-network |
| Spaced-repetition memory, login sync | Commodity |
| No chapters + an honest fluency score | **Unserved.** Open tutors are CEFR units with XP/streaks; chapterless apps show no score; Duolingo's score tracks course position |
| Camera + dictionary encounters feeding the learner model | **Unserved.** Camera object ID exists only as standalone vocabulary apps |
| Verified, dated slang + culture-checked imagery | **Unserved.** Google's slang experiment warns it may invent slang |
| All seven languages, incl. Hindi, Bengali, Arabic | **Unserved** as a set; Bengali is the clearest gap |
| Any-LLM **and** hosted cross-device login | **Unserved** |

**Verdict:** the combination is new. We lean on the five unserved rows.
Main risk: Google owns every component separately and could unify them (but never with model choice).

## 2. Decisions from the owner

- Languages: Mandarin, Hindi, Spanish, Arabic, French, Bengali, Portuguese (largest by total speakers after English). Learner's native language: English.
- **Own model only.** No built-in tutor and no operator key. Learners connect a cloud key, sign in with OpenRouter, or point at their own model server.
- **Local models are served, not embedded.** A learner running Ollama/LM Studio exposes it over HTTPS (Tailscale Serve or similar) and pastes the address; that works from a phone. No in-browser or on-phone inference.
- **Learners control their data; the project holds none.** There are no central accounts. To
  follow a learner between devices, the learner (or a household) runs one small self-hosted
  package — the app, the sync API and a pass-through to their own model — on their own machine,
  reached from a phone over Tailscale, exactly as their model is. Without a server the app still
  works fully, with data on the device and export / import / delete always available.
- **Goal:** open-source, self-hostable, state-of-the-art language learning built on real data and
  evidence-based method. Code licence: **AGPL-3.0**. Course content and generated packs:
  CC BY-SA 4.0. Images: per-file licences recorded in each manifest.
- **Fluency is measured, never assumed (owner decision).** The score moves only when the learner is scored while learning — never with time spent, never with time away, and not by set exams. A setback shows when the learner comes back and their answers are worse. The history shows every day.
- **Model qualification:** models are tested per language to find what meets minimum requirements.
- Public site: Cloudflare Workers (`wrangler.jsonc`), **app only** (static; no database, no accounts). Neon is not used. Its one
  moving part passes a learner's own Workers AI requests on with their own token, because
  Cloudflare's API refuses web pages; it holds no key and keeps nothing (`server/cloudflare.ts`).

## 3. The method: task-based Four Strands with spaced retrieval

Paul Nation's Four Strands set the time budget; the two meaning-focused strands are delivered as
communicative tasks with reactive focus on form; deliberate study runs on spaced retrieval (FSRS).
Each ingredient has meta-analytic support, and no single-ingredient method beats the blend.
"Input only, no speaking, no study" has no controlled evidence behind it. The equal four-way split
is Nation's design heuristic, not a tested finding.

"Learning style" in the brief is read as *teaching method*. Matching lessons to visual/auditory
"learning styles" is not supported by evidence and is not built.

### Product rules (each is testable)

1. **Strand balance.** Over a rolling 7 days each strand — meaning-focused input, meaning-focused output, language-focused learning, fluency — gets 25% ± 10 of active time. Language-focused never exceeds 30%, except the first ~10 hours (up to 40% for script and sounds).
2. **Input coverage.** Unglossed input text is 95–98% known running tokens, verified in code against the learner model before display. Fluency texts are 99–100% known.
3. **Context first.** A new item is met in context with audio, an English gloss and an image where one exists, then enters the scheduler. It counts as *known* only after ~10 spaced encounters including successful recall.
4. **Recall over recognition.** ≥ 70% of deliberate-study prompts require recall or production. No multiple-choice word banks after an item's second exposure.
5. **Scheduling.** FSRS, desired retention 0.90 (0.85 if reviews exceed 25% of session time). Reviews are sentence-embedded and interleaved.
6. **Output every session.** Each session has at least one task with a real-world goal. From A2 the tutor speaks at most 2× the learner's tokens within a task.
7. **Feedback policy.** Never interrupt a speaking task; at most one in-flow correction per turn and only if meaning is blocked. After the task: up to 3 errors, each prompted for self-repair if the form was seen before (else modelled), with a note of ≤ 2 sentences and a retry. Errors become scheduled items.
8. **Fluency strand.** ≥ 15–20% of time on fully known material under mild time pressure. No new language here.
9. **Perception before production.** High-variability perception drills on each language's hard contrasts, ~3–5 min per session for the first ~10 hours.
10. **Script.** Native script from session 1. Romanisation is a per-item fading scaffold: shown at first, on tap after ~5 exposures, gone at mastery (unless the learner turns on "always show" in accessibility).
11. **Model guardrails.** The tutor never hands over an answer or translation before the learner attempts. Grammar explanations come from the vetted grammar pack, not free generation.
12. **Motivation.** No hearts, loss-framed streaks, leagues or XP. Progress feedback is competence information only: fluency score, words known, can-do milestones, and a forgiving "days this week" goal.
13. **Real-world encounters count.** Anything looked up or captured with the camera enters the learner model and is recycled in later input.
14. **Vetted culture and slang.** The tutor teaches slang and cultural claims only from the dated, sourced store. Every image has verified provenance and may only illustrate content from the same country.

### Things common apps do that we deliberately don't

Tap-to-match as the core loop · streak-loss mechanics · ratcheting "progress" sold as proficiency ·
permanent romanisation · correcting every error · single-voice audio · "fluent in 3 months" claims ·
ungrounded LLM grammar explanations.

## 4. Fluency score

- **Scale** 0–600, 100 per CEFR level (100 = A1 achieved … 600 = C2).
- **Model** Elo/IRT-style. Four abilities (listening, speaking, reading, writing), each with an uncertainty. Every word, grammar point and task has a difficulty on the same scale (frequency rank / CEFR tag). Only *unassisted first attempts* move ability.
- **Free production** is graded by a CEFR-anchored rubric (two passes) plus objective measures (speech rate, pauses, lexical diversity, errors per 100 tokens).
- **No set exams (owner decision).** Everything that moves the score happens inside ordinary learning: answers about a text, recalling a word after a real gap, getting through a conversation, and graded speaking and writing. The periodic checkpoint was removed; old logs that contain one still count as ordinary evidence.
- **Headline** = 100 × (0.30 listening + 0.30 speaking + 0.20 reading + 0.20 writing). Weights are a product choice favouring oral skills.
- **Scored, not timed (owner decision: "we don't build fluency by putting in time, we build it by learning").**
  1. The score moves only on scored events: answers about a text, a conversation goal, graded production, and retention tests.
  2. It never moves with the clock. The score, each skill and the whole history are identical an hour or 400 days after the last scored event; unmeasured days repeat the day before and are drawn as such. Only the confidence band widens, because nothing has been measured.
  3. Answers are read against the estimate itself: as predicted, no change; better, it rises; worse, it falls that day.
  4. A recall is a **retention test** when it comes at least 8 hours after the item was last met, on a recall prompt, unassisted. Passing makes the item *held*, once — passing it again adds nothing, so repeating easy cards cannot raise the score. Failing a held item makes it *lapsed* until it is passed again, and takes away exactly what holding it added. An answer the learner grades themself can lose or win back an item but cannot add one.
  5. A skill's level is what its answers say plus what the held items add (a word, phrase or grammar point counts 1; a letter or a sound contrast ½).
  6. The optional start ("I know some") is a starting estimate with a wide band, not a measurement; scored answers correct it.
  7. Time spent earns nothing. Memory scheduling and the choice of material may use the clock; the score may not. A learner back after a week or more is given overdue reviews first, so that what was forgotten is measured early.
- Secondary: "≈ words known", and hours-to-next-level as a range from the learner's own rate.

## 4a. Which models are good enough

"Any LLM" does not mean every LLM is fit to teach. A model is qualified **per language** by an
exam built from the vetted content, so most of it is scored automatically:

- **Structure** — valid structured output for the app's real schemas.
- **Grammar / correction** — the vetted cloze drills and wrong→right pairs; must not "fix" correct sentences.
- **Vocabulary** — multiple choice from the lexicon across frequency bands.
- **Script** — writes in the right script, no transliteration or mixing.
- **Constraint** — stays within the learner's vocabulary (≥ 95% coverage within one repair).
- **Conduct** — in character, no unrequested correction or translation, within the length budget.
- **Debrief** — finds planted errors without inventing new ones.
- **Speed** — time to first token, tokens per second.

A judged sample (a strong model grading naturalness) checks that the automatic scores track real
quality. Results are published in `docs/models/` as a model × language table, and a short version of
the same exam runs in the app when a learner connects a model, so they are told "good for Spanish,
expect mistakes in Bengali" before they start.

The owner's decisions on the bar:

- **Fit is 90 out of 100, usable is 85.** Half of the full exam is intermediate (B1–B2) material.
- **A conversation test on top of the paper**: eight scripted conversations a language through the
  real tutor. A model is *recommended* for a language only if it is fit on the paper and in
  conversation (90 or more), scores 85 or more on both beginner and intermediate material and in
  conversation at each of A1, A2, B1 and B2, and every tutor line of those conversations has been
  read for correct, natural language.
- **A conversation test counts for the instructions it was played with.** When the tutor's live prompts
  change what a model says, `LIVE_PROMPTS_EDITION` goes up and the conversations are played again.
- **Every result is shown and any model can be connected**; the recommended ones get a box.
- **Models tested are under 250 billion parameters**, no frontier models.

## 5. Architecture

```
Browser / installed PWA (React + Vite)
  UI ── Engine (deterministic): event reducers · FSRS · fluency model · strand balancer · next activity
     ├─ Tutor brain: prompts + schemas → content; coverage check → repair/gloss; debrief; lens
     ├─ Model hub: OpenAI-compatible + Anthropic adapters · capability probe · key vault (device only)
     ├─ Speech hub: device voices · provider speech endpoints · record-and-transcribe
     ├─ Content packs (static, cached): lexicon · dictionary shards · grammar · script · tasks · culture · slang · images
     └─ IndexedDB: append-only event log · derived caches · key vault
            │  same-origin /api — present ONLY when the app is served by a learner's own server
Self-hosted server (Hono on Node): accounts for the household (email + password) ·
  POST /api/sync (push + pull by cursor) · /api/model/* pass-through to the learner's model server ·
  serves the app itself, so app, sync and model share one origin (no CORS or mixed-content setup)
            │
Postgres (in the same docker compose): auth tables · events(user_id, id, seq, payload)
```

Two ways to run it, same code:

- **App only** (the public site, or any static host): no server, no accounts. Everything lives on
  the device; the learner connects a model by key or HTTPS address; export / import moves data.
- **Own server** (`docker compose up`, then Tailscale Serve): adds sign-in for the household,
  sync between devices, and a same-origin route to a local model.

Key choices:

- **Event log is the source of truth.** Learner state is derived by replaying events through pure reducers, so sync is a set union and scoring never depends on the model.
- **Keys never leave the device** and are never synced. Strict CSP, no third-party scripts.
- **Works without a model**: reviews, script and sound drills, short glossed readings, culture notes and the dictionary run from the packs.
- **Self-hosting is the primary way to sync**: the API is a standard `Request → Response` app on plain Postgres; nothing depends on a hosted service.
- **Auth** is Better Auth running on the learner's own server, same origin as the app (first-party cookies work in installed iOS web apps).

## 6. Teams and waves

Directory ownership is exclusive; teams meet only through `src/contracts`.

**Wave 0 — orchestrator:** scaffold, contracts, content schemas + validator, this plan.

**Wave 1 — libraries and content (parallel)**

| Team | Owns |
| --- | --- |
| Engine | `src/engine` |
| Model harness | `src/llm` |
| Tutor brain | `src/tutor` |
| Speech | `src/speech` |
| Backend + sync | `server`, `cloudflare`, `src/data` |
| Data pipeline | `scripts/packs`, `scripts/images`, `public/packs`, `src/lang`, `src/content` |
| Design system + shell | `src/ui`, `src/app` |
| Content × 7 languages | `content/<lang>` |
| Model qualification | `src/qualify`, `scripts/qualify`, `docs/models` |

**Wave 2 — screens and images (parallel):** learning stream · Lens + dictionary · progress, onboarding, settings · image curation from Wikimedia Commons.

**Wave 3 — integration:** wire-up, browser end-to-end tests, code and security review, deploy.

## 7. Known constraints and risks

1. **Model variance.** Small models fail structured output and make language errors. Mitigation: capability probe, validation + one repair, deterministic fallbacks, pedagogy in code.
2. **Bengali, Hindi, Arabic** are weakest for model quality, voices and example sentences. They are tested first; grammar comes only from the vetted pack.
3. **iPhone.** Built-in speech recognition is unreliable in installed web apps, so speech input records audio and sends it to the learner's provider. No background sync; we sync on open.
4. **Self-hosted models** need an HTTPS address reachable from the device and the app's origin in the server's allowed origins.
5. **Authored content is AI-drafted and AI-cross-checked, not reviewed by human experts.** It lives in `content/` as plain JSON so native speakers can correct it by pull request.
6. **Licensing.** Code is AGPL-3.0; course content and generated packs are CC BY-SA 4.0 with attribution. The pre-recorded audio is ElevenLabs output and is NOT open-licensed (`public/audio/NOTICE.md`).
7. **Pre-recorded audio is machine-checked only.** Clips were verified by a speech-recognition round trip from the same vendor; sound pairs that failed were left out. No person has listened to them.
8. **Not yet verified:** a real phone, real voices, the Docker image (never built), and a real learner.
