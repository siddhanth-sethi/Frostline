#!/usr/bin/env bash
# SERVER S4 with real processes, inside the dev image:
#   1. 200,000 payments into one engine and into four shards give identical traces.
#   2. A shard killed -9 while the cluster is being loaded loses nothing acknowledged.
#   3. While it is down, a trace is either complete or refused, never partial.
set -euo pipefail
BUILD=${BUILD_ROOT:-/build}/gcc
cmake -S engine -B "$BUILD" -G Ninja -DCMAKE_CXX_COMPILER=g++ >/dev/null
cmake --build "$BUILD" --target frostline-engine loadgen >/dev/null

DATA=$(mktemp -d)
SEED=${FROST_SEED:-5}
ONE=127.0.0.1:50100
CLUSTER=127.0.0.1:50110
declare -a PIDS=()
SHARD_PID=()
trap 'kill -9 "${PIDS[@]}" 2>/dev/null || true; rm -rf "$DATA"' EXIT

engine() { "$BUILD/frostline-engine" "$@" 2>>"$DATA/log" & PIDS+=("$!"); LAST=$!; }
start_shard() {
  engine --role shard --shard-id "$1" --shards 4 --listen "127.0.0.1:5012$1" --data "$DATA/shard$1"
  SHARD_PID[$1]=$LAST
}
load() { "$BUILD/loadgen" --seed "$SEED" "$@"; }

engine --listen "$ONE" --data "$DATA/one"
for i in 0 1 2 3; do start_shard $i; done
engine --role coordinator --listen "$CLUSTER" --peers 127.0.0.1:50120,127.0.0.1:50121,127.0.0.1:50122,127.0.0.1:50123

echo "== 200,000 payments into one engine and into four shards"
load --target "$ONE" --count 200000 --streams 1
load --target "$CLUSTER" --count 200000 --streams 1
A=$(load --target "$ONE" --stats yes); B=$(load --target "$CLUSTER" --stats yes)
echo "one:     $A"; echo "cluster: $B"
[ "$A" = "$B" ] || { echo "the cluster does not hold the same ledger" >&2; exit 1; }
load --target "$CLUSTER" --compare "$ONE" --traces 200

echo "== a shard down: complete or refused, never partial"
kill -9 "${SHARD_PID[2]}"; wait "${SHARD_PID[2]}" 2>/dev/null || true
load --target "$CLUSTER" --compare "$ONE" --traces 20 --allow-unavailable yes
start_shard 2

echo "== a shard killed while payments are arriving"
load --target "$CLUSTER" --count 600000 --ack-file "$DATA/ack" >"$DATA/load.out" 2>&1 &
LOAD=$!
# Kill it once some of this load is in, and bring it back three seconds later.
for _ in $(seq 1 200); do [ -s "$DATA/ack" ] && break; sleep 0.02; done
kill -9 "${SHARD_PID[1]}"; wait "${SHARD_PID[1]}" 2>/dev/null || true
AT_KILL=$(cat "$DATA/ack")
sleep 3
kill -0 "$LOAD" 2>/dev/null || { cat "$DATA/load.out"; echo "the load finished or failed before the shard came back" >&2; exit 1; }
start_shard 1
wait "$LOAD" || { cat "$DATA/load.out"; echo "the load failed" >&2; exit 1; }
ACKED=$(cat "$DATA/ack")
read -r STATE COUNT HASH VERIFIED < <(load --target "$CLUSTER" --stats yes)
EXPECTED=$(load --hash "$COUNT")
echo "killed at $AT_KILL acknowledged; now $ACKED acknowledged, $COUNT held, $VERIFIED"
[ "$AT_KILL" -lt "$ACKED" ] || { echo "the shard was not killed during the load" >&2; exit 1; }
[ "$COUNT" -eq "$ACKED" ] || { echo "acknowledged $ACKED but holds $COUNT" >&2; exit 1; }
[ "$HASH" = "$EXPECTED" ] || { echo "not the first $COUNT payments" >&2; exit 1; }
[ "$VERIFIED" = verified ] || { echo "recovery did not verify" >&2; exit 1; }
echo "cluster test passed"
