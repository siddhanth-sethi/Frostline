#!/usr/bin/env bash
# Runs every fuzz target for FUZZ_SECONDS each (default 30). Runs inside the dev image.
set -euo pipefail
SECONDS_EACH=${1:-30}
BUILD=${BUILD_ROOT:-/build}/fuzz
cmake -S engine -B "$BUILD" -G Ninja -DCMAKE_CXX_COMPILER=clang++ -DFROST_FUZZ=ON >/dev/null
TARGETS="trace_fuzz wal_fuzz"
for target in $TARGETS; do
  cmake --build "$BUILD" --target "$target"
  mkdir -p "$BUILD/corpus/$target"
  echo "== $target for ${SECONDS_EACH}s"
  "$BUILD/$target" -max_total_time="$SECONDS_EACH" -max_len=1024 -timeout=10 \
    -artifact_prefix="$BUILD/" -print_final_stats=1 "$BUILD/corpus/$target" 2>&1 |
    grep -E 'check failed|ERROR|SUMMARY|number_of_executed_units|Test unit written|^Base64|DONE'
done
