# Continuo (working name)

A language-learning harness: an installable web app where **any LLM you choose** is the tutor,
and the teaching method, scheduling and scoring are fixed by the app and grounded in
second-language-acquisition research. No chapters — one continuous stream, with fluency tracked
as a score over time.

Languages at launch (for English speakers): Mandarin, Hindi, Spanish, Arabic, French, Bengali, Portuguese.

- Plan, research verdict and product rules: [`docs/PLAN.md`](docs/PLAN.md)
- Contributor and agent conventions: [`CLAUDE.md`](CLAUDE.md)

```
pnpm install
pnpm dev        # app
pnpm dev:api    # API (needs DATABASE_URL, see .env.example)
```
