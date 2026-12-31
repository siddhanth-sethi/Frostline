#!/usr/bin/env bash
# Runs a command in the engine dev image with the repo at /src.
# Build output lives in a named volume, so nothing root-owned lands in the repo.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
exec docker run --rm --security-opt seccomp=unconfined \
  -v "$ROOT":/src -v frostline-build:/build -w /src \
  frostline-engine-dev "$@"
