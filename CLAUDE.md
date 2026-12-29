# Working in this repository

Read `docs/PLAN.md` first: it holds the method, the 14 product rules and the architecture.
Everything is built to those rules. `src/contracts/` is the only place modules meet.

## Layout and ownership

| Path | What | Owner |
| --- | --- | --- |
| `src/contracts/` | Shared types, zod schemas, service interfaces | orchestrator |
| `src/engine/` | Pure, deterministic learning engine (reducers, FSRS, fluency, selector) | Engine |
| `src/llm/` | Model harness: adapters, probe, key vault, connections | Model harness |
| `src/tutor/` | Prompts, schemas, content realisation, debrief, lens | Tutor brain |
| `src/speech/` | TTS / STT providers and hub | Speech |
| `src/lang/`, `src/content/` | Tokenising, romanising, answer checking; pack loading | Data pipeline |
| `src/data/` | IndexedDB event store, sync client, auth client | Backend + sync |
| `server/`, `netlify/` | Hono API, Better Auth, SQL | Backend + sync |
| `cloudflare/`, `wrangler.jsonc` | The public site on Cloudflare Workers: static files, the "no server here" stub and the Workers AI relay | Backend + sync |
| `scripts/packs/`, `scripts/images/`, `public/packs/`, `public/media/` | Build-time data pipeline and its output | Data pipeline |
| `content/<lang>/` | Authored JSON content | Content teams |
| `src/ui/`, `src/app/`, `index.html`, `public/` icons | Design system, shell, screens, PWA | UI |
| `src/qualify/`, `scripts/qualify/`, `docs/models/`, `public/models/` | Model qualification exam, runner, published results, the website's model board | Model qualification |
| `scripts/audio/`, `public/audio/` | Pre-recorded audio for fixed content, with its manifest and notice | Audio |
| `e2e/` | Browser tests | QA |

## Rules for agents working in parallel

- **Stay inside the directories you own.** Read anything; write only your own paths.
- **Do not run git commands that write** (add, commit, stash, checkout, reset). The orchestrator commits.
- **Do not edit `src/contracts/`**, root configs or `package.json` by hand. If a contract is wrong or
  missing something, finish against your best reading and say exactly what should change in your report.
- Dependencies are pre-installed (see `package.json`). If you truly need another, `pnpm add` it and name it in your report.
- Other teams' code may be half-written while you work. Check only your own:
  `pnpm exec vitest run <your dir>` and `pnpm exec tsc --noEmit -p tsconfig.json 2>&1 | grep <your dir>`
  (use `tsconfig.node.json` for `server/`, `netlify/`, `scripts/`).
- Import other modules through their contract interfaces, not their internals. Take collaborators
  as constructor/function parameters so they can be faked in tests.
- Each module exports its public surface from its `index.ts`.

## Code conventions

- TypeScript strict, ES modules, `@/` alias for `src/`. Type-only imports use `import type`.
- Versions are current as of late 2026 (TypeScript 7, React 19, Vite 8, Vitest 5, Zod 4, Hono 5,
  React Router 8, Tailwind 4). If an API differs from what you remember, read the package's own
  docs or types in `node_modules` rather than guessing.
- Tests sit next to the code as `*.test.ts(x)`. Vitest runs with happy-dom and fake-indexeddb.
- No network calls in unit tests; fake `fetch`.
- No third-party scripts, analytics or runtime CDNs. Never log or sync secrets.
- User-facing copy: plain, warm, short. No exclamation-mark cheerleading, no guilt.

## Commands

```
pnpm dev                 # app on :5173 (proxies /api to :8787)
pnpm dev:api             # API on :8787
pnpm test                # all unit tests
pnpm typecheck
pnpm build
pnpm validate:content    # check content/<lang>/*.json against the schemas
```

## Testing with the owner

The owner tests by hand on their own self-hosted server and phone, and reports back; Claude
guides and fixes. The stages are in `docs/TEST-PLAN.md`. When the owner sends a stage report,
read that stage, reproduce what can be reproduced, fix, and record the outcome and what changed
in `docs/TEST-LOG.md` before naming the next stage.
