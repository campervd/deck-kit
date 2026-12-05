#!/bin/sh
# Thin wrapper: the logic is in tools/cli/new-deck.mjs, the same as `npm run new-deck`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/new-deck.mjs" "$@"
