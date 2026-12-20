#!/usr/bin/env bash
# Only refresh the two disposable worktrees prepared for SDK integration.
set -euo pipefail
cd "$(dirname "$0")/.."
sandbox="$(cd ../.sdk-local && pwd -P)"
for repo in easy-events smart-seating-platform; do
  test "$(git -C "$sandbox/$repo" branch --show-current)" = test/sdk-local-02
done
for package in venue-engine venue-three; do
  archive="$(npm pack -w "@itagan/$package" --offline --ignore-scripts --silent --pack-destination "$sandbox")"
  for app in easy-events smart-seating-platform/apps/admin-web; do
    if [[ "$app" == easy-events && "$package" == venue-three ]]; then continue; fi
    parent="$sandbox/$app/node_modules/@itagan"
    test "$(cd "$parent" && pwd -P)" = "$parent"
    temp="$(mktemp -d "$parent/.sdk.XXXXXX")"
    tar -xzf "$sandbox/$archive" --strip-components=1 -C "$temp"
    if [[ -e "$parent/$package" ]]; then
      mv "$parent/$package" "$temp.previous"
    fi
    mv "$temp" "$parent/$package"
    echo "$app <- $archive"
  done
done
# Vite caches the previous Worker dependency graph even after replacing node_modules.
# Restart the sandbox dev server using its watched config without modifying file content.
config="$sandbox/smart-seating-platform/apps/admin-web/sdk-validation/vite.config.mjs"
if [[ -f "$config" && ! -L "$config" ]]; then touch "$config"; fi
