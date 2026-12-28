# syntax=docker/dockerfile:1
#
# The self-hosted server: the app, the sync API and the model pass-through in one container.
# See docs/SELF-HOSTING.md. Build and run with `docker compose up -d`.

# ── build: the app (dist/) and the server bundled into one file ─────────────────────────────
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile

COPY . .
RUN pnpm build \
 && pnpm exec vite build --config server/build.config.ts

# ── run: Node and nothing else (no node_modules, no build tools, not root) ──────────────────
FROM node:22-bookworm-slim AS run
LABEL org.opencontainers.image.title="Continuo" \
      org.opencontainers.image.description="Self-hosted language-learning app: app, sync API and model pass-through" \
      org.opencontainers.image.source="https://github.com/gig4897/Language-Tutor" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DATA_DIR=/data

WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/build/server/selfhost.mjs ./server/selfhost.mjs
COPY server/migrations ./server/migrations
COPY LICENSE ./

# /data holds the generated sign-in secret (see server/secret.ts). Keep it on a volume.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "server/selfhost.mjs"]
