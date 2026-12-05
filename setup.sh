#!/bin/sh
# Thin wrapper: the logic is in tools/cli/setup.mjs, the same as `npm run setup`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/setup.mjs" "$@"
