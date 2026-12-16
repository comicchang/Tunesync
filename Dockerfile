# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV CI=true

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable \
  && corepack prepare pnpm@10 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/mcp/package.json ./packages/mcp/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY packages/shared/ ./packages/shared/
COPY apps/ ./apps/

# Build only runtime artifacts (shared + web static bundle + server JS without tests/sourcemaps)
# Then deploy isolated production dependencies for @tunesync/server only (excludes 114MB+ web deps)
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm --filter @tunesync/shared build \
  && pnpm --filter @tunesync/web build \
  && pnpm --filter @tunesync/server build \
  && pnpm --filter @tunesync/server deploy --prod --legacy --store-dir=/pnpm/store /prod/server \
  && find /prod/server/node_modules -type d \( -name "deps" -o -name "src" \) -path "*better-sqlite3*" -prune -exec rm -rf {} + \
  && find /prod/server/node_modules -type d -path "*openai/src" -prune -exec rm -rf {} + \
  && find /prod/server/node_modules -type d -path "*@modelcontextprotocol/sdk/dist/cjs" -prune -exec rm -rf {} + \
  && find /prod/server/node_modules -type d -path "*opencc-js/dist/umd" -prune -exec rm -rf {} + \
  && find /prod/server/node_modules -type d \( -name "pg-core" -o -name "gel-core" -o -name "mysql-core" -o -name "singlestore-core" -o -name "libsql" -o -name "prisma" -o -name "aws-data-api" \) -path "*drizzle-orm*" -prune -exec rm -rf {} + \
  && find /prod/server/node_modules -type f \( -name "*.map" -o -name "*.md" -o -name "*.d.ts" -o -name "*.d.mts" -o -name "*.d.cts" \) -delete

FROM node:22-bookworm-slim AS runner

LABEL org.opencontainers.image.title="Tunesync" \
      org.opencontainers.image.description="Local-first self-hosted cross-platform music playlist synchronization tool" \
      org.opencontainers.image.source="https://github.com/listill/Tunesync" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV UMASK=022
ENV NODE_USE_ENV_PROXY=1

WORKDIR /app

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /prod/server ./apps/server
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /app/data \
  && chmod 0777 /app/data

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "apps/server/dist/index.js"]
