# tonite: Next.js on Node with SQLite (better-sqlite3). Built on the server (linux/arm64).
# Build args are inlined into the bundle by `next build`, so changing them needs a rebuild.

FROM node:24-bookworm-slim AS build
WORKDIR /app
# Toolchain in case better-sqlite3 has no prebuilt binary for this platform.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# npm ci rejects this lockfile on Linux (it lacks Linux-only @emnapi optional deps); install keeps the locked versions.
RUN npm install --no-audit --no-fund
COPY . .
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SUPPORT_EMAIL
ARG NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY
ARG SITE_NOINDEX
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL \
    NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY=$NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY \
    SITE_NOINDEX=$SITE_NOINDEX
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/package.json /app/next.config.ts ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
# Read from disk at runtime: OG image fonts, and the export snippet shown on /admin/events.
COPY --from=build --chown=node:node /app/src/assets/og ./src/assets/og
COPY --from=build --chown=node:node /app/scripts/events/browser-export.js ./scripts/events/browser-export.js
RUN mkdir -p data && chown node:node data
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
