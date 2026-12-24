@echo off
REM Starts Hvisk and the Discord bot. Close this window to stop the bot.
setlocal
cd /d "%~dp0.."
where node >nul 2>nul || (echo Installer Node.js fra https://nodejs.org og prov igjen. & pause & exit /b 1)
call "..\windows\start_hvisk.bat"
node discord\bot.js
pause
