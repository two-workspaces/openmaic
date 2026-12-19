# OpenMAIC on Railway. Upstream publishes no image, so this builds the pinned release
# from its source tarball with the same stages as upstream's own Dockerfile
# (node:22-alpine, pnpm, `pnpm run build:packages`, `next build`, standalone runner).
# The wrapper adds what Railway needs (railway/entrypoint.sh): the access code is
# required, the model configuration is written from variables, Postgres is checked
# before the app starts, and a wrong variable gives a page saying what to fix instead
# of a crash loop.

# upgrade: github THU-MAIC/OpenMAIC
ARG OPENMAIC_VERSION=v1.7.0

# upgrade: skip
FROM node:22-alpine AS source
ARG OPENMAIC_VERSION
WORKDIR /src
COPY railway/patch-source.mjs /tmp/patch-source.mjs
RUN wget -qO- "https://github.com/THU-MAIC/OpenMAIC/archive/refs/tags/${OPENMAIC_VERSION}.tar.gz" \
      | tar -xz --strip-components=1 \
    # The same paths upstream's .dockerignore keeps out of its build context.
    && rm -rf assets docs render-service data logs .claude ./*.md \
    && node /tmp/patch-source.mjs /src

# upgrade: skip
FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat \
    && corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# upgrade: skip
FROM base AS deps
# Native build tools for sharp and @napi-rs/canvas, as upstream.
RUN apk add --no-cache python3 build-base g++ cairo-dev pango-dev jpeg-dev giflib-dev librsvg-dev
COPY --from=source /src/package.json /src/pnpm-lock.yaml /src/pnpm-workspace.yaml ./
COPY --from=source /src/packages ./packages
COPY --from=source /src/scripts ./scripts
RUN pnpm install --frozen-lockfile --ignore-scripts

# upgrade: skip
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=source /src/ ./
# Upstream's heap cap for the package builds; next build keeps Node's default.
RUN NODE_OPTIONS=--max-old-space-size=1024 pnpm run build:packages
RUN pnpm build

# upgrade: skip
FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat cairo pango jpeg giflib librsvg su-exec tini \
    && addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs
WORKDIR /app
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Uploaded materials and the files of older releases live here; the template mounts
# a volume at /app/data. Courses, chats and generated media are in Postgres.
RUN mkdir -p /app/data && chown -R nextjs:nodejs /app/data
ARG OPENMAIC_VERSION
ENV OPENMAIC_VERSION=${OPENMAIC_VERSION}
COPY --chmod=755 railway/ /opt/railway/
EXPOSE 3000
# The entrypoint starts as root (Railway mounts volumes owned by root), fixes the
# volume's owner, then runs the app as the image's unprivileged user.
# Railway runs its own init as PID 1, so tini registers as a subreaper (-s).
ENTRYPOINT ["/sbin/tini", "-s", "--", "/opt/railway/entrypoint.sh"]
