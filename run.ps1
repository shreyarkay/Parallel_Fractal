# run.ps1 - runs the project inside the virtual environment.
#   run.bat                      everything: build, images, benchmark, report (opens in browser)
#   run.bat --preset quick       smaller/faster run
#   run.bat render               only the images
#   run.bat check | build | bench | report | clean
Set-Location $PSScriptRoot
$venvPy = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy)) {
    Write-Host "Not set up yet - run setup.bat first." -ForegroundColor Red
    exit 1
}
& $venvPy tools\hpc.py @args
exit $LASTEXITCODE
