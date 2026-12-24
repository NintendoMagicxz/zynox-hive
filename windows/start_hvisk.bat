@echo off
REM Starts Hvisk (private messages) hidden on http://localhost:8787, this PC only.
setlocal
cd /d "%~dp0..\hvisk"

REM Already running? Nothing to do.
powershell -NoProfile -Command "try{if((Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8787/ -TimeoutSec 2).Content -match '<title>Hvisk</title>'){exit 0}}catch{};exit 1"
if not errorlevel 1 exit /b 0

where node >nul 2>nul
if errorlevel 1 (
  echo [Hvisk] Not started: install Node.js 20 or newer from https://nodejs.org
  exit /b 0
)
node -e "process.exit(parseInt(process.versions.node) < 20 ? 1 : 0)"
if errorlevel 1 (
  echo [Hvisk] Not started: Node.js is too old. Install version 20 or newer from https://nodejs.org
  exit /b 0
)

echo [Hvisk] Starting on http://localhost:8787 ...
set HOST=127.0.0.1
set PORT=8787
powershell -NoProfile -Command "Start-Process node -ArgumentList 'server.js' -WindowStyle Hidden"
exit /b 0
