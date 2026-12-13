#!/bin/sh
# Runs the public demo on its host:
#   sh scripts/deploy-demo.sh                      deploy the checked-out commit
#   sh scripts/deploy-demo.sh rollback <release>   go back to the program of an earlier deployment, database unchanged
#   sh scripts/deploy-demo.sh restore <time>       put the databases of one backup back, such as 20261214T020000Z
set -eu
cd "$(dirname "$0")/.."
[ -f .env.demo ] || { echo 'Run first: sh scripts/init-demo-env.sh' >&2; exit 1; }
[ "$(stat -c %a .env.demo)" = 600 ] || { echo 'Run: chmod 600 .env.demo' >&2; exit 1; }
# Nobody else on the host can read the dumps.
mkdir -p backups && chmod 700 backups
compose() { docker compose --env-file .env.demo -f compose.demo.yaml "$@"; }
programs='retailer client api worker portal adapter'
case "${1:-}" in
rollback)
  RELEASE=${2:?Give the release to go back to. List them with: docker images showmeout-demo}
  export RELEASE
  docker image inspect "showmeout-demo:$RELEASE" >/dev/null
  # No setup: an older program must not replay its migrations over a newer database.
  compose up -d --no-build --no-deps --force-recreate $programs proxy backup
  ;;
restore)
  at=${2:?Give the time in the names of the dumps. List them with: ls backups}
  [ -f "backups/showmeout-$at.dump" ] || { echo "backups/showmeout-$at.dump does not exist" >&2; exit 1; }
  echo 'Databases in this backup:' && ls backups/*-"$at".dump
  compose up -d --wait --force-recreate net postgres
  compose stop $programs
  compose run --rm --no-deps --entrypoint sh backup /scripts/restore-demo.sh "$at" || {
    echo 'The restore stopped. Databases not named as restored above are unchanged. Deploy to start the programs again.' >&2; exit 1; }
  echo 'The programs are stopped. Start them with a deployment, or with rollback <release> if this backup is older than the last migration.'
  exit 0
  ;;
'')
  [ -z "$(git status --porcelain --untracked-files=no)" ] || { echo 'Commit or discard local changes first.' >&2; exit 1; }
  RELEASE=$(git rev-parse --short=12 HEAD)
  export RELEASE
  compose build setup
  # Keep the databases as they are before this release's migrations. Without a dump nothing is deployed.
  if docker volume inspect showmeout-demo_postgres >/dev/null 2>&1; then
    compose up -d --wait --force-recreate net postgres
    compose run --rm --no-deps --entrypoint sh backup /scripts/backup-demo.sh
    echo 'To undo this deployment later, restore the backup named above, then roll back.'
  fi
  # Everything is created again, so a changed proxy file is read and no service keeps a network that is gone.
  compose up -d --no-build --force-recreate
  compose logs --no-log-prefix setup | tail -n 5
  ;;
*) echo 'Unknown command' >&2; exit 1 ;;
esac
echo "Release $RELEASE"
compose ps -a
