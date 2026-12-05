#!/bin/sh
# Thin wrapper: the logic is in tools/cli/run-deck.mjs, the same as `npm run run-deck`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/run-deck.mjs" "$@"
