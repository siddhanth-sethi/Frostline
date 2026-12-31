#!/usr/bin/env bash
# Builds the browser engine into web/src/wasm. The output is committed, so the site builds
# without Docker. DYNAMIC_EXECUTION=0 keeps the glue code free of eval, as the site's
# content security policy requires.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
docker run --rm -v "$ROOT":/src -w /src -u "$(id -u):$(id -g)" emscripten/emsdk:7.0.5 \
  em++ -std=c++20 -O3 -flto -Wall -Wextra -Werror -Iengine/include -Iengine/third_party \
  engine/src/ledger.cpp engine/src/trace.cpp engine/src/sim.cpp engine/src/json.cpp \
  engine/src/scenarios.cpp engine/wasm/bindings.cpp \
  -lembind -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node \
  -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 -sMAXIMUM_MEMORY=2147483648 \
  -o web/src/wasm/frostline.js
ls -l web/src/wasm
