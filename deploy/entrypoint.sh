#!/bin/sh
# Démarrage du conteneur de l'application :
# 1. migrations de la base (attend PostgreSQL) ;
# 2. données de départ idempotentes (compte principal, ville, espèces) ;
# 3. serveur Next.js.
set -e

node /app/scripts/migrate.js

if [ -n "${SEED_ADMIN_EMAIL:-}" ] && [ -n "${SEED_ADMIN_PASSWORD:-}" ]; then
  node /app/scripts/seed.js
else
  echo "SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD absents : données de départ non créées."
fi

exec node /app/server.js
