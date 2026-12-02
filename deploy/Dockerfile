# Image de production — Arbres Connectés
# Construction (depuis la racine du dépôt) :
#   docker build -f deploy/Dockerfile -t arbres-connectes .
# (docker compose le fait automatiquement : voir deploy/docker-compose.yml)

# ─── 1. Dépendances ───────────────────────────────────────────────────────────
# Debian (glibc) à toutes les étapes : sharp y trouve ses binaires précompilés.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ─── 2. Construction ──────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Application Next.js en mode « standalone » (next.config.ts)
RUN npx next build
# Scripts de démarrage compilés en un seul fichier chacun (pas de tsx ni drizzle-kit en production)
RUN npx esbuild scripts/migrate.ts scripts/seed.ts --bundle --platform=node --target=node22 \
      --outdir=dist-scripts --external:pg-native --log-level=warning
# Aucun secret dans l'image : les variables sont fournies au démarrage
RUN rm -f .next/standalone/.env .next/standalone/.env.production

# ─── 3. Exécution ─────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/data/uploads \
    MIGRATIONS_DIR=/app/drizzle

# Utilisateur non-root ; dossier des photos (monté en volume)
RUN groupadd --system --gid 1001 app \
 && useradd --system --uid 1001 --gid app --home /app app \
 && mkdir -p /data/uploads \
 && chown -R app:app /data

COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/drizzle ./drizzle
COPY --from=build --chown=app:app /app/dist-scripts ./scripts
COPY --chown=app:app deploy/entrypoint.sh ./entrypoint.sh

USER app
VOLUME ["/data/uploads"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

# Migrations + données de départ (idempotent), puis serveur
ENTRYPOINT ["sh", "/app/entrypoint.sh"]
