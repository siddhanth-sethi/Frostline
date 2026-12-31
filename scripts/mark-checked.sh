#!/usr/bin/env bash
# Last step of make check: remember which commit passed, so pre-push lets it out.
set -euo pipefail
if [ -n "$(git status --porcelain)" ]; then
  echo "make check passed, but there are uncommitted files, so this is not marked as checked:" >&2
  git status --short >&2
  exit 0
fi
git rev-parse HEAD > .check-passed
echo "Checked commit $(git rev-parse --short HEAD)."
