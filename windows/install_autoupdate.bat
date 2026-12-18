@echo off
REM Nintendia Autoupdate: sjekker GitHub hver time og ved innlogging, og oppdaterer Hive + OneDrive\Nintendia.
set "PS1=%~dp0nintendia_autoupdate.ps1"
set "CMD=powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%PS1%\""
schtasks /create /f /tn "Nintendia Autoupdate" /sc hourly /tr "%CMD%" >nul
schtasks /create /f /tn "Nintendia Autoupdate (innlogging)" /sc onlogon /delay 0002:00 /tr "%CMD%" >nul 2>&1
echo [Nintendia] Autoupdate er PA. Sjekker hver time og ved innlogging.
echo [Nintendia] Kjorer forste oppdatering na...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS1%" -Force
pause
