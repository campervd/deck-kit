#!/bin/sh
# Thin wrapper: the logic is in tools/cli/bridge.mjs, the same as `npm run bridge`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/bridge.mjs" "$@"
