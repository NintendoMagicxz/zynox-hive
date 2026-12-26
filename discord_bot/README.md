# ZynoX Discord-bot: stoppeklokke og timer

## Kommandoer
| Kommando | Hva den gjør |
|---|---|
| `/stoppeklokke start` | Starter (eller fortsetter) din egen stoppeklokke |
| `/stoppeklokke runde` | Tar en rundetid |
| `/stoppeklokke stopp` | Pauser |
| `/stoppeklokke nullstill` | Nullstiller tid og runder |
| `/stoppeklokke vis` | Viser klokka med knapper (▶️ 🏁 ⏸️ ⏹️ 🔄) |
| `/timer sett tid:5m navn:Te` | Starter en nedtelling med levende TimeGlass ⏳, pinger deg når den er ferdig |
| `/timer liste` | Dine aktive timere |
| `/timer avbryt nr:1` | Avbryter timer nr. 1 |

Tid kan skrives som `10` (minutter), `90s`, `5m`, `1t30m`, `1h2m3s`, `2:30` eller `1:00:00`. Maks 24 timer og 10 timere per person.

## Oppsett (én gang)
1. Gå til https://discord.com/developers/applications → **New Application** → **Bot** → **Reset Token** og kopier tokenet.
2. Under **OAuth2 → URL Generator**: huk av `bot` og `applications.commands`, og under bot-rettigheter `Send Messages` og `Embed Links`. Åpne lenken og legg boten til serveren din.
3. Legg tokenet i `.env` i rotmappa: `DISCORD_TOKEN=...` (valgfritt `DISCORD_GUILD_ID=` med server-ID så kommandoene dukker opp med en gang).
4. Start: dobbeltklikk `windows\start_discord_bot.bat`, eller `python discord_bot/zynox_discord_bot.py`.

Merk: stoppeklokker og timere ligger i minnet, så de forsvinner hvis boten startes på nytt.
