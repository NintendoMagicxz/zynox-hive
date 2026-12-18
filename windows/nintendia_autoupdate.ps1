# Nintendia Autoupdate - holder ZynoX Hive og Nintendia-mappa oppdatert fra GitHub.
# Kjøres av Windows Oppgaveplanlegger hver time (se install_autoupdate.bat).
# 1) Sjekker nyeste commit på main i NintendoMagicxz/zynox-hive.
# 2) Hvis ny: laster ned, oppdaterer Hive-mappa (rører aldri .env, .venv eller logger).
# 3) Kopierer nintendia\ til OneDrive\Nintendia\Hive-oppdateringer (sletter ingenting).
# 4) Starter Hive på nytt hvis den kjørte.
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$Repo   = 'NintendoMagicxz/zynox-hive'
$Branch = 'main'
$Root   = Split-Path -Parent $PSScriptRoot
$Stamp  = Join-Path $Root '.nintendia_version'
$Log    = Join-Path $Root 'nintendia_autoupdate.log'
$OneDriveRoot = if ($env:OneDrive) { $env:OneDrive } else { Join-Path $env:USERPROFILE 'OneDrive' }
$Content = Join-Path $OneDriveRoot 'Nintendia\Hive-oppdateringer'

function Log($m) { $l = "{0}  {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m; Add-Content -Path $Log -Value $l -Encoding UTF8; Write-Host $l }

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $h = @{ 'User-Agent' = 'nintendia-autoupdate' }
  $sha = (Invoke-RestMethod -Headers $h -Uri "https://api.github.com/repos/$Repo/commits/$Branch" -TimeoutSec 30).sha
  $old = if (Test-Path $Stamp) { (Get-Content $Stamp -Raw).Trim() } else { '' }
  if ($sha -eq $old -and -not $Force) { Log "Oppdatert allerede ($($sha.Substring(0,7)))"; exit 0 }

  Log "Ny versjon $($sha.Substring(0,7)) (forrige: $(if($old){$old.Substring(0,7)}else{'ingen'})) - laster ned..."
  $tmp = Join-Path $env:TEMP "nintendia-update-$($sha.Substring(0,7))"
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  New-Item -ItemType Directory $tmp | Out-Null
  $zip = Join-Path $tmp 'main.zip'
  Invoke-WebRequest -UseBasicParsing -Headers $h -Uri "https://codeload.github.com/$Repo/zip/$sha" -OutFile $zip -TimeoutSec 300
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  $src = Get-ChildItem $tmp -Directory | Select-Object -First 1

  # Var Hiven i gang? (port 7474)
  $running = $false
  try { Invoke-WebRequest -UseBasicParsing http://localhost:7474/api/status -TimeoutSec 2 | Out-Null; $running = $true } catch {}

  # Oppdater Hive-koden. /XD og /XF beskytter dine egne filer. Ingen sletting.
  robocopy $src.FullName $Root /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP `
    /XD .git .venv __pycache__ `
    /XF .env zynox_log.json *.log .nintendia_version | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy (Hive) feilet med kode $LASTEXITCODE" }

  # Speil Nintendia-innholdet til OneDrive (sletter aldri noe der).
  $n = Join-Path $src.FullName 'nintendia'
  if (Test-Path $n) {
    New-Item -ItemType Directory -Force $Content | Out-Null
    robocopy $n $Content /E /XO /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy (Nintendia) feilet med kode $LASTEXITCODE" }
    Log "Nintendia-filer kopiert til $Content"
  }

  Set-Content -Path $Stamp -Value $sha -Encoding ASCII
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue

  if ($running) {
    Log 'Starter Hive på nytt med ny kode...'
    & cmd /c "`"$PSScriptRoot\stop_hive.bat`"" | Out-Null
    Start-Sleep 2
    $py = Join-Path $Root '.venv\Scripts\pythonw.exe'
    if (Test-Path $py) {
      & (Join-Path $Root '.venv\Scripts\python.exe') -m pip install --quiet -r (Join-Path $Root 'requirements.txt') | Out-Null
      $env:PORT = '7474'
      Start-Process -FilePath $py -ArgumentList 'zynox_server.py' -WorkingDirectory $Root -WindowStyle Hidden
    }
  }
  Log "Ferdig: Nintendia er på $($sha.Substring(0,7))"
} catch {
  Log "FEIL: $($_.Exception.Message)"
  exit 1
}
