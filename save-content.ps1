# Thin wrapper: the logic is in tools/cli/save-content.mjs, the same as `npm run save-content`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\save-content.mjs') @args
exit $LASTEXITCODE
