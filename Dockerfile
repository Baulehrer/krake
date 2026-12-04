# KRAKE – Kaufis Radio für Ausgewählten Krach & Entdeckungen
# Stufe 1: Oberfläche als eine HTML-Datei bauen
FROM oven/bun:1.4 AS bau
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
RUN bun run build

# Stufe 2: schlanke Laufzeit (nur Server + gebaute HTML, kein Python, kein Browser)
FROM oven/bun:1.4-slim
# curl: Abrufweg zu Metal Archives (Bun-fetch wird von Cloudflare abgewiesen)
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    KRAKE_PORT=3000 \
    KRAKE_DB_PATH=/data/krake-cache.sqlite \
    KRAKE_DIST=/app/dist
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY --from=bau /app/dist ./dist
RUN mkdir -p /data && chown -R bun:bun /data
USER bun
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD bun -e "fetch('http://localhost:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["bun", "src/server/server.ts"]
