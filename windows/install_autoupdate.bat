@echo off
REM Nintendia Autoupdate: sjekker GitHub hver time og ved innlogging, og oppdaterer Hive + OneDrive\Nintendia.
set "PS1=%~dp0nintendia_autoupdate.ps1"
set "CMD=powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%PS1%\""
schtasks /create /f /tn "Nintendia Autoupdate" /sc hourly /tr "%CMD%" >nul
schtasks /create /f /tn "Nintendia Autoupdate (innlogging)" /sc onlogon /delay 0002:00 /tr "%CMD%" >nul 2>&1
echo [Nintendia] Autoupdate er PA. Sjekker hver time og ved innlogging.
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop');$o=if($env:OneDrive){$env:OneDrive}else{Join-Path $env:USERPROFILE 'OneDrive'};$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Nintendia HQ.lnk'));$s.TargetPath=(Join-Path $o 'Nintendia\Hive-oppdateringer\index.html');$s.Description='Nintendia HQ hjemmeside';$s.Save()"
echo [Nintendia] Snarvei "Nintendia HQ" lagt pa skrivebordet.
echo [Nintendia] Kjorer forste oppdatering na...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS1%" -Force
pause
