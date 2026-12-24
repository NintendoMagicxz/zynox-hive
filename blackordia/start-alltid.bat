@echo off
REM Starts Blackordia now and at every login, and restarts it if it stops.
title Blackordia
cd /d "%~dp0"
if not exist Blackordia.exe (echo Fant ikke Blackordia.exe i denne mappen. & pause & exit /b 1)
set "TARGET=%~f0"
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Blackordia.lnk"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK);$s.TargetPath=$env:TARGET;$s.WorkingDirectory=(Split-Path $env:TARGET);$s.WindowStyle=7;$s.Save()"

:run
Blackordia.exe
if %errorlevel%==3 exit /b 3
echo Blackordia stoppet. Starter igjen om 10 sekunder. Lukk vinduet for aa avslutte.
powershell -NoProfile -Command "Start-Sleep 10"
goto run
