# Thin wrapper: the logic is in tools/cli/hardening.mjs, the same as `npm test`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot '..\tools\cli\hardening.mjs') @args
exit $LASTEXITCODE
