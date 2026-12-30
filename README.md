# Continuo (working name)

An open-source, self-hostable language tutor. **You bring the AI model** — a cloud provider you
have an account with, or one running on your own computer — and Continuo supplies everything a
model lacks: a teaching method grounded in second-language-acquisition research, vetted course
content, memory of what you know, and an honest measure of how far you have come.

There are no chapters. Learning is one continuous stream, and progress is a fluency score that
moves only when you are scored while learning — never for time spent, and never for time away.

- **Try it:** <https://continuo.vcodeworks.dev> (the app only; your data stays in your browser)
- **Languages** (for English speakers): Mandarin, Hindi, Spanish, Arabic, French, Bengali, Portuguese
- **Run your own:** [`docs/SELF-HOSTING.md`](docs/SELF-HOSTING.md)
- **Which models are good enough:** <https://continuo.vcodeworks.dev/models> (what we recommend, boxed; every result shown) and the full method in [`docs/models/README.md`](docs/models/README.md)
- **Method, product rules, architecture:** [`docs/PLAN.md`](docs/PLAN.md)

## What it does

- **Any model.** OpenRouter (one-tap sign-in), OpenAI, Anthropic, Gemini, Groq, Mistral, your own
  Cloudflare Workers AI account and other OpenAI-compatible providers, or your own Ollama / LM
  Studio server. Keys are stored encrypted on your device and requests go straight from your
  browser to the provider. (Cloudflare refuses requests from web pages, so those pass through
  whatever served the app, which keeps no copy.)
- **A real method.** Paul Nation's Four Strands, delivered as tasks with a real-world goal, with
  spaced retrieval (FSRS) for memory. Scheduling and scoring are done in code, not by the model.
- **Conversations that do not run out.** 76 task scenarios per language from beginner to
  upper-intermediate, each with three or four variations; the tutor never interrupts to correct,
  and works on at most three of your own errors afterwards.
- **A fluency score (0–600, 100 per CEFR level)** from what you show you can do while you learn:
  your answers, your conversations, what you can still recall. No set exams. If you stop for a
  while the score waits where you left it; if you have forgotten things, it drops when your
  answers show it.
- **Your world feeds your course.** Words you look up in the dictionary, read with the camera or
  name with the camera join what you are learning and come back in later reading.
- **Vetted culture and slang.** The tutor explains grammar, slang and cultural facts only from
  sourced, dated content; every photograph is checked against the country it illustrates.
- **Works without a model** for script and sound practice, reviews, short readings, the dictionary
  and progress. Conversations, generated stories, feedback and the camera need one.
- **Your data is yours.** No analytics, no central server. Export, import and erase on the device;
  to sync between devices, run the small server yourself (it also serves the app and passes
  requests to your own model from one address).

## Status — read this before relying on it

Built and tested by AI agents in December 2026. What that does and does not establish:

- **Tested:** about 2,800 unit tests; end-to-end runs of the built app in a headless browser with
  live models (first run, stories, conversations, feedback, camera, dictionary, export / erase /
  import, sync between two devices on a self-hosted server), in French, Arabic, Mandarin, Bengali
  and Hindi. An independent security review was done and its findings fixed.
- **Not tested:** a real phone (camera, microphone, installing the app), real voices, the Docker
  image (it has never been built), and — most important — **a real learner**. Nobody has yet
  learned a language with this.
- **Course content is AI-drafted and AI-cross-checked, not reviewed by a native-speaking
  teacher.** Each language has a `content/<lang>/REVIEW.md` listing what a second reviewer changed
  and what remains uncertain. It is plain JSON precisely so that people who know better can fix it.
- **Model quality varies enormously by language.** Gemma 4 31B, which runs on a 24 GB graphics
  card, is recommended for Mandarin, Spanish, French and Portuguese. No model is recommended yet
  for Hindi, Arabic or Bengali. Among open models under 20B, only one was fit in any language:
  Phi-4 14B in French, on the exam alone. See the [results](docs/models/README.md) before choosing
  a model.
- **The pre-recorded audio is machine-generated** and was checked only by a speech recogniser.

## Run it

```
pnpm install
pnpm dev            # the app on http://localhost:5173 (app-only: no accounts, data on the device)
pnpm dev:api        # optional API on :8787 for accounts and sync (needs Postgres; see .env.example)
pnpm test           # unit tests
pnpm typecheck
pnpm build          # production build in dist/
node e2e/run.mjs no-model   # end-to-end specs against a built, served app (see e2e/README.md)
```

To run it for your household with sync and your own model, follow
[`docs/SELF-HOSTING.md`](docs/SELF-HOSTING.md).

## Where things are

| Path | What |
| --- | --- |
| `content/<lang>/` | Authored course content: grammar, script, sounds, phrases, tasks, culture, slang, checkpoints, image credits |
| `public/packs/` | Generated word lists and dictionaries, plus the published content |
| `public/media/`, `public/audio/` | Photographs (with credits) and pre-recorded audio |
| `src/engine/` | The learning engine: memory, fluency score, what to do next |
| `src/tutor/` | Prompts and checks that make any model follow the method |
| `src/llm/`, `src/speech/` | Model and speech providers |
| `src/app/`, `src/ui/` | The app and its design system |
| `server/` | The optional self-hosted server (accounts, sync, model pass-through) |
| `src/qualify/`, `docs/models/` | The exam that decides which models are fit for which language |
| `scripts/` | Build-time pipelines for word lists, images and audio |

Conventions for contributors (human or AI) are in [`CLAUDE.md`](CLAUDE.md).

## Improving the content

Corrections from people who speak these languages are the most valuable contribution there is.
Edit the JSON under `content/<lang>/`, run `pnpm validate:content`, and open a pull request. Ids
are permanent — change text, not ids.

## Licence

- Code: [AGPL-3.0](LICENSE).
- Course content (`content/`) and generated packs (`public/packs/`): CC BY-SA 4.0 — see
  `public/packs/ATTRIBUTION.md` for sources.
- Images (`public/media/`): each file's licence and author are in `content/<lang>/images.json`
  and `public/media/CREDITS.md`.
- Pre-recorded audio (`public/audio/`): **not open-licensed.** It is machine-generated speech
  made with ElevenLabs and is passed on under ElevenLabs' terms, not under AGPL or CC BY-SA —
  see `public/audio/NOTICE.md`. The app works without it (delete the folder and it falls back
  to the device's own voices).
