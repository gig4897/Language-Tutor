# End-to-end specs

These drive the **built** app in a real (headless) Chromium, the way a learner would: they read
what is on screen, press buttons, type, and check what ends up in the device's event log. There
are three groups, kept apart by what they need:

| Group | Needs | Specs |
| --- | --- | --- |
| `no-model/` | the built app, served | A first run · B readings from the packs (a glossed micro-reading, a culture note) · D dictionary · F export / erase / import · G fluency is measured, never assumed: after six weeks away the score is exactly what it was (a flat, dotted, unmeasured stretch), a session on return with wrong answers is a dip that day, one with right answers is none · H first run in Arabic, Mandarin, Hindi, Bengali · I keyboard only, 150 % text, "read instead of listening" · J the public page of model results, opened from the welcome screen: a solid box on every recommended cell, a dashed one on provisional, a box round the row of a model recommended in every language, everything else unboxed and readable; phone (one language at a time) and desktop (the table); the one line the connect screen says about a model; a host with no results |
| `model/` | the same, plus a real model through OpenRouter | B connect and the per-language model check · C a sitting: story, conversation, debrief, feedback, fluency, culture · E Lens (read a sign, name a thing) · H Arabic and Mandarin with a model · I a typed conversation, and the one-time question about the browser's speech service · J the same task twice, with a different variation each time · K a personal conversation and a discussion · L one conversation moves the score (it is how the learner is measured: there are no set exams) |
| `own-server/` | `server/selfhost.ts` with Postgres and a model upstream | account, sync between two devices, "This server's model", sign out, delete · closed sign-up and the password lockout |

They run with Node's own test runner (`node:test`) — there is no test framework to install.
Playwright itself is not in `package.json`; if `require('playwright')` does not resolve on your
machine: `pnpm add -D playwright && pnpm exec playwright install chromium`.

## Run them

```sh
pnpm build

# 1. No model — the app only (a static host)
pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1 &
node e2e/run.mjs no-model                 # all of the group
node e2e/run.mjs no-model/a-first         # one spec (any part of its path)

# 2. With a real model (spends a few cents; see "The model" below)
node e2e/run.mjs model
E2E_MODEL=google/gemma-3-12b-it node e2e/run.mjs model/c-tutor     # the same sitting with another model

# 3. The learner's own server (see docs/SELF-HOSTING.md; needs DATABASE_URL, e.g. in .env.local)
PORT=8090 APP_ORIGIN=http://127.0.0.1:8090 ALLOW_SIGNUP=true DISABLE_RATE_LIMIT=1 NODE_ENV=development \
  MODEL_UPSTREAM=https://openrouter.ai/api MODEL_UPSTREAM_KEY=<your key> \
  pnpm exec tsx server/selfhost.ts &
node e2e/run.mjs own-server/own-server

#    …and the guarded edges, against a second server started WITHOUT ALLOW_SIGNUP on an empty database
PORT=8091 APP_ORIGIN=http://127.0.0.1:8091 NODE_ENV=development pnpm exec tsx server/selfhost.ts &
E2E_CLOSED_SERVER_URL=http://127.0.0.1:8091 node e2e/run.mjs own-server/closed
```

`node e2e/run.mjs` with no argument runs the `no-model` group. Specs run one file at a time.

| Variable | Default | Meaning |
| --- | --- | --- |
| `E2E_BASE_URL` | `http://127.0.0.1:4173` | where the app-only build is served |
| `E2E_SERVER_URL` | `http://127.0.0.1:8090` | the self-hosted server |
| `E2E_CLOSED_SERVER_URL` | — | a server without `ALLOW_SIGNUP`; the spec is skipped without it |
| `E2E_MODEL` | `google/gemini-3.5-flash-lite` | the OpenRouter model (and the model named to "This server's model") |
| `E2E_SPEND_CAP` | `0.60` | US$; once a run has spent this, further model requests are refused |
| `E2E_SHOTS` | `e2e/.shots` | where screenshots go (git-ignored) |
| `E2E_ACTIVITIES` | `14` | how many activities flow A works through |
| `OPENROUTER_API_KEY` | — | the key the bridge sends (see below) |
| `E2E_VIA_NODE` | — | `1`: fetch an `https://` site under test from Node (for sandboxes where only Node has network access), e.g. `E2E_BASE_URL=https://continuo-language-tutor.netlify.app E2E_VIA_NODE=1 node e2e/run.mjs no-model/a-first` |

