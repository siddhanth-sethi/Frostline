#!/usr/bin/env bash
# Builds the engine and runs its tests. Runs inside the dev image.
# usage: scripts/engine-test.sh gcc|clang|asan|tsan
set -euo pipefail
KIND=${1:-gcc}
ARGS=(-DCMAKE_CXX_COMPILER=g++)
case "$KIND" in
  gcc) ;;
  clang) ARGS=(-DCMAKE_CXX_COMPILER=clang++) ;;
  # Clang's sanitizers: GCC's address sanitizer runs these tests about 50 times slower.
  asan) ARGS=(-DCMAKE_CXX_COMPILER=clang++ -DFROST_SANITIZE=address) ;;
  tsan) ARGS=(-DCMAKE_CXX_COMPILER=clang++ -DFROST_SANITIZE=thread) ;;
  *) echo "unknown kind: $KIND" >&2; exit 2 ;;
esac
BUILD=${BUILD_ROOT:-/build}/$KIND
cmake -S engine -B "$BUILD" -G Ninja "${ARGS[@]}" >/dev/null
cmake --build "$BUILD"
ctest --test-dir "$BUILD" --output-on-failure -j "$(nproc)"
