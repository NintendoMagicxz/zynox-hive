@echo off
REM ZynoX Discord-bot (stoppeklokke + timer)
setlocal
cd /d "%~dp0.."
if not exist ".venv\Scripts\python.exe" (
  echo [ZynoX] Setter opp Python-miljo...
  py -3 -m venv .venv || python -m venv .venv
)
".venv\Scripts\python.exe" -m pip install --quiet -r requirements.txt
if not exist ".env" if exist "env" copy /y "env" ".env" >nul
".venv\Scripts\python.exe" discord_bot\zynox_discord_bot.py
pause
endlocal
