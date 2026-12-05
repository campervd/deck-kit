# Thin wrapper: the logic is in tools/cli/new-deck.mjs, the same as `npm run new-deck`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\new-deck.mjs') @args
exit $LASTEXITCODE
