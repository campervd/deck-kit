# Thin wrapper: the logic is in tools/cli/doctor.mjs, the same as `npm run doctor`. Arguments pass through unchanged.
& node (Join-Path $PSScriptRoot 'tools\cli\doctor.mjs') @args
exit $LASTEXITCODE
