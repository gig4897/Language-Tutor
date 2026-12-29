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

| Route                                                                             | What                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                                                                 | `{ ok, sync, model, speech, relays, signup, version }` — what this server offers; `signup` is whether an account could be created right now. The app asks at start-up; a static host answers 404 and the app runs device-only |
| `POST /api/auth/sign-up/email`, `sign-in/email`, `sign-out`, `GET …/get-session`  | Email + password, cookie session                                                                                                                                                                                              |
| `POST /api/auth/change-password`                                                  | `{ currentPassword, newPassword, revokeOtherSessions? }`                                                                                                                                                                      |
| `POST /api/sync`                                                                  | Push + pull events (`src/contracts/sync-protocol.ts`). Optional header `X-Sync-Account: <account id>`: answered with 409 if the session belongs to someone else                                                               |
| `DELETE /api/account`                                                             | Delete the account, its sessions and all its events. Body `{ "password": "…" }` is always required (403 `reauth_required` without it); 5 wrong passwords lock it for 15 minutes                                               |
| `GET\|POST /api/model/v1/*`                                                       | Pass-through to `MODEL_UPSTREAM` (`/api/model/v1/chat/completions` → `<upstream>/v1/chat/completions`), streamed. Signed-in only                                                                                              |
| `GET\|POST /api/speech/v1/*`                                                      | The same for `SPEECH_UPSTREAM`                                                                                                                                                                                                |
| `POST /api/cloudflare/<account>/ai/v1/chat/completions`, `GET …/ai/models/search` | A learner’s own Workers AI requests, passed on to `api.cloudflare.com` with the token they carry. No sign-in                                                                                                                  |

Nothing else under `/api/auth` is reachable. Errors are always
`{ "error": { "code", "message" } }`. Every request that changes something must carry an
`Origin` header listed in `APP_ORIGIN`. Routes that carry a password accept JSON only.

## Who gets in, and how guessing is stopped

- **Sign-up is closed by default** (`signup.ts`). Unset `ALLOW_SIGNUP` allows exactly one
  account while the `user` table is empty; `true` opens it; `false` closes it even for the
  first; any other value stops the server at start. `/api/health` reports whether an account
  could be created right now.
- **Wrong passwords are counted per account** in `auth_attempts` (`lockout.ts`), not per
  address: 8 for sign-in, 5 for the password checks on `DELETE /api/account` and
  `change-password`, then a 15-minute lock during which even the right password is refused.
  The attempt is recorded before the password is checked, so a parallel burst gets no extra
  tries. Better Auth's per-address limiter stays as a flood guard only (30 sign-ins a minute):
  behind Tailscale Serve or Docker's NAT the whole household shares one address.
- **`DELETE /api/account` always needs the password**, whatever the age of the sign-in.
- **A session is bound to the scheme it was created on.** With both https and http addresses in
  `APP_ORIGIN`, each scheme's cookies are signed with their own key, so a cookie that crossed a
  network in the clear is not accepted on the https address (nor the reverse on any request
  that carries an `Origin`). A bare GET behind a proxy cannot be told apart by transport; there
  the cookie's name decides.
- **`CLIENT_IP_HEADER` is believed only from a loopback or private peer** (`node.ts`).
- **Sign-up still says when an email is taken (422)** while sign-up is open. Hiding it would
  need email confirmation: without it, signing in right after reveals the same thing. With
  sign-up closed — the default — every attempt gets the same `signup_closed` answer.

The pass-through (`proxy.ts`) cannot be pointed anywhere by a request: the upstream host is fixed
at start-up, redirects are not followed, only `/v1/…` paths of plain characters are forwarded,
request headers come from a short allowlist (no cookie, no client `Authorization`, no client
address), `MODEL_UPSTREAM_KEY` is added server-side, and upstream response headers are filtered.
Each account may run a few requests at once (`UPSTREAM_MAX_CONCURRENT`), and a streamed answer
that goes quiet for `UPSTREAM_IDLE_SECONDS` is cut off.

The Cloudflare relay (`cloudflare.ts`) exists because Cloudflare's API answers no CORS
preflight, so no web page can call it. It holds no token: each request brings the learner's own.
It reaches one fixed host on two fixed paths, follows no redirect, passes on no cookie or
address, answers only this site's own pages, and stores and logs nothing. The public site runs
the same file in its Worker (`cloudflare/worker.ts`).

## Files

| File                              | What                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------- |
| `app.ts`                          | `createApp(env, deps?)` — the API                                                     |
| `cloudflare.ts`                   | The relay for learners’ own Cloudflare Workers AI accounts                            |
| `env.ts`                          | Configuration (`AppEnv` → `Config`), validated at start                               |
| `auth.ts`                         | Better Auth options; one instance per scheme in `APP_ORIGIN` (https / http cookies)   |
| `sync.ts`                         | Push + pull SQL                                                                       |
| `proxy.ts`                        | Model / speech pass-through                                                           |
| `migrator.ts`, `migrations/*.sql` | Schema; `migrate.ts` is the `pnpm db:migrate` command                                 |
| `selfhost.ts`, `site.ts`          | The self-hosted server: app + API on one port, migrations on start, graceful shutdown |
| `signup.ts`, `lockout.ts`         | Who may create an account; per-account lockout after wrong passwords                  |
| `startup.ts`, `node.ts`           | Where to listen (127.0.0.1 by default), start-up warnings; trustworthy client address |
| `secret.ts`                       | Generates and keeps the cookie-signing secret when none is configured                 |
| `static-headers.ts`               | Applies `public/_headers` (CSP, caching) to the self-hosted app                       |
| `build.config.ts`                 | Bundles `selfhost.ts` into one file for the container image                           |
| `dev.ts`                          | `pnpm dev:api` on :8787 (Vite proxies `/api` to it)                                   |
| `../cloudflare/worker.ts`         | The public site: static files, no API; passes on learners' own Workers AI requests    |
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
