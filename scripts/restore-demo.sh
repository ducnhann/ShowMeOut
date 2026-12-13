#!/bin/sh
# Puts the databases of one backup in place of the current ones. Called by deploy-demo.sh restore, inside the backup service.
# Each dump is first restored in full under another name. Only then do the names change, and the old databases are kept.
set -eu
at=$1
pg='-h 127.0.0.1 -U postgres'
names=$(cd /backups && ls *-"$at".dump | sed "s/-$at\.dump$//")
for db in $names; do
  dropdb $pg --if-exists "${db}_new"
  createdb $pg "${db}_new"
  pg_restore $pg -d "${db}_new" --exit-on-error "/backups/$db-$at.dump"
done
now=$(date -u +%Y%m%d%H%M%S)
for db in $names; do
  if [ -n "$(psql $pg -Atc "SELECT 1 FROM pg_database WHERE datname='$db'")" ]; then
    psql $pg -q -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$db'" \
      -c "ALTER DATABASE $db RENAME TO ${db}_before_$now" >/dev/null
  fi
  psql $pg -q -v ON_ERROR_STOP=1 -c "ALTER DATABASE ${db}_new RENAME TO $db"
  echo "$db restored. The previous one, if any, is ${db}_before_$now"
done
