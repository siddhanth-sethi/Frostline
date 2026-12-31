#!/usr/bin/env bash
# Brings the server edition up with Docker, checks it answers, crashes it and checks it comes
# back with everything it had. usage: scripts/server-smoke.sh [cluster]
set -euo pipefail
cd "$(dirname "$0")/.."
export FROST_PORT=${FROST_PORT:-18787}
BASE=http://127.0.0.1:$FROST_PORT
PROFILE=()
if [ "${1:-}" = cluster ]; then
  PROFILE=(--profile cluster)
  export ENGINE_ADDR=coordinator:50051
fi
compose() { docker compose -p frostline-smoke "$@"; }
trap 'compose --profile cluster down -v >/dev/null 2>&1 || true' EXIT

compose ${PROFILE[@]+"${PROFILE[@]}"} up -d --build --quiet-pull >/dev/null
node scripts/server-check.mjs "$BASE"
# The Lab page itself, in a browser.
SITE_URL="$BASE/" SERVER_EDITION=1 npm run test -w e2e -- --project=chromium lab-server.spec.ts
