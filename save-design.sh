#!/bin/sh
# Thin wrapper: the logic is in tools/cli/save-design.mjs, the same as `npm run save-design`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/save-design.mjs" "$@"
