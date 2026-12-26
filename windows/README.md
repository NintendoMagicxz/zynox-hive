# ZynoX Hive – autostart på Windows

Hvisk følger med:

- Private meldinger: http://localhost:8787, eller HVISK-knappen øverst i dashboardet.
- Starter og stopper sammen med Hive. Krever [Node.js](https://nodejs.org) 20 eller nyere. Uten Node starter Hive som før, bare uten Hvisk.
- Kjører bare på denne PC-en. Stopper du Hvisk, går meldinger som ikke er hentet, tapt.
- Mer: `hvisk/README.md`.
- Discord-bot: dobbeltklikk `hvisk\discord\start.bat`. Oppsett: `hvisk/discord/README.md`.

Slik setter du opp:

1. Installer Python 3 fra python.org (huk av «Add Python to PATH»).
2. Last ned / klon repoet til f.eks. `C:\Users\<deg>\OneDrive\zynox-hive`.
3. Lag `.env` i rotmappa (kopi av `env`) og fyll inn ekte `ANTHROPIC_API_KEY` og `ZYNOX_PASSWORD`.
4. Dobbeltklikk `windows\install_autostart.bat`.
   - Hiven starter nå, og hver gang du logger inn.
   - Dashboard: http://localhost:7474
   - Første start kan ta noen minutter.
   - Bare denne PC-en når Hive. Vil du åpne den fra andre enheter på nettet ditt, legg `HOST=0.0.0.0` i `.env` og velg et sterkt passord. Uten eget passord nekter serveren å starte på nettet.
   - Fem feil passord på rad gir ett minutts pause. Andre nettsider får ikke snakke med Hive, bortsett fra adresser du legger i `ALLOWED_ORIGINS`.
5. Stopp: `windows\stop_hive.bat`. Skru av autostart: `windows\uninstall_autostart.bat`.

## HiveNet Seek

- Chat: http://localhost:7474/seek (samme passord som dashboardet).
- Claude vises når `ANTHROPIC_API_KEY` er satt i `.env`.
- OpenAI vises når både `OPENAI_API_KEY` og `OPENAI_MODEL` er satt.
- Tokens-glasset teller ekte forbruk fra API-et mot budsjettet du velger.
