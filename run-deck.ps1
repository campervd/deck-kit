# Thin wrapper: the logic is in tools/cli/run-deck.mjs, the same as `npm run run-deck`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\run-deck.mjs') @args
exit $LASTEXITCODE
