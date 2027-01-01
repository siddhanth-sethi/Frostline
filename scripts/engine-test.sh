#!/usr/bin/env bash
# Builds the engine and runs its tests. Runs inside the dev image.
# usage: scripts/engine-test.sh gcc|clang|asan|tsan|coverage
set -euo pipefail
KIND=${1:-gcc}
ARGS=(-DCMAKE_CXX_COMPILER=g++)
case "$KIND" in
  gcc) ;;
  clang) ARGS=(-DCMAKE_CXX_COMPILER=clang++) ;;
  # Clang's sanitizers: GCC's address sanitizer runs these tests about 50 times slower.
  asan) ARGS=(-DCMAKE_CXX_COMPILER=clang++ -DFROST_SANITIZE=address) ;;
  tsan) ARGS=(-DCMAKE_CXX_COMPILER=clang++ -DFROST_SANITIZE=thread) ;;
  coverage) ARGS+=(-DFROST_COVERAGE=ON) ;;
  *) echo "unknown kind: $KIND" >&2; exit 2 ;;
esac
BUILD=${BUILD_ROOT:-/build}/$KIND
# Old counters would be added to this run's, so coverage starts from nothing.
[ "$KIND" = coverage ] && rm -rf "$BUILD"
cmake -S engine -B "$BUILD" -G Ninja "${ARGS[@]}" >/dev/null
cmake --build "$BUILD"
# A misspelled option is silently ignored, and the tests would then pass without the sanitizer.
case "$KIND" in
  asan | tsan)
    # grep reads to the end: stopping early would break the pipe and look like a failure.
    nm "$BUILD/engine_tests" | grep " __${KIND}_init" >/dev/null ||
      { echo "$KIND was asked for, but the sanitizer is not in the build" >&2; exit 1; }
    ;;
esac
ctest --test-dir "$BUILD" --output-on-failure -j "$(nproc)"

if [ "$KIND" = coverage ]; then
  gcovr --root . --object-directory "$BUILD" "$BUILD" --filter 'engine/src/' --filter 'engine/include/' \
    --exclude-throw-branches --exclude-unreachable-branches \
    --txt --fail-under-line 95 --fail-under-branch 90
fi
