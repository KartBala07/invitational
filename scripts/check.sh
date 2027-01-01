#!/usr/bin/env bash
# Run every check at the same time. Prints the log of anything that failed.
set -u
cd "$(dirname "$0")/.."
logs=$(mktemp -d); trap 'rm -rf "$logs"' EXIT
names=(lint typecheck test build); pids=()
for n in "${names[@]}"; do bun run "$n" >"$logs/$n" 2>&1 & pids+=($!); done
status=0
for i in "${!names[@]}"; do
  if wait "${pids[$i]}"; then echo "ok    ${names[$i]}"; else echo "FAIL  ${names[$i]}"; cat "$logs/${names[$i]}"; status=1; fi
done
exit $status
