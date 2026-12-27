# API server

Login and cross-device sync. A standard `Request → Response` app ([Hono](https://hono.dev)) with
[Better Auth](https://better-auth.com) and Postgres. The server stores each account's events as
opaque rows and never interprets them; learner state is derived on the device.

| Route                                                                                                                  | What                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email`, `POST /api/auth/sign-out`, `GET /api/auth/get-session` | Email + password, cookie session                                                                                                                                |
| `POST /api/auth/change-password`                                                                                       | `{ currentPassword, newPassword, revokeOtherSessions? }`                                                                                                        |
| `POST /api/sync`                                                                                                       | Push + pull events (`src/contracts/sync-protocol.ts`). Optional header `X-Sync-Account: <account id>`: answered with 409 if the session belongs to someone else |
| `DELETE /api/account`                                                                                                  | Delete the account, its sessions and all its events. Body `{ "password": "…" }` is required once the sign-in is more than a day old                             |
| `GET /api/health`                                                                                                      | `{ "ok": true }`                                                                                                                                                |

Nothing else under `/api/auth` is reachable. Errors are always `{ "error": { "code", "message" } }`.
Every request that changes something must send an `Origin` header listed in `APP_ORIGIN`.

## Configuration

| Variable                                | Required       | Notes                                                                                                                                                                                                                                                |
| --------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                          | yes            | `postgres://…`. TLS follows `sslmode` (`require`/`verify-full` verify the certificate, `disable` turns it off, `no-verify` skips verification); without `sslmode`, TLS is used for `*.neon.tech` only. On Neon use the **pooled** connection string. |
| `BETTER_AUTH_SECRET`                    | yes            | 32+ random characters: `openssl rand -base64 32`. Changing it signs everyone out.                                                                                                                                                                    |
| `APP_ORIGIN`                            | yes            | Public origin of the app, e.g. `https://learn.example.com`. Comma-separate several; the first is canonical. Must be https in production. On Netlify it defaults to the site URL.                                                                     |
| `NODE_ENV`                              | —              | `production` enforces https, Secure cookies, HSTS, rate limiting, and hides error details.                                                                                                                                                           |
| `CLIENT_IP_HEADER`                      | behind a proxy | Header your reverse proxy sets to the real client IP (e.g. `x-real-ip`). Netlify needs nothing. Without a proxy, leave it unset: the socket address is used.                                                                                         |
| `SYNC_QUOTA_EVENTS`, `SYNC_QUOTA_BYTES` | —              | Per-account storage limits. Default 1,000,000 events and 256 MB.                                                                                                                                                                                     |
| `DB_POOL_MAX`                           | —              | Connections per process or function instance. Default 3.                                                                                                                                                                                             |
| `PORT`, `HOST`                          | —              | `selfhost.ts` only. Default `8080`, `0.0.0.0`.                                                                                                                                                                                                       |
| `DISABLE_RATE_LIMIT`                    | —              | `1` switches sign-in rate limiting off for local end-to-end tests. Ignored in production.                                                                                                                                                            |

## Develop

```
pnpm db:migrate     # creates/updates tables in DATABASE_URL (.env.local)
pnpm dev:api        # API on :8787; `pnpm dev` proxies /api to it
pnpm exec vitest run server src/data   # needs TEST_DATABASE_URL
```

Migrations are plain SQL in `server/migrations/NNNN_name.sql`, applied once each in name order
and recorded in `schema_migrations`. Better Auth's tables are created first by its own migration
API. Add a new file; never edit one that has shipped.

## Self-host

You need Node 22+ and PostgreSQL 14+.

```
pnpm install
pnpm build                                   # the app → dist/
export DATABASE_URL=postgres://tutor:…@localhost:5432/tutor
export BETTER_AUTH_SECRET=$(openssl rand -base64 32)
export APP_ORIGIN=https://learn.example.com  # exactly what the browser shows
export NODE_ENV=production
pnpm db:migrate
pnpm exec tsx server/selfhost.ts             # app + API on :8080
```

Put it behind a TLS-terminating reverse proxy (Caddy, nginx): installable web apps, cookies marked
`Secure`, the camera and the microphone all need https. Tell the server which header carries the
client address, and make sure the proxy overwrites it:

```
# Caddyfile
learn.example.com {
  reverse_proxy localhost:8080 {
    header_up X-Real-IP {remote_host}
  }
}
```

```
export CLIENT_IP_HEADER=x-real-ip
```

Back up the database; it is the only server-side state. Learners who run their own model server
must allow `APP_ORIGIN` in that server's CORS settings — the API never sees model keys or traffic.

## Netlify + Neon

`netlify/functions/api.ts` serves `/api/*`. Set `DATABASE_URL` (Neon pooled URL, `sslmode=require`)
and `BETTER_AUTH_SECRET` as environment variables scoped to Functions, and run `pnpm db:migrate`
against the same database before the first deploy and after adding a migration.

## Not built yet

- **Email verification and password reset.** No mail provider is configured. The seam is
  `server/email.ts`: pass a `Mailer` to `createApp(env, { mailer })` and the verification/reset
  mails and routes switch on.
- A per-account request rate limit on `/api/sync` (storage is bounded by the quota).
