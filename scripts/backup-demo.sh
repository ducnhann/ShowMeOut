#!/bin/sh
# Dumps the databases of compose.demo.yaml into /backups. Runs in the backup service once a day and before every deployment.
set -eu
umask 077
at=$(date -u +%Y%m%dT%H%M%SZ)
pg='-h 127.0.0.1 -U postgres'
# A first deployment that stopped half way may not have all of them yet.
names=$(psql $pg -Atc "SELECT datname FROM pg_database WHERE datname IN ('showmeout','showmeout_retailer','demo_shop')")
for db in $names; do pg_dump $pg -Fc -f "/backups/$db-$at.partial" "$db"; done
for db in $names; do
  # Readable by whoever owns the folder on the host, and by nobody else.
  chown "$(stat -c %u:%g /backups)" "/backups/$db-$at.partial"
  mv "/backups/$db-$at.partial" "/backups/$db-$at.dump"
done
find /backups -name '*.dump' -mtime +7 -delete
find /backups -name '*.partial' -mtime +1 -delete
echo "backup $at complete"
