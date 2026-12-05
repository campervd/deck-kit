#!/bin/sh
# Thin wrapper: the logic is in tools/cli/doctor.mjs, the same as `npm run doctor`. Arguments pass through unchanged.
exec node "$(dirname "$0")/tools/cli/doctor.mjs" "$@"
