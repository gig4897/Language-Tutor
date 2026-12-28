# Test log

Kept by Claude after each report from the owner. The plan is in [`TEST-PLAN.md`](TEST-PLAN.md).

| Stage | Status | Date | Outcome |
| --- | --- | --- | --- |
| 0 Setup | not started | | |
| 1 Install on the Linux box | not started | | |
| 2 Connect your model | not started | | |
| 3 Phone over Tailscale | not started | | |
| 4 First real session | not started | | |
| 5 Speaking and listening | not started | | |
| 6 Camera and dictionary | not started | | |
| 7 Fluency over a week | not started | | |
| 8 Intermediate material, second account | not started | | |
| 9 Your data | not started | | |
| 10 Another script | not started | | |

## Before stage 1: what Claude rehearsed without Docker (2026-12-28)

Docker is not available where the project was built, so the image has never been built. In its
place, on a clean copy of the commit with the same files Docker would see:

- `pnpm install --frozen-lockfile`, `pnpm build` and the server bundle all succeeded.
- The bundled server, run with only what the image contains (no `node_modules`), against an
  empty PostgreSQL database and with every optional setting empty: created its tables, served
  the app, packs, audio and images, answered the health check the image uses, created the first
  account, refused a second (403), synced for a signed-in device and refused an anonymous one.
- The first-run browser flow passed against it.

Not covered by that rehearsal: Docker's base images and build cache, the compose health checks,
the volume owned by the non-root user, and anything over HTTPS (Tailscale).

## Reports

_None yet._
