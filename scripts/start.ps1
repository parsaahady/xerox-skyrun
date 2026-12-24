$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'Install Node.js LTS from https://nodejs.org/ first.' -ForegroundColor Yellow; exit 1 }
$v=(node --version).TrimStart('v').Split('.'); $major=[int]$v[0]; $minor=[int]$v[1]
if (($major -eq 20 -and $minor -lt 19) -or ($major -eq 22 -and $minor -lt 12) -or ($major -lt 20) -or ($major -eq 21)) { Write-Host 'Use Node.js 20.19+ or 22.12+ from https://nodejs.org/.' -ForegroundColor Yellow; exit 1 }
if (-not (Test-Path 'node_modules')) { npm install; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
Write-Host 'XEROX SKYRUN — http://localhost:5173' -ForegroundColor Cyan
npm run dev -- --open
