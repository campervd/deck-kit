#!/bin/sh
# Thin wrapper: the logic is in tools/cli/save-content.mjs, the same as `npm run save-content`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/save-content.mjs" "$@"
