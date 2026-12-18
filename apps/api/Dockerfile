# Use the monorepo root as the build context.
FROM node:22-slim AS base
RUN apt-get update -y \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace

FROM base AS workspace
COPY package.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/shared/package.json packages/shared/package.json

FROM workspace AS production-deps
RUN pnpm --filter-prod ayllu-gen-backend... install --prod --frozen-lockfile

FROM workspace AS build-deps
RUN pnpm --filter ayllugen-workspace --filter ayllu-gen-backend... install --frozen-lockfile
COPY apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma

FROM build-deps AS migrate
WORKDIR /workspace/apps/api
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM build-deps AS builder
COPY tsconfig.packages.base.json tsconfig.packages.json ./
COPY packages/core/tsconfig.json packages/core/
COPY packages/core/src packages/core/src
COPY packages/shared/tsconfig.json packages/shared/
COPY packages/shared/src packages/shared/src
COPY apps/api/tsconfig.json apps/api/
COPY apps/api/src apps/api/src
WORKDIR /workspace/apps/api
# Schema generation does not connect to this placeholder database.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm prisma:generate
# prebuild compiles both shared packages.
RUN pnpm build

FROM base AS production
ENV NODE_ENV=production LOG_FILE_ENABLED=false
# Preserve pnpm's relative links between the API, shared packages and virtual store.
COPY --from=production-deps /workspace/node_modules ./node_modules
COPY --from=production-deps /workspace/packages ./packages
COPY --from=production-deps /workspace/apps/api ./apps/api
COPY --from=builder /workspace/packages/core/dist ./packages/core/dist
COPY --from=builder /workspace/packages/shared/dist ./packages/shared/dist
COPY --from=builder /workspace/apps/api/dist ./apps/api/dist
WORKDIR /workspace/apps/api
USER node
EXPOSE 3000
CMD ["node", "dist"]
