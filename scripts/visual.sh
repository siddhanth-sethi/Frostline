#!/usr/bin/env bash
# Screenshot tests with the browser in the Playwright image. usage: scripts/visual.sh [--update-snapshots]
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('@playwright/test/package.json').version")
NAME=frostline-browser-$$
docker run -d --rm --name "$NAME" -p 127.0.0.1:3077:3077 --init "mcr.microsoft.com/playwright:v$VERSION-noble" \
  npx -y "playwright@$VERSION" run-server --port 3077 --host 0.0.0.0 >/dev/null
trap 'docker stop "$NAME" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 60); do
  docker logs "$NAME" 2>&1 | grep -q 'Listening on' && break
  sleep 2
done
docker logs "$NAME" 2>&1 | grep -q 'Listening on' || { docker logs "$NAME"; echo "browser server did not start" >&2; exit 1; }
VISUAL_BROWSER=ws://127.0.0.1:3077/ npm run test -w e2e -- --project=chromium visual.spec.ts "$@"
