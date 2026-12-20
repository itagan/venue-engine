#!/usr/bin/env bash
# Run serially so the two browsers do not compete for the same GPU.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
for round in 1 2 3; do
  for seats in 50000 100000; do
    printf 'Round %s with %s seats\n' "$round" "$seats"
    VENUE_GATE=1 VENUE_STRESS=1 VENUE_SIZE="$seats" node tests/sdk-pack.mjs
  done
done
for seats in 50000 100000; do
  VENUE_GATE=1 VENUE_CONTINUOUS=1 VENUE_SIZE="$seats" node tests/sdk-pack.mjs
  VENUE_ATLAS=1 VENUE_SIZE="$seats" node tests/sdk-pack.mjs
  VENUE_PIXELS=1 VENUE_SIZE="$seats" node tests/sdk-pack.mjs
done
VENUE_SIZE=100000 VENUE_MEMORY=1 node tests/sdk-pack.mjs
