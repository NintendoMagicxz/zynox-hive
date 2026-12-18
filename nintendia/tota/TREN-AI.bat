@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js mangler. Last ned fra https://nodejs.org og prov igjen. & pause & exit /b)
echo TotA AI-trening - trykk Ctrl+C for aa stoppe og lagre.
node train.js --forever
pause
