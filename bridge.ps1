# Thin wrapper: the logic is in tools/cli/bridge.mjs, the same as `npm run bridge`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\bridge.mjs') @args
exit $LASTEXITCODE
