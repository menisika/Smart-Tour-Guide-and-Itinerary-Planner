# syntax=docker/dockerfile:1

# One image for everything that runs on the server (ADR-0002, ADR-0003):
# the API with the public web inside it, the worker, the batch jobs and the
# migrations are entry points of this image.
#
#   docker run <image>                 # the API (default)
#   docker run <image> worker
#   docker run <image> job <name>
#   docker run <image> migrate
#
# Debian, not Alpine: the entailment model of ADR-0013 runs under ONNX Runtime,
# whose Node.js binding is built against glibc.

ARG NODE_VERSION=26.13.1
ARG PNPM_VERSION=12.15.0

# The `pmtiles` tool, which cuts a city's base map out of a published build
# when city data is built (ADR-0008, point 1). A release of
# github.com/protomaps/go-pmtiles, pinned by version and by the SHA-256 of its
# archive for each architecture the image is built for; to move to another
# release, change the three values together.
ARG PMTILES_VERSION=1.31.2
ARG PMTILES_SHA256_AMD64=3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f
ARG PMTILES_SHA256_ARM64=f8bd47e7ea866863489cad588fbaf2f31f42e5821f7a03f009b3769f05801cb1

# ── pmtiles ──────────────────────────────────────────────────────────────────
# One stage per architecture, each fetching the release archive of its own and
# refusing it unless the hash is the pinned one; the stage that follows takes
# the one that matches the platform the image is built for.
FROM scratch AS pmtiles-archive-amd64
ARG PMTILES_VERSION
ARG PMTILES_SHA256_AMD64
ADD --checksum=sha256:${PMTILES_SHA256_AMD64} \
    https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/go-pmtiles_${PMTILES_VERSION}_Linux_x86_64.tar.gz \
    /pmtiles.tar.gz

FROM scratch AS pmtiles-archive-arm64
ARG PMTILES_VERSION
ARG PMTILES_SHA256_ARM64
ADD --checksum=sha256:${PMTILES_SHA256_ARM64} \
    https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/go-pmtiles_${PMTILES_VERSION}_Linux_arm64.tar.gz \
    /pmtiles.tar.gz

FROM pmtiles-archive-${TARGETARCH} AS pmtiles-archive

FROM node:${NODE_VERSION}-trixie-slim AS pmtiles
ARG PMTILES_VERSION
# Unpacked, and run once: a binary for another architecture, or another
# version than the pinned one, fails the build here and not in a job.
RUN --mount=type=bind,from=pmtiles-archive,source=/pmtiles.tar.gz,target=/tmp/pmtiles.tar.gz \
    tar -xzf /tmp/pmtiles.tar.gz -C /usr/local/bin pmtiles \
    && pmtiles version | grep -F "pmtiles ${PMTILES_VERSION},"

# ── build ────────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-trixie-slim AS build
ARG PNPM_VERSION

# HUSKY=0: the image build has no git repository to put hooks into.
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    EXPO_NO_TELEMETRY=1 \
    HUSKY=0

RUN npm install --global pnpm@${PNPM_VERSION}

WORKDIR /repo

# Download dependencies from the lockfile alone, so that this layer is reused
# until the lockfile changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm fetch

COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --offline

# Shared packages and the API → `dist`.
RUN pnpm build

# The public web: client files and the server build that renders pages.
# Which Firebase project a Guest belongs to is compiled into the bundle
# (ADR-0019), so it is an argument of the build: none by default, and then the
# web has no Guests and does everything that needs none. The emulator is named
# for the local environment only.
ARG EXPO_PUBLIC_FIREBASE_PROJECT_ID=""
ARG EXPO_PUBLIC_FIREBASE_API_KEY=""
ARG EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL=""
RUN EXPO_PUBLIC_FIREBASE_PROJECT_ID="${EXPO_PUBLIC_FIREBASE_PROJECT_ID}" \
    EXPO_PUBLIC_FIREBASE_API_KEY="${EXPO_PUBLIC_FIREBASE_API_KEY}" \
    EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL="${EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL}" \
    pnpm --filter @promenade/mobile export:web

# The API with its production dependencies only, workspace packages included.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @promenade/api deploy --prod /out/api

# The spatial extension of DuckDB, with which a job reads the extract of a
# country (ADR-0031, point 16). DuckDB fetches an extension from its own site,
# signed, at its first use; it is fetched here, once per build, so that a job
# downloads nothing but the files its Sources name. Loading it proves that the
# binding of DuckDB runs on this platform.
RUN cd /out/api && node --input-type=module --eval " \
      import { DuckDBInstance } from '@duckdb/node-api'; \
      const instance = await DuckDBInstance.create(':memory:', { extension_directory: '/out/duckdb-extensions' }); \
      const connection = await instance.connect(); \
      await connection.run('INSTALL spatial; LOAD spatial;'); \
      console.log('DuckDB', (await (await connection.run('SELECT version()')).getRows())[0][0], 'with spatial');"

# ── run ──────────────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-trixie-slim AS runtime

ENV NODE_ENV=production \
    PORT=8080 \
    PUBLIC_WEB_DIR=/app/public-web \
    RECORDINGS_DIR=/app/recordings \
    DUCKDB_EXTENSION_DIR=/app/duckdb-extensions \
    PREVIEW_FONT_DIR=/app/fonts/unbounded

# The certificates of the authorities: `pmtiles` reads a published build over
# HTTPS and, unlike Node.js, carries none of its own.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=pmtiles /usr/local/bin/pmtiles /usr/local/bin/pmtiles

# The cache of Source snapshots of a job (S1.1-10), owned by the user the
# image runs as, so that a volume mounted here is writable.
RUN mkdir -p /var/cache/promenade/sources && chown -R node:node /var/cache/promenade

WORKDIR /app

COPY --from=build --chown=node:node /out/api ./
COPY --from=build --chown=node:node /repo/apps/mobile/dist ./public-web
COPY --from=build --chown=node:node /out/duckdb-extensions ./duckdb-extensions
# The face the numbers of a link preview's picture are set in (S1.2-04).
COPY --from=build --chown=node:node /repo/design/assets/fonts/unbounded ./fonts/unbounded

USER node
EXPOSE 8080

ENTRYPOINT ["node", "dist/entrypoint.js"]
CMD ["api"]
