@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Installer Node.js fra https://nodejs.org og prov igjen. & pause & exit /b)
start "" http://localhost:8787
node server.js
pause
