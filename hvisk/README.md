# Hvisk

Privat meldingsapp med ID i stedet for telefonnummer. Ingen avhengigheter utover Node.js 20 eller nyere.

## Prøv på egen PC

Hvisk starter sammen med Hive (`windows\start_hive.bat`). Vil du kjøre den alene, dobbeltklikk `start.bat`, eller kjør `node server.js` og åpne http://localhost:8787.
For å teste en samtale trenger du to ID-er: bruk to ulike nettlesere, for eksempel Chrome og Edge.

## Bruk mellom telefoner

Nettlesere tillater bare kryptering over HTTPS, så `http://192.168.x.x` virker ikke. Legg appen hos en
tjeneste som kjører en Docker-container eller Node og gir deg en https-adresse. Kjør bare én instans.
Sett `HOST=0.0.0.0`; `PORT` leses fra miljøet. Dockerfile følger med.

## Discord

En egen bot lar folk bruke Hvisk fra Discord, med svakere personvern. Se [discord/README.md](discord/README.md).

## Slik virker det

- ID-en er 12 sifre regnet ut fra de offentlige nøklene dine. Klienten kontrollerer at nøklene passer til ID-en.
- Hver melding krypteres på enheten med AES-256-GCM. Nøkkelen kommer fra ECDH P-256 med en engangsnøkkel og begge parters faste nøkler.
- Serveren holder konvolutter i minnet til de er hentet, høyst 7 dager, og skriver ingenting til disk.
- Lokale data er kryptert med en tilfeldig nøkkel som koden din låser opp. Nødbryteren sletter begge deler.

## Kjente begrensninger

- Serveren ser hvem som skriver til hvem, når, omtrentlig størrelse og IP-adresser.
- Ingen «forward secrecy»: får noen tak i den private nøkkelen din, kan de lese gamle konvolutter de har lagret.
- 12 sifre kan forfalskes av en som bruker mye regnekraft. Sammenlign sikkerhetskoden i kontaktbildet.
- En kort kode kan gjettes av en som har kopiert enhetens data. Bruk en lang setning.
- Den som driver serveren leverer også koden til appen, og må derfor stoles på.
- Mottakeren kan alltid ta skjermbilde. Slettede data kan ligge igjen på disken til nettleseren overskriver dem.
- Starter serveren på nytt, går konvolutter som ikke er hentet, tapt. De står da som «Sendt», ikke «Lest».
- Ikke laget: anrop, «i nærheten», push-varsler og flere enheter per ID.
- Krypteringen er ikke gjennomgått av en uavhengig ekspert.

## Test

`npm test`
