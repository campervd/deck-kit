#!/bin/sh
# Thin wrapper: the logic is in tools/cli/hardening.mjs, the same as `npm test`. Arguments pass through unchanged.
exec node "$(dirname "$0")/../tools/cli/hardening.mjs" "$@"
