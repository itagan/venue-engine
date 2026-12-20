#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Use the existing local dist to measure the exact package under test.
export VENUE_MOBILE=1 VENUE_CURVED=1 VENUE_MIXED=1 VENUE_CONTINUOUS=1 VENUE_GATE=1
for n in 50000 100000; do
  export VENUE_SIZE=$n
  VENUE_OVERVIEW=1 VENUE_ATLAS=1 VENUE_SWITCH=1 VENUE_RESTORE=1 node tests/sdk-pack.mjs
  node tests/sdk-pack.mjs
done
