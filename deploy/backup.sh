#!/bin/sh
# Sauvegarde quotidienne : base (pg_dump compressé) + archive des photos.
# Rotation : les fichiers de plus de BACKUP_KEEP_DAYS jours (30 par défaut) sont supprimés.
#
#   sh /backup.sh        boucle : une sauvegarde par jour à BACKUP_TIME (02:30 par défaut, fuseau TZ)
#   sh /backup.sh now    une sauvegarde immédiate, puis sortie
#
# Variables : PGHOST, PGUSER, PGPASSWORD, PGDATABASE (lues par pg_dump), BACKUP_DIR (/backups),
#             PHOTOS_DIR (/data/uploads), BACKUP_TIME, BACKUP_KEEP_DAYS.
set -eu
# Les sauvegardes contiennent les données des collégiens : lisibles par root uniquement
umask 077

BACKUP_DIR="${BACKUP_DIR:-/backups}"
PHOTOS_DIR="${PHOTOS_DIR:-/data/uploads}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
AT="${BACKUP_TIME:-02:30}"

backup() {
  ts="$(date +%Y-%m-%d_%H%M)"
  mkdir -p "$BACKUP_DIR"

  # Base : format « custom » de pg_dump (compressé, restauration avec pg_restore)
  # (« || return 1 » : set -e est sans effet dans une fonction appelée avec « || »)
  pg_dump -Fc -Z 6 -f "$BACKUP_DIR/db_$ts.dump.part" || return 1
  mv "$BACKUP_DIR/db_$ts.dump.part" "$BACKUP_DIR/db_$ts.dump" || return 1

  # Photos
  if [ -d "$PHOTOS_DIR" ]; then
    tar -czf "$BACKUP_DIR/photos_$ts.tar.gz.part" -C "$(dirname "$PHOTOS_DIR")" "$(basename "$PHOTOS_DIR")" || return 1
    mv "$BACKUP_DIR/photos_$ts.tar.gz.part" "$BACKUP_DIR/photos_$ts.tar.gz" || return 1
  fi

  # Rotation
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db_*.dump' -o -name 'photos_*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
  find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.part' -mmin +600 -delete

  echo "$(date -Iseconds) sauvegarde OK : db_$ts.dump, photos_$ts.tar.gz"
}

if [ "${1:-}" = "now" ]; then
  backup || { echo "ÉCHEC de la sauvegarde" >&2; exit 1; }
  exit 0
fi

echo "Sauvegarde quotidienne programmée à $AT (fuseau ${TZ:-UTC}), conservation $KEEP_DAYS jours."
while true; do
  now="$(date +%s)"
  next="$(date -d "today $AT" +%s)"
  [ "$next" -le "$now" ] && next="$(date -d "tomorrow $AT" +%s)"
  sleep $((next - now))
  # Un échec est affiché dans les journaux (docker compose logs backup) sans arrêter la boucle
  backup || echo "$(date -Iseconds) ÉCHEC de la sauvegarde" >&2
done
