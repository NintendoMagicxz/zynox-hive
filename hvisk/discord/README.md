# Hvisk i Discord

En bot som gir Discord-brukere en Hvisk-ID. De kan skrive med hverandre og med folk i nettutgaven av Hvisk.
Krever Node.js 22 eller nyere. Ingen andre avhengigheter.

## Oppsett på Windows

1. Åpne https://discord.com/developers/applications, trykk **New Application** og gi den et navn.
2. Gå til **Bot**, trykk **Reset Token** og kopier tokenet. Ingen «Privileged Gateway Intents» trengs.
3. Dobbeltklikk `hvisk\discord\start.bat` og lim inn tokenet. Det lagres i `hvisk\discord\.env`, som git ignorerer.
4. Åpne lenken boten skriver ut, og legg den til i serveren din.
5. Skriv `/hvisk start` i Discord.

Tokenet gir full kontroll over boten. Del det aldri, og legg det aldri i repoet. Kommer det på avveie, trykk Reset Token igjen.

## Kommandoer

| Kommando | Hva den gjør |
| --- | --- |
| `/hvisk start` | Lager en ID |
| `/hvisk id` | Viser ID-en din, bare for deg |
| `/hvisk del` | Viser ID-en i kanalen, med knappen «Skriv til meg» |
| `/hvisk send` | Sender til en kontakt eller en ny ID |
| `/hvisk innboks` | Viser samtaler og uleste meldinger |
| `/hvisk kontakt` | Gir navn, setter levetid og viser sikkerhetskoden |
| `/hvisk navn` | Velger navnet mottakere ser |
| `/hvisk slett` | Sletter ID-en og alt boten har lagret |

Nye meldinger varsles i DM uten å si hvem eller hva. De vises og regnes som lest når du trykker **Vis**, og boten sletter dem når tiden er ute.

## Dette er mindre privat enn nettutgaven

- **Ikke ende-til-ende-kryptert.** Discord ser alt som skrives og leses i Discord. Det gjelder også meldinger fra noen som bruker nettutgaven, og de får ikke vite at du leser i Discord.
- Den som driver boten kan lese alt. Dataene er kryptert på disken, men nøkkelen ligger i samme datamappe.
- Boten sletter sine egne meldinger. Det hindrer ikke skjermbilder, og Discord kan ha egne kopier.
- `/hvisk del` kobler ID-en til Discord-kontoen din for alle som ser meldingen.

## Begrensninger

- Boten er bare på nett mens PC-en og vinduet er på. Er den av når en melding skulle vært slettet, slettes den ved neste oppstart.
- Meldinger du åpner fra `/hvisk innboks`, forsvinner senest etter 14 minutter, fordi Discord bare lar boten slette dem så lenge.
- Bilder kan mottas, men ikke sendes fra Discord. Album finnes bare i nettutgaven.
- Høyst 500 brukere.

## Innstillinger

Settes i `discord/.env` eller miljøet: `DISCORD_TOKEN`, `HVISK_URL` (standard `http://127.0.0.1:8787`), `HVISK_DISCORD_DATA` (standard `%LOCALAPPDATA%\hvisk-discord`).
