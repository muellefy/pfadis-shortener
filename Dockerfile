# ---- build stage: compile native deps (better-sqlite3) ----
FROM node:20-slim AS builder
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
    npm install --omit=dev

# ---- runtime stage ----
FROM node:20-slim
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
EXPOSE 3000
CMD ["node", "index.js"]
