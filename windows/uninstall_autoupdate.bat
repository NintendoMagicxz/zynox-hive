@echo off
schtasks /delete /f /tn "Nintendia Autoupdate" >nul 2>&1
schtasks /delete /f /tn "Nintendia Autoupdate (innlogging)" >nul 2>&1
echo [Nintendia] Autoupdate er AV.
pause
