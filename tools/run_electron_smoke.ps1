$ErrorActionPreference = "Stop"
$env:ELECTRON_SMOKE_TEST = "1"

$root = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $root "node_modules\electron\dist\electron.exe"
$main = Join-Path $root "electron\main.cjs"

& $electron $main
exit $LASTEXITCODE
