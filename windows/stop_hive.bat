@echo off
REM Stops the ZynoX Hive server (whatever is listening on port 7474).
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":7474" ^| findstr LISTENING') do taskkill /pid %%p /f >nul
echo [ZynoX] Hive stopped.
call "%~dp0stop_hvisk.bat"
