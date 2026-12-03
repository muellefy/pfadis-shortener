# ---- build stage: compile native deps (better-sqlite3) ----
FROM node:24-slim AS builder
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package*.json ./
# Optional extra CA bundle for TLS-intercepting proxies (e.g. Zscaler):
#   docker build --secret id=ca,src=/etc/ssl/certs/ca-certificates.crt .
# Mounted only during this step, never stored in the image.
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    npm ci --omit=dev

# ---- runtime stage ----
FROM node:24-slim
WORKDIR /app
COPY --from=builder /app/server/node_modules ./server/node_modules
COPY server ./server
COPY public ./public
# Run as the image's unprivileged "node" user (uid 1000); it only needs to
# write the database in /app/data.
RUN mkdir -p /app/data && chown node:node /app/data

WORKDIR /app/server
ENV NODE_ENV=production
USER node
# Node's built-in fetch, because the slim image has no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
EXPOSE 3000
CMD ["node", "index.js"]
