#!/usr/bin/env bash
# SERVER S8. Runs inside the dev image with an optimised build and writes build/bench.txt.
#   usage: scripts/bench.sh [seconds] [payments]
set -euo pipefail
SECONDS_EACH=${1:-60}
PAYMENTS=${2:-10000000}
BUILD=${BUILD_ROOT:-/build}/release
cmake -S engine -B "$BUILD" -G Ninja -DCMAKE_CXX_COMPILER=g++ -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build "$BUILD" --target frostline-engine loadgen bench >/dev/null

# The logs go on the container's own file system, not the folder shared with the host.
DATA=/build/bench-data
rm -rf "$DATA"; mkdir -p "$DATA" build
OUT=build/bench.txt
: >"$OUT"
declare -a PIDS=()
trap 'kill -9 "${PIDS[@]}" 2>/dev/null || true; rm -rf "$DATA"' EXIT
engine() { "$BUILD/frostline-engine" "$@" 2>>"$DATA/log" & PIDS+=("$!"); }
stop() { kill -9 "${PIDS[@]}" 2>/dev/null || true; wait 2>/dev/null || true; PIDS=(); }

ingest() { # ingest <name> <target>
  local line
  line=$("$BUILD/loadgen" --target "$2" --streams 4 --batch 500 --seconds "$SECONDS_EACH")
  echo "$line"
  echo "$1=$(sed -E 's/.*: ([0-9]+) a second/\1/' <<<"$line")" >>"$OUT"
}

echo "== durable ingest, one engine"
engine --listen 127.0.0.1:50200 --data "$DATA/one"
ingest ingest_per_second 127.0.0.1:50200
stop; rm -rf "$DATA/one"

echo "== durable ingest, four shards"
for i in 0 1 2 3; do engine --role shard --shard-id $i --shards 4 --listen 127.0.0.1:5021$i --data "$DATA/shard$i"; done
engine --role coordinator --listen 127.0.0.1:50220 --peers 127.0.0.1:50210,127.0.0.1:50211,127.0.0.1:50212,127.0.0.1:50213
ingest cluster_per_second 127.0.0.1:50220
stop; rm -rf "$DATA"/shard*

echo "== recovery of $PAYMENTS payments"
"$BUILD/bench" recovery "$PAYMENTS" "$DATA/recovery" | tee -a "$OUT"
rm -rf "$DATA/recovery"

echo "== traces on $PAYMENTS payments"
"$BUILD/bench" trace "$PAYMENTS" | tee -a "$OUT"
