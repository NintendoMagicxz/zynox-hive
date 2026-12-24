# Blackordia

Et eget Discord-program for private meldinger med ID i stedet for navn, og innlegg, historier og folk i nærheten.
`Blackordia.exe` er alt du trenger. Verken Node.js, Hive eller Hvisk må være installert.

## Kom i gang

1. Åpne https://discord.com/developers/applications, trykk **New Application** og kall det Blackordia. Last gjerne opp `ikon.png` som **App Icon**.
2. Gå til **Bot**, trykk **Reset Token** og kopier tokenet. Ingen «Privileged Gateway Intents» trengs.
3. Dobbeltklikk `Blackordia.exe` og lim inn tokenet. Det spørres bare om første gang.
   Programmet er ikke signert, så Windows kan advare. Velg da **Mer info** og **Kjør likevel**.
   Starter det ikke, og du har Node.js 22.2 eller nyere, kan du bruke `start-med-node.bat` i stedet.
4. Åpne lenken programmet skriver ut, og legg Blackordia til i serveren din.
5. Skriv `/blackordia start` i Discord.

Bruk et eget token, ikke tokenet til en annen bot. Tokenet gir full kontroll over boten: del det aldri, og legg det aldri i repoet. Kommer det på avveie, trykk Reset Token igjen.

## Kjør hele tiden

Dobbeltklikk `start-alltid.bat`. Blackordia starter da nå og hver gang du logger inn i Windows, og starter igjen av seg selv hvis det stopper. Mister PC-en nettet, kobler det til igjen når nettet er tilbake. Vinduet må stå åpent, men kan minimeres. PC-en må ikke gå i dvale.
Lukk vinduet for å stoppe nå. `stopp-autostart.bat` skrur av oppstart med Windows.

## Hva den kan

| Kommando | Hva den gjør |
| --- | --- |
| `/blackordia id`, `del` | Viser ID og QR-kode for deg, eller ID-en i kanalen med knappen «Skriv til meg» |
| `/blackordia send`, `innboks` | Tekst og bilder, uleste meldinger |
| `/blackordia posisjon` | Deler et sted eller et nøyaktig punkt på kart, etter at du har sett over det |
| `/blackordia kontakt` | Navn, levetid fra 30 sekunder til 1 døgn, og sikkerhetskode |
| `/blackordia album` | Inntil 10 bilder bak en egen kode |
| `/blackordia las` | Kodelås etter 3 minutter uten bruk |
| `/blackordia pause` | Gjør deg usynlig til du kommer tilbake |
| `/blackordia innstillinger` | Farger, lesekvitteringer og automatisk sletting |
| `/blackordia navn`, `slett` | Navnet andre ser, og nødbryteren som sletter alt |
| `/nær sted` | Stedet du er ved. Du velger det selv |
| `/nær innlegg`, `historier`, `folk` | Se det som er innenfor radiusen din, med hjerter, kommentarer, rapportering og blokkering |
| `/nær skriv`, `historie`, `profil` | Legg ut noe selv, med rekkevidde og varighet |
| `/nær rapporter` | For den som eier programmet: behold, fjern eller utesteng |

Nye meldinger varsles i DM uten å si hvem eller hva. De regnes som lest når du trykker **Vis**, og slettes når tiden er ute.

## Personvern

- **Ikke ende-til-ende-kryptert.** Discord ser alt som skrives og leses, også koder til lås og album.
- Den som driver Blackordia kan lese meldinger, og har ansvar for det som legges ut. Dataene er kryptert på disken, men nøkkelen ligger i samme datamappe. Albumet er i tillegg låst med albumkoden.
- Innlegg er synlige for alle som bruker din Blackordia. Andre ser navnet ditt, ID-en din hvis de skriver til deg, og omtrent hvor langt unna stedet ditt er.
- Posisjon deles bare når du selv velger det, med én kontakt og én gang. Programmet får verken posisjon eller IP-adresse fra Discord. Kartet tegnes i programmet. Trykker mottakeren «Åpne i OpenStreetMap», får den tjenesten se punktet.
- Metadata fjernes fra bilder før de sendes videre, men Discord får originalen du laster opp.
- Programmet sletter sine egne meldinger. Det hindrer ikke skjermbilder, og Discord kan ha egne kopier.
- Nødbryteren sletter alt om deg, unntatt en eventuell utestenging. Aldersgrensen er en egenerklæring.

## Begrensninger

- Ingen anrop. Discord ville vist hvem du er, og en bot kan ikke ringe på dine vegne.
- Discord gir ikke posisjonen din, så avstander regnes fra stedet du velger og er aldri finere enn 10 km.
- Bare på nett mens PC-en og vinduet er på. Er programmet av når en melding skulle vært slettet, slettes den ved neste oppstart.
- Svar som bare du ser, forsvinner senest etter 14 minutter, fordi Discord bare lar programmet slette dem så lenge.
- Høyst 500 brukere. Bare på norsk.

## For utviklere

`npm test` kjører testene, `npm start` kjører fra kildekoden (Node.js 22.2 eller nyere), og `npm install` og `npm run build` lager `dist/Blackordia.exe`. `npm run smoke` starter det ferdige programmet mot en etterlignet Discord.

Innstillinger leses fra miljøet eller `%LOCALAPPDATA%\blackordia\innstillinger.env`: `DISCORD_TOKEN`, `BLACKORDIA_DATA` (datamappen) og `HVISK_URL`. Med den siste, for eksempel `http://127.0.0.1:8787`, brukes en Hvisk-server, så du også kan skrive med folk i nettutgaven av Hvisk. De får ikke vite at du leser i Discord.

`lib/crypto.js`, `relay.js` og `client.js` er kopiert fra `hvisk/public/`, med små tillegg i `client.js`. Rettes noe i krypteringen der, må det rettes her også.
`lib/qrcode.js` er [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT). `lib/places.json` bygger på data fra [GeoNames](https://www.geonames.org) (CC BY 4.0). `lib/world.json` er [world-atlas](https://github.com/topojson/world-atlas) (ISC), laget av kartdata fra Natural Earth. `lib/font.json` er bokstaver tegnet fra Liberation Sans (OFL 1.1).
