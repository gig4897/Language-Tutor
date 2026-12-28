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
