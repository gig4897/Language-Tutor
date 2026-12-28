# The server

The project runs no central service. This is the server a learner or household runs for
themselves: it serves the app, keeps accounts for the household, syncs each person's learning
record between their devices, and passes model requests through to their own model server — all
from one origin. To run it, follow [`docs/SELF-HOSTING.md`](../docs/SELF-HOSTING.md); this page
is for people working on the code.

It is a standard `Request → Response` app ([Hono](https://hono.dev)) with
[Better Auth](https://better-auth.com) on PostgreSQL. Events are stored per account as opaque
rows and never interpreted: learner state is derived on the device.

## Routes

| Route                                                                            | What                                                                                                                                                            |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                                                | `{ ok, sync, model, speech, signup, version }` — what this server offers. The app asks at start-up; a static host answers 404 and the app runs device-only      |
| `POST /api/auth/sign-up/email`, `sign-in/email`, `sign-out`, `GET …/get-session` | Email + password, cookie session                                                                                                                                |
| `POST /api/auth/change-password`                                                 | `{ currentPassword, newPassword, revokeOtherSessions? }`                                                                                                        |
| `POST /api/sync`                                                                 | Push + pull events (`src/contracts/sync-protocol.ts`). Optional header `X-Sync-Account: <account id>`: answered with 409 if the session belongs to someone else |
| `DELETE /api/account`                                                            | Delete the account, its sessions and all its events. Body `{ "password": "…" }` is required once the sign-in is more than a day old                             |
| `GET\|POST /api/model/v1/*`                                                      | Pass-through to `MODEL_UPSTREAM` (`/api/model/v1/chat/completions` → `<upstream>/v1/chat/completions`), streamed. Signed-in only                                |
| `GET\|POST /api/speech/v1/*`                                                     | The same for `SPEECH_UPSTREAM`                                                                                                                                  |

Nothing else under `/api/auth` is reachable. Errors are always
`{ "error": { "code", "message" } }`. Every request that changes something must carry an
`Origin` header listed in `APP_ORIGIN`.

The pass-through (`proxy.ts`) cannot be pointed anywhere by a request: the upstream host is fixed
at start-up, redirects are not followed, only `/v1/…` paths of plain characters are forwarded,
request headers come from a short allowlist (no cookie, no client `Authorization`, no client
address), `MODEL_UPSTREAM_KEY` is added server-side, and upstream response headers are filtered.

## Files

| File                              | What                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| `app.ts`                          | `createApp(env, deps?)` — the API                                                     |
| `env.ts`                          | Configuration (`AppEnv` → `Config`), validated at start                               |
| `auth.ts`                         | Better Auth options; one instance per scheme in `APP_ORIGIN` (https / http cookies)   |
| `sync.ts`                         | Push + pull SQL                                                                       |
| `proxy.ts`                        | Model / speech pass-through                                                           |
| `migrator.ts`, `migrations/*.sql` | Schema; `migrate.ts` is the `pnpm db:migrate` command                                 |
| `selfhost.ts`, `site.ts`          | The self-hosted server: app + API on one port, migrations on start, graceful shutdown |
| `secret.ts`                       | Generates and keeps the cookie-signing secret when none is configured                 |
| `static-headers.ts`               | Applies `public/_headers` (CSP, caching) to the self-hosted app                       |
| `build.config.ts`                 | Bundles `selfhost.ts` into one file for the container image                           |
| `dev.ts`                          | `pnpm dev:api` on :8787 (Vite proxies `/api` to it)                                   |
| `../netlify/functions/api.ts`     | Serverless entry; answers a JSON 404 for everything when `DATABASE_URL` is unset      |
| `email.ts`                        | The seam for email verification and password reset (no mail provider is configured)   |

## Configuration

All settings are listed, with defaults, at the end of
[`docs/SELF-HOSTING.md`](../docs/SELF-HOSTING.md#reference-every-setting). For development the
ones that matter are in `.env.local`: `DATABASE_URL`, `TEST_DATABASE_URL`, `BETTER_AUTH_SECRET`,
`APP_ORIGIN`. `DISABLE_RATE_LIMIT=1` switches sign-in rate limiting off for local end-to-end
tests (ignored when `NODE_ENV=production`).

`DATABASE_URL`: TLS follows `sslmode` (`require` / `verify-full` verify the certificate,
`disable` turns it off, `no-verify` skips verification); without `sslmode`, TLS is used for
`*.neon.tech` only.

## Develop

```
pnpm db:migrate                          # create/update tables in DATABASE_URL
pnpm dev:api                             # API on :8787
pnpm exec tsx server/selfhost.ts         # the whole self-hosted server on :8080 (needs `pnpm build`)
pnpm exec vitest run server src/data     # needs TEST_DATABASE_URL (database tests skip without it)
```

Migrations are plain SQL in `migrations/NNNN_name.sql`, applied once each in name order and
recorded in `schema_migrations`; Better Auth's own tables are created first through its
migration API. Add a new file; never edit one that has shipped.

## Not built

- **Email verification and password reset.** No mail provider is configured. Pass a `Mailer` to
  `createApp(env, { mailer })` (see `email.ts`) and the mails and routes switch on.
- A per-account request rate limit on `/api/sync` and the pass-through (sync storage is bounded
  by the quota; the pass-through is for the household's own signed-in members).
