#!/usr/bin/env bash
# T20: every page of a running site answers, the engine loads, and the demo reaches step 6
# with the right amounts. usage: scripts/smoke.sh <url>
set -euo pipefail
[ $# -eq 1 ] || { echo "usage: scripts/smoke.sh <url>" >&2; exit 2; }
cd "$(dirname "$0")/.."
SITE_URL="${1%/}/" npm run test -w e2e -- --project=chromium smoke.spec.ts
