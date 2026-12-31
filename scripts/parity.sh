#!/usr/bin/env bash
# Writes build/parity.jsonl with the native engine. Runs inside the dev image.
set -euo pipefail
BUILD=${BUILD_ROOT:-/build}/gcc
cmake -S engine -B "$BUILD" -G Ninja -DCMAKE_CXX_COMPILER=g++ >/dev/null
cmake --build "$BUILD" --target parity_writer
mkdir -p build
FROST_PARITY_OUT="$PWD/build/parity.jsonl" "$BUILD/parity_writer" --gtest_brief=1
wc -l build/parity.jsonl
