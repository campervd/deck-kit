# Thin wrapper: the logic is in tools/cli/setup.mjs, the same as `npm run setup`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\setup.mjs') @args
exit $LASTEXITCODE
