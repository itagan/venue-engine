#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
export VENUE_GATE=1 VENUE_MOBILE=1 VENUE_CURVED=1
for n in 50000 100000;do
  VENUE_GATE=0 VENUE_SIZE=$n VENUE_PIXELS=1 node tests/sdk-pack.mjs
  VENUE_SIZE=$n VENUE_STRESS=1 node tests/sdk-pack.mjs
  VENUE_SIZE=$n VENUE_CONTINUOUS=1 node tests/sdk-pack.mjs
  VENUE_SIZE=$n VENUE_CONTINUOUS=1 VENUE_OVERVIEW=1 node tests/sdk-pack.mjs
done
VENUE_SIZE=100000 VENUE_CONTINUOUS=1 VENUE_LONG=1 VENUE_MEMORY=1 node tests/sdk-pack.mjs
