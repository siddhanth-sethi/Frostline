#!/usr/bin/env bash
# What makes a slow trace slow, and a second workload closer to real use. Runs inside the dev
# image with an optimised build and writes build/trails.txt.
#   usage: scripts/bench-trails.sh [payments]
set -euo pipefail
PAYMENTS=${1:-10000000}
BUILD=${BUILD_ROOT:-/build}/release
cmake -S engine -B "$BUILD" -G Ninja -DCMAKE_CXX_COMPILER=g++ -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build "$BUILD" --target bench >/dev/null
mkdir -p build
OUT=build/trails.txt
: >"$OUT"
run() { # run <prefix> <bench arguments...>
  local prefix=$1
  shift
  echo "== bench $*"
  "$BUILD/bench" "$@" | sed "s/^/$prefix./" | tee -a "$OUT"
}
run few_accounts trails "$PAYMENTS" 20000
run many_accounts trails "$PAYMENTS" 2000000
run many_accounts_rules trace "$PAYMENTS" 2000000
