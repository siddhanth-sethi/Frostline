#!/usr/bin/env bash
# Waits for every GitHub Actions run on this commit. Fails if one failed.
set -euo pipefail
SHA=$(git rev-parse HEAD); IDS=""
for _ in $(seq 1 30); do
  IDS=$(gh run list --commit "$SHA" --json databaseId --jq '.[].databaseId')
  [ -n "$IDS" ] && break
  sleep 5
done
[ -n "$IDS" ] || { echo "No run found for $SHA" >&2; exit 1; }
for id in $IDS; do gh run watch "$id" --exit-status; done
