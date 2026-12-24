$ErrorActionPreference = 'Stop'
Write-Host 'XEROX SKYRUN — setup' -ForegroundColor Cyan
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js is missing. Install the LTS version from https://nodejs.org/ (20.19+ or 22.12+), then reopen PowerShell.' -ForegroundColor Yellow
  exit 1
}
$nodeVersion = (node --version).TrimStart('v').Split('.')
$major = [int]$nodeVersion[0]; $minor = [int]$nodeVersion[1]
if (($major -eq 20 -and $minor -lt 19) -or ($major -eq 22 -and $minor -lt 12) -or ($major -lt 20) -or ($major -eq 21)) {
  Write-Host 'Use Node.js 20.19+ or 22.12+. Download LTS from https://nodejs.org/.' -ForegroundColor Yellow
  exit 1
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Write-Host 'npm was not found. Reinstall the official Node.js LTS distribution.' -ForegroundColor Yellow; exit 1 }
Set-Location (Join-Path $PSScriptRoot '..')
Write-Host "Node $(node --version) / npm $(npm --version)" -ForegroundColor Green
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host 'Ready. Run .\scripts\start.ps1' -ForegroundColor Green
