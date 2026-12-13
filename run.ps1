# TerrainMatch launcher for Windows PowerShell.
# First run creates .venv and installs dependencies; later runs start straight away.
#   .\run.ps1            start the application
#   .\run.ps1 -Setup     (re)install dependencies only
param([switch]$Setup)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$py = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $py) -or $Setup) {
    Write-Host 'Creating virtual environment and installing dependencies...'
    if (-not (Test-Path $py)) { py -3 -m venv .venv }
    & $py -m pip install --upgrade pip
    & $py -m pip install -r requirements.txt
    if ($Setup) { exit 0 }
}
& $py run.py @args
