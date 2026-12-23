@echo off
REM ZynoX Hive - live system starter (Windows)
REM Starts the hive server and Hvisk in the background and opens the dashboard.
setlocal
call "%~dp0start_hvisk.bat"
cd /d "%~dp0.."

REM Already running? Just open the dashboard.
powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing http://localhost:7474/api/status -TimeoutSec 2)|Out-Null;exit 0}catch{exit 1}"
if %errorlevel%==0 goto open

REM First run: make a private Python environment and install what the hive needs.
if not exist ".venv\Scripts\pythonw.exe" (
  echo [ZynoX] First start: setting up Python. This can take a few minutes, please wait...
  py -3 -m venv .venv || python -m venv .venv
  ".venv\Scripts\python.exe" -m pip install --quiet -r requirements.txt
)

if not exist ".env" (
  if exist "env" copy /y "env" ".env" >nul
  echo [ZynoX] Put your real ANTHROPIC_API_KEY and ZYNOX_PASSWORD in "%cd%\.env"
)

echo [ZynoX] Starting hive on http://localhost:7474 ...
set PORT=7474
start "ZynoX Hive" /min ".venv\Scripts\pythonw.exe" zynox_server.py

REM Wait up to 20 s for the server to come up
for /l %%i in (1,1,20) do (
  powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing http://localhost:7474/api/status -TimeoutSec 1)|Out-Null;exit 0}catch{exit 1}"
  if not errorlevel 1 goto open
  timeout /t 1 /nobreak >nul
)

:open
start "" http://localhost:7474
endlocal
