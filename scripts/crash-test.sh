#!/usr/bin/env bash
# SERVER S7: kill -9 the engine while it is being loaded, again and again, and check that
# nothing it acknowledged is lost. Runs inside the dev image, on a log that keeps growing.
#   usage: scripts/crash-test.sh [rounds]
set -euo pipefail
ROUNDS=${1:-20}
BUILD=${BUILD_ROOT:-/build}/gcc
cmake -S engine -B "$BUILD" -G Ninja -DCMAKE_CXX_COMPILER=g++ >/dev/null
cmake --build "$BUILD" --target frostline-engine loadgen >/dev/null

DATA=$(mktemp -d)
ACK=$DATA.ack
PORT=50099
TARGET=127.0.0.1:$PORT
SEED=${FROST_SEED:-$((RANDOM + 1))}
ENGINE=""
trap 'if [ -n "$ENGINE" ]; then kill -9 "$ENGINE" 2>/dev/null || true; fi; rm -rf "$DATA" "$ACK"' EXIT

start_engine() {
  "$BUILD/frostline-engine" --listen "$TARGET" --data "$DATA" --wal-limit-mib 4 2>>"$DATA.log" &
  ENGINE=$!
}

echo "seed $SEED (repeat with FROST_SEED=$SEED), $ROUNDS rounds"
echo 0 >"$ACK"
for round in $(seq 1 "$ROUNDS"); do
  start_engine
  "$BUILD/loadgen" --target "$TARGET" --seed "$SEED" --ack-file "$ACK" >/dev/null 2>&1 &
  LOAD=$!
  # Load for a random one to five seconds, then pull the plug.
  sleep "$((1 + RANDOM % 4)).$((RANDOM % 10))"
  kill -9 "$ENGINE"
  wait "$ENGINE" 2>/dev/null || true
  wait "$LOAD" 2>/dev/null || true
  ACKED=$(cat "$ACK")

  start_engine
  read -r STATE COUNT HASH VERIFIED < <("$BUILD/loadgen" --target "$TARGET" --stats yes)
  EXPECTED=$("$BUILD/loadgen" --seed "$SEED" --hash "$COUNT")
  kill -9 "$ENGINE"
  wait "$ENGINE" 2>/dev/null || true
  ENGINE=""

  printf 'round %2d: acknowledged %9d, recovered %9d, %s\n' "$round" "$ACKED" "$COUNT" "$VERIFIED"
  [ "$STATE" = ready ] || { echo "not ready: $STATE" >&2; exit 1; }
  [ "$COUNT" -ge "$ACKED" ] || { echo "LOST $((ACKED - COUNT)) acknowledged payments" >&2; exit 1; }
  [ "$HASH" = "$EXPECTED" ] || { echo "hash $HASH is not that of the first $COUNT payments ($EXPECTED)" >&2; exit 1; }
  [ "$VERIFIED" = verified ] || { echo "recovery did not verify" >&2; exit 1; }
done
TOTAL=$(cat "$ACK")
[ "$TOTAL" -gt 0 ] || { echo "nothing was ever acknowledged, so nothing was tested" >&2; exit 1; }
echo "crash test passed: $ROUNDS kills, $TOTAL payments acknowledged, none lost"
