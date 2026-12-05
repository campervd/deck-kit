# Thin wrapper: the logic is in tools/cli/save-design.mjs, the same as `npm run save-design`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\save-design.mjs') @args
exit $LASTEXITCODE
