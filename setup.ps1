# setup.ps1 - one-time setup on Windows (no admin rights needed).
#   1. Python virtual environment in .venv with numpy / matplotlib / pillow
#   2. C++ compiler with OpenMP: uses an existing g++, otherwise downloads a
#      portable GCC (WinLibs, MinGW-w64) into .tools\ - nothing is installed system-wide
#   3. Optional: Microsoft MPI (needs admin, asked separately)
#   4. Builds the programs
#
# Usage:  setup.bat            (or)  powershell -ExecutionPolicy Bypass -File setup.ps1
#         setup.bat -Yes       answer yes to the compiler download
#         setup.bat -WithMPI   also install Microsoft MPI via winget
param([switch]$Yes, [switch]$WithMPI)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes downloads much faster in Windows PowerShell
Set-Location $PSScriptRoot

function Confirm-Step($question, $default = $true) {
    if ($Yes) { return $default }
    $hint = if ($default) { '[Y/n]' } else { '[y/N]' }
    $a = Read-Host "$question $hint"
    if ($a -eq '') { return $default }
    return $a -match '^[yY]'
}

# ---------------------------------------------------------------- Python --
Write-Host "`n== 1/4  Python virtual environment" -ForegroundColor Cyan
$py = $null
foreach ($cand in @(@('py', '-3'), @('python'), @('python3'))) {
    try {
        $exe = $cand[0]; $rest = @($cand | Select-Object -Skip 1)
        $ok = & $exe @rest -c "import sys; print(sys.version_info >= (3, 9))" 2>$null
        if ($ok -eq 'True') { $py = $cand; break }
    } catch { }
}
if (-not $py) {
    Write-Host "Python 3.9+ not found. Install it (tick 'Add python.exe to PATH'), then run setup again:" -ForegroundColor Red
    Write-Host "  winget install -e --id Python.Python.3.12    or    https://www.python.org/downloads/"
    exit 1
}
$venvPy = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) {
    $exe = $py[0]; $rest = @($py | Select-Object -Skip 1)
    & $exe @rest -m venv .venv
    if ($LASTEXITCODE) { throw "could not create .venv" }
}
& $venvPy -m pip install --disable-pip-version-check -q -r requirements.txt
if ($LASTEXITCODE) { throw "pip install failed" }
Write-Host "  OK  .venv ready"

# -------------------------------------------------------------- compiler --
Write-Host "`n== 2/4  C++ compiler with OpenMP" -ForegroundColor Cyan
$gxx = & $venvPy -c "import sys; sys.path.insert(0, 'tools'); import hpc; print(hpc.find_cxx() or '')"
if ($gxx) {
    Write-Host "  OK  $gxx"
} else {
    Write-Host "  No suitable g++ found."
    if (-not (Confirm-Step "  Download portable GCC (WinLibs MinGW-w64, about 250 MB download) into .tools\ ?")) {
        Write-Host "  Skipped. Install MSYS2 + g++ yourself (see README) and run setup again." -ForegroundColor Yellow
        exit 1
    }
    New-Item -ItemType Directory -Force .tools | Out-Null
    $rel = Invoke-RestMethod 'https://api.github.com/repos/brechtsanders/winlibs_mingw/releases/latest' `
        -Headers @{ 'User-Agent' = 'hpc-fractal-setup' }
    $asset = $rel.assets | Where-Object {
        $_.name -match '^winlibs-x86_64-posix-seh-gcc-.*-mingw-w64ucrt-.*\.zip$' -and $_.name -notmatch 'llvm'
    } | Select-Object -First 1
    if (-not $asset) { throw "could not find a WinLibs zip in release $($rel.tag_name)" }
    $zip = Join-Path '.tools' $asset.name
    Write-Host "  downloading $($asset.name) ($([math]::Round($asset.size / 1MB)) MB) ..."
    Invoke-WebRequest $asset.browser_download_url -OutFile $zip -UseBasicParsing
    Write-Host "  extracting ..."
    if (Test-Path .tools\mingw64) { Remove-Item -Recurse -Force .tools\mingw64 }
    tar -xf $zip -C .tools
    if ($LASTEXITCODE) { Expand-Archive $zip -DestinationPath .tools -Force }
    Remove-Item $zip
    if (-not (Test-Path .tools\mingw64\bin\g++.exe)) { throw "extraction failed: .tools\mingw64\bin\g++.exe missing" }
    Write-Host "  OK  .tools\mingw64\bin\g++.exe"
}

# ------------------------------------------------------------------- MPI --
Write-Host "`n== 3/4  MPI (optional)" -ForegroundColor Cyan
$hasMpi = & $venvPy -c "import sys; sys.path.insert(0, 'tools'); import hpc; print(bool(hpc.find_mpi(hpc.find_cxx())))"
if ($hasMpi -eq 'True') {
    Write-Host "  OK  Microsoft MPI found"
} elseif ($WithMPI -or (-not $Yes -and (Confirm-Step "  Install Microsoft MPI with winget (needs admin approval)?" $false))) {
    winget install -e --id Microsoft.msmpi --accept-package-agreements --accept-source-agreements
    winget install -e --id Microsoft.msmpisdk --accept-package-agreements --accept-source-agreements
    Write-Host "  Installed. Open a NEW terminal and run setup again so the MPI paths are picked up." -ForegroundColor Yellow
} else {
    Write-Host "  Skipped (the OpenMP part works without it; run 'setup.bat -WithMPI' later to add it)."
}

# ----------------------------------------------------------------- build --
Write-Host "`n== 4/4  Build" -ForegroundColor Cyan
& $venvPy tools\hpc.py build
if ($LASTEXITCODE) { exit 1 }
& $venvPy tools\hpc.py check
Write-Host "`nSetup complete. Now run:  run.bat   (quick test: run.bat --preset quick)" -ForegroundColor Green
