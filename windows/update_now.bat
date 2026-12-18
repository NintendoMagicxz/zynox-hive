@echo off
REM Oppdater Nintendia med en gang (uten a vente pa neste time).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0nintendia_autoupdate.ps1"
pause
