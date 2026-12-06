# Stage the official unmodified Windows CLI, its notices and corresponding source.
[CmdletBinding()]
param([string]$SevenZip)
$ErrorActionPreference = 'Stop'
$release = 'https://github.com/ArtifexSoftware/ghostpdl-downloads/releases/download/gs10080'
$cachePath = Join-Path ([IO.Path]::GetTempPath()) 'wangwang-gs10080'
$target = Join-Path (Split-Path $PSScriptRoot -Parent) 'build/press-tools/ghostscript'
New-Item -ItemType Directory -Force -Path $cachePath,$target | Out-Null
function Get-VerifiedDownload($Name, $Sha256) {
    $file = Join-Path $cachePath $Name
    if (!(Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file).Hash -ne $Sha256) {
        $partial = $file + '.partial'
        & curl.exe --fail --location --retry 3 --silent --show-error --output $partial "$release/$Name"
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $partial).Hash -ne $Sha256) {
            throw "Download or SHA-256 verification failed for $Name"
        }
        Move-Item -LiteralPath $partial -Destination $file -Force
    }
    return $file
}
$archive = Get-VerifiedDownload 'gs10080w64.exe' '52a91b8bf09298788d7a57b9206127026c23eacd75405f0a131e26dc381dce50'
$source = Get-VerifiedDownload 'ghostscript-10.08.0.tar.gz' 'caf199e3f233f1290b27d0972d636f66c303355f2353309b7bfddf1edda06b3d'
if (!$SevenZip) {
    $SevenZip = (Get-Command 7z -ErrorAction SilentlyContinue).Source
    if (!$SevenZip) { $SevenZip = Join-Path $env:ProgramFiles '7-Zip/7z.exe' }
}
if (!(Test-Path -LiteralPath $SevenZip)) { throw 'Pass -SevenZip with a path to 7z.exe (NSIS support required).' }
$unpacked = Join-Path $cachePath 'extracted'
& $SevenZip x -y "-o$unpacked" $archive | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the official Windows archive.' }
$cli = Get-ChildItem -LiteralPath $unpacked -Filter gswin64c.exe -File -Recurse | Select-Object -First 1
if (!$cli) { throw 'The official archive did not contain the 64-bit CLI.' }
$engine = $cli.Directory.Parent.FullName
foreach ($part in @('bin','Resource','lib','iccprofiles','doc','LICENSE')) {
    $found = Join-Path $engine $part
    if (Test-Path -LiteralPath $found) { Copy-Item -LiteralPath $found -Destination $target -Recurse -Force }
}
Copy-Item -LiteralPath $source -Destination $target -Force
& node (Join-Path $PSScriptRoot 'stage_ghostscript_runtime.cjs') $SevenZip (Join-Path $unpacked 'vcredist_x64.exe') $cachePath $target
if ($LASTEXITCODE -ne 0) { throw 'Could not stage the application-local Visual C++ runtime.' }
$version = & (Join-Path $target 'bin/gswin64c.exe') --version
if ($LASTEXITCODE -ne 0 -or $version -ne '10.08.0') { throw 'The bundled Ghostscript CLI failed its version check.' }
Write-Output "Staged Ghostscript $version in $target"
