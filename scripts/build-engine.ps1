# Rebuilds engine\multiview-engine.exe from source: go2rtc 1.11.0 plus engine\patches.
# Needs Git and Go 1.26 or newer:  winget install Git.Git GoLang.Go

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$source = Join-Path $root 'engine\src'

foreach ($tool in 'git', 'go') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool is not installed. Run: winget install Git.Git GoLang.Go"
    }
}

function Invoke-Tool([string]$Tool, [string[]]$Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool $($Arguments[0]) failed" }
}

if (-not (Test-Path $source)) {
    # The patches have Unix line ends, so the source must keep them too.
    Invoke-Tool git @('-c', 'core.autocrlf=false', '-c', 'advice.detachedHead=false', 'clone', '--depth', '1', '--branch', 'v1.11.0',
        '--config', 'core.autocrlf=false', 'https://github.com/AlexxIT/go2rtc.git', $source)
    foreach ($patch in Get-ChildItem (Join-Path $root 'engine\patches') -Filter *.patch | Sort-Object Name) {
        Invoke-Tool git @('-C', $source, '-c', 'user.name=multiview', '-c', 'user.email=multiview@localhost', 'am', $patch.FullName)
    }
}

# The page and the settings go into the program, so that one file is enough to run it.
$files = Join-Path $source 'internal\multiview\files'
Remove-Item (Join-Path $files 'web') -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $root 'web') (Join-Path $files 'web') -Recurse
Copy-Item (Join-Path $root 'engine\config.*.yaml'), (Join-Path $root 'version') $files -Force

Push-Location $source
try {
    Invoke-Tool go @('test', './internal/multiview', './internal/xiaomi', './internal/streams', './pkg/xiaomi/...')
    $env:CGO_ENABLED = '0'
    # windowsgui: no console window. The app shows an icon beside the clock instead.
    Invoke-Tool go @('build', '-trimpath', '-ldflags', '-s -w -H=windowsgui', '-o', (Join-Path $root 'engine\multiview-engine.exe'), '.')
} finally {
    Pop-Location
}
Write-Host 'Built engine\multiview-engine.exe. Started on its own, it runs the whole app.'
