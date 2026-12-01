param([string]$Compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe")
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath $Compiler)) { throw "Inno Setup compiler missing: $Compiler. Install Inno Setup 6 or pass -Compiler." }
& (Join-Path $root 'tree-app\launcher\build-launcher.ps1')
$packageJson = & node (Join-Path $PSScriptRoot 'package-files.js')
if ($LASTEXITCODE -ne 0) { throw 'Package preparation failed.' }
$package = $packageJson | ConvertFrom-Json
& $Compiler (Join-Path $PSScriptRoot 'KinshipAtlas.iss')
if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }
$installers = Get-Item (Join-Path $root "dist\KinshipAtlas-Setup-$($package.version).exe")
& node (Join-Path $PSScriptRoot 'write-checksums.js')
if ($LASTEXITCODE -ne 0) { throw 'Checksum generation failed.' }
