FROM postgres:18-alpine@sha256:9a8afca54e7861fd90fab5fdf4c42477a6b1cb7d293595148e674e0a3181de15 AS pgtools

FROM node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS deps

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

RUN apk add --no-cache ca-certificates libc6-compat openssl

COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

FROM deps AS builder

WORKDIR /app
ENV DATABASE_URL=postgresql://stockims:stockims_password@postgres:5432/stockims?schema=public
COPY . .
RUN npx prisma generate
RUN npm run build
RUN npm prune --omit=dev --legacy-peer-deps

FROM node:20-alpine@sha256:fb4cd12c85ee03686f6af5362a0b0d56d50c58a04632e6c0fb8363f609372293 AS runner

WORKDIR /app
ARG STOCKIMS_VERSION=1.0.0
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV STOCKIMS_VERSION=${STOCKIMS_VERSION}

LABEL org.opencontainers.image.title="StockIMS"
LABEL org.opencontainers.image.description="StockIMS self-hosted inventory application"
LABEL org.opencontainers.image.vendor="StockIMS"
LABEL org.opencontainers.image.version="${STOCKIMS_VERSION}"

RUN apk upgrade --no-cache busybox \
  && apk add --no-cache ca-certificates libpq lz4-libs openssl zstd-libs \
  && addgroup -S -g 1001 nodejs \
  && adduser -S -D -H -u 1001 -G nodejs stockims

COPY --from=pgtools /usr/local/bin/pg_dump /usr/local/bin/pg_dump
COPY --from=pgtools /usr/local/bin/pg_restore /usr/local/bin/pg_restore

COPY --from=builder --chown=stockims:nodejs /app/package.json ./package.json
COPY --from=builder --chown=stockims:nodejs /app/package-lock.json ./package-lock.json
COPY --from=builder --chown=stockims:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=stockims:nodejs /app/.next ./.next
COPY --from=builder --chown=stockims:nodejs /app/.next/static ./.next/standalone/.next/static
COPY --from=builder --chown=stockims:nodejs /app/public ./public
COPY --from=builder --chown=stockims:nodejs /app/public ./.next/standalone/public
COPY --from=builder --chown=stockims:nodejs /app/prisma ./prisma
COPY --from=builder --chown=stockims:nodejs /app/scripts ./scripts
COPY --from=builder --chown=stockims:nodejs /app/lib ./lib
COPY --from=builder --chown=stockims:nodejs /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=stockims:nodejs /app/next.config.js ./next.config.js

RUN mkdir -p /app/backups /app/storage \
  && chown -R stockims:nodejs /app/backups /app/storage \
  && rm -rf /usr/local/lib/node_modules/npm \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx

USER stockims

EXPOSE 3000

CMD ["node", "scripts/start-stockims.mjs"]
