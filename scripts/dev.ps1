$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$VenvAlembic = Join-Path $BackendDir ".venv\Scripts\alembic.exe"
$VenvUvicorn = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Backend venv not found at $VenvPython. Create it with: cd backend; python -m venv .venv; .venv\Scripts\pip install -r requirements.txt"
    exit 1
}

if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Error "Frontend node_modules not found. Install them with: cd frontend; npm install"
    exit 1
}

Write-Host "Running Alembic migrations..."
Push-Location $BackendDir
& $VenvAlembic upgrade head
if ($LASTEXITCODE -ne 0) {
    Pop-Location
    Write-Error "Alembic migration failed."
    exit 1
}
Pop-Location

Write-Host "Starting backend on http://127.0.0.1:8000 ..."
$BackendProc = Start-Process -FilePath $VenvUvicorn `
    -ArgumentList "app.main:app", "--reload", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory $BackendDir `
    -PassThru

Write-Host "Starting frontend Vite dev server on http://localhost:5173 ..."
$FrontendProc = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev", "--", "--port", "5173" `
    -WorkingDirectory $FrontendDir `
    -PassThru

Write-Host ""
Write-Host "OmniMarket OS dev servers started:"
Write-Host "  Frontend: http://localhost:5173"
Write-Host "  Backend:  http://127.0.0.1:8000"
Write-Host "  API Docs: http://127.0.0.1:8000/docs"
Write-Host "Press Ctrl+C to stop both processes."

try {
    while (-not $BackendProc.HasExited -and -not $FrontendProc.HasExited) {
        Start-Sleep -Milliseconds 500
    }
}
finally {
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($FrontendProc -and -not $FrontendProc.HasExited) {
        Stop-Process -Id $FrontendProc.Id -Force -ErrorAction SilentlyContinue
    }
    Write-Host "Stopped dev servers."
}
