# ZynoX Hive – autostart på Windows

1. Installer Python 3 fra python.org (huk av «Add Python to PATH»).
2. Last ned / klon repoet til f.eks. `C:\Users\<deg>\OneDrive\zynox-hive`.
3. Lag `.env` i rotmappa (kopi av `env`) og fyll inn ekte `ANTHROPIC_API_KEY` og `ZYNOX_PASSWORD`.
4. Dobbeltklikk `windows\install_autostart.bat`.
   - Hiven starter nå, og hver gang du logger inn.
   - Dashboard: http://localhost:7474
5. Stopp: `windows\stop_hive.bat`. Skru av autostart: `windows\uninstall_autostart.bat`.

## Nintendia Autoupdate (hver time)

Holder Hive-koden og Nintendia-innholdet (sanger, wallpapers, Arena, TotA, wallet osv.) oppdatert fra GitHub automatisk.

1. Dobbeltklikk `windows\install_autoupdate.bat`. Den kjører én oppdatering med en gang.
2. Etter det sjekker Windows GitHub hver time og når du logger inn.
   - Ny kode på `main` lastes ned til Hive-mappa. `.env`, `.venv` og logger røres aldri.
   - Innholdet i `nintendia\` kopieres til `OneDrive\Nintendia\Hive-oppdateringer`. Ingenting slettes.
   - Kjørte Hiven, startes den på nytt med den nye koden.
3. Oppdater med en gang: `windows\update_now.bat`. Logg: `nintendia_autoupdate.log` i rotmappa.
4. Skru av: `windows\uninstall_autoupdate.bat`.

Nytt innhold fra Claude-prosjektet kommer som en pull request hver dag. Når du merger den, er det på PC-en innen en time.
