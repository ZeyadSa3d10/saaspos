# Starts both the ASP.NET Core API (http://localhost:5080) and Vite React UI (http://localhost:5173)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting SaaS POS Backend API on http://localhost:5080 ..." -ForegroundColor Cyan
$api = Start-Process -FilePath "powershell" -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend\api'; dotnet run --urls http://localhost:5080" -PassThru

if (-not (Test-Path "$root\frontend\node_modules")) {
    Write-Host "Installing frontend packages..." -ForegroundColor Yellow
    Push-Location "$root\frontend"
    npm install
    Pop-Location
}

Write-Host "Starting SaaS POS Frontend on http://localhost:5173 ..." -ForegroundColor Green
Push-Location "$root\frontend"
try {
    npm run dev
} finally {
    Pop-Location
}
