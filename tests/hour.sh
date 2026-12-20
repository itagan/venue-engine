#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Alternate overview and detail in the same viewer every minute. Keep partial logs.
export VENUE_CURVED=1 VENUE_MOBILE=1 VENUE_CONTINUOUS=1 VENUE_SIZE=100000
export VENUE_HOUR=1 VENUE_MEMORY=1 VENUE_GATE=1 VENUE_RESTORE=1 VENUE_MIXED=1
node tests/sdk-pack.mjs | tee "${1:-reviews/hour.log}"
