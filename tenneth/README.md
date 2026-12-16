# TENNETH.ai

Forsiden til ZynoX Hive: Claude og de seks agentene, Hive Chat og lenker til resten av universet (Nintendia, Akkani-musikk, dagens låt, Lively Liquid Gold).

- `index.html` – hele siden (statisk, ingen byggesteg)
- `hive_chat.js` – chatvinduet fra Hive Chat. Det snakker med ZynoX-serveren på `http://localhost:7474`.

## Publisere
Dra hele `tenneth/`-mappa inn på https://app.netlify.com/drop (eller pek et Netlify-site mot denne mappa).

## Ingen nøkler i nettleseren
API-nøkkelen ligger bare i miljøet til `zynox_server.py`. Siden lagrer bare innloggings-token, chatlogg og vindusposisjon i `localStorage`.

Chatten krever at Hive kjører på samme PC (eller at du skriver `/server <adresse>` i chatten). Chatten trenger serveren fra Hive Chat-PR-en (`/api/chat`).
