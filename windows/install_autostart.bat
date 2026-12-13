@echo off
REM Makes ZynoX Hive start by itself every time you log in to Windows.
set "TARGET=%~dp0start_hive.bat"
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\ZynoX Hive.lnk"
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK);$s.TargetPath=$env:TARGET;$s.WorkingDirectory=(Split-Path $env:TARGET);$s.WindowStyle=7;$s.Description='ZynoX Hive live system';$s.Save()"
echo [ZynoX] Autostart on. Shortcut: %LNK%
call "%TARGET%"