## The model

The app is given the placeholder key `proxy-injected` (Connect → Paste a key → OpenRouter). The
page's requests to `openrouter.ai` are answered by the harness from Node (`lib/harness.mjs`), which
sends `OPENROUTER_API_KEY` if it is set and the placeholder otherwise — the latter is for
sandboxes whose outbound proxy injects the key for Node (`NODE_USE_ENV_PROXY=1`, which `run.mjs`
sets). So **no real key is ever typed into a page, kept in a browser profile or printed**. TLS
verification is never switched off. A run of the whole `model` group costs about US$0.05 with
the default model.

One consequence: a reply answered by the bridge arrives in the page all at once. Real streaming
is exercised in the own-server spec, where the page talks to the server's pass-through directly.

## What stands in for a real device

Headless Chromium has no speech voices and no speech recognition, so without help the app
(rightly) plans no listening work. The harness therefore provides, in the page:

- **device voices** (`voices: true`, the default): `speechSynthesis` with two local voices per
  language that "speak" silently; everything said is recorded in `window.__spoken`;
- **the browser's recogniser** (`recogniser: true`, used by `model/i-accessibility-task`): a
  desktop-Chrome user agent and a `SpeechRecognition` that counts every start in
  `window.__recognitionStarts` — which is how the spec proves nothing is sent before the learner
  says yes.

Service workers are blocked in the contexts (each spec starts from a clean, uncached app).

## How the specs are built

- `lib/harness.mjs` — browser, contexts, console and network watching (`expectClean`: a clean
  console is part of passing), screenshots, the OpenRouter bridge and its spend cap.
- `lib/flows.mjs` — the welcome flow, connecting OpenRouter, reading the stream and the
  device's event log (IndexedDB).
- `lib/learner.mjs` — a simulated learner that does the next sensible thing on screen: takes in a
  new word, fills a gap with a word it has met, picks an option, checks itself honestly. It uses
  only what a person can see, so a control a person cannot reach fails the spec as "the stream
  stalled".
- `lib/conversation.mjs` — a task conversation, turn by turn; the debrief; the feedback activity.
- `lib/seed-history.ts` — builds an export file with four weeks of study and a six-week gap
  from the engine's own `record.*` helpers (run with tsx by spec G, then imported through the
  app's Import), and prints what the engine says about it — the exact score when the learner
  left and today — for the spec to hold the app to. `away` ends there; `right` adds a session
  today with right answers. The session with WRONG answers is played in the app by the
  simulated learner (`accuracy: 0`: it has forgotten the words).
- `lib/board-fixture.ts` — prints the model-board fixtures (the unit tests' own:
  `src/app/features/models/fixtures.ts`) as JSON. Spec J serves them to the page in place of
  the published `/models/board.json`, so that what is drawn can be held to the data exactly;
  its last test opens the site's own published board when there is one.
- `lib/seed-tasks.ts` — builds an export file for a learner who has already had many
  conversations (every task at their level played, bar the ones a spec wants to see served
  next), the same way. Used by `model/j-variations` (the same task twice, another variation
  each time) and `model/k-kinds` (a personal conversation, then a discussion). `model/l-task-scores` uses it
  for a learner whose next activity is a conversation.

Whether a glyph is drawn properly, or a screen is pleasant, is not something these can judge:
the specs take screenshots (phone 390×844, desktop 1280×800) for a person to look at.
