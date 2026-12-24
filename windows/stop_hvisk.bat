@echo off
REM Stops Hvisk. Checks first that it really is Hvisk answering on port 8787.
powershell -NoProfile -Command "try{$r=Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8787/ -TimeoutSec 2}catch{exit 0};if($r.Content -match '<title>Hvisk</title>'){Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8787 -State Listen | ForEach-Object{Stop-Process -Id $_.OwningProcess -Force};Write-Host '[Hvisk] Stopped.'}"
exit /b 0
