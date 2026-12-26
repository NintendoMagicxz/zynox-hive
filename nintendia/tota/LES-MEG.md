# TotA – Towers of the Akkani

Et **originalt** MOBA-spill (5 mot 5, tre lanes, tårn, creep-bølger) laget som
treningsarena for AI-er. Alt kjører lokalt på PC-en – ingen Steam, ingen internett.
TotA er **Nintendia Arena** (helter, butikk, kamera, moduser) slått sammen med
TotA sine 10 AI-er, Elo-liga og trening.

## Kom i gang (Windows)
1. Pakk ut zip-filen.
2. Dobbeltklikk **`START-TotA.bat`** (eller åpne `index.html` i nettleseren).
   - **Kamp mot bots**: spill selv mot AI-ene (Q/W/E/R, høyreklikk, B = butikk).
   - **Trening (uendelig)**: øv med uendelig gull, dukke og hurtigspoling.
   - **AI-liga (bot mot bot)**: de 10 AI-ene spiller mot hverandre (opptil 64×).
     Trykk **⚡ Turbo-trening** for maks fart uten grafikk.
   - `lab.html` er TotA-laben: enkel kartvisning av den raske treningsmotoren.
3. For full fart: installer Node.js (nodejs.org) og dobbeltklikk **`TREN-AI.bat`**.
   Den kjører kamper på alle CPU-kjerner til du trykker **Ctrl+C** (x999999-modus).
   Første gang spillet åpnes, henter det de trente AI-ene fra laben (`results/league.js`).
   Etter det lagres ligaen i nettleseren. Bruk «⬆ Last liga» for å hente inn ny lab-trening.

## De 10 AI-ene
ZynoXiouS.ai · TENNETH.ai · Akkanio.ai · Nintendia.ai · Timerinjiouia.ai ·
Synergio.ai · Zendinjo.ai · Elohimio.ai · Frederinjuo.ai · Balansio.ai

Hver kamp trekkes de tilfeldig i to lag à 5. Vinnerne får Elo, taperne mister.
Hver 20. kamp blir den svakeste AI-en "født på nytt" med en mutert kopi av
hjernen til den beste (evolusjon). Over tusenvis av kamper blir de bedre.

Hver AI-hjerne er 8 tall mellom 0 og 1: aggresjon, retrett-HP, helte-fokus,
last-hit, tårn-forsiktighet, push, evne-iver og samhold.

## Lagene og heltene
- I spillet: **Solgarden** (gull) mot **Kyanspira** (cyan). I laben heter de SOLARI og LUMEN.
- Mål: knus fiendens kjerne.
- Helter i spillet: Akkani, Zynox, Tenneth, Timeglass og Lumora (4 evner hver + butikk).

## Kommandolinje
```
node train.js                    500 kamper
node train.js --matches 10000    10 000 kamper
node train.js --forever          til Ctrl+C
node train.js --fresh            start ligaen på nytt
node train.js --threads 4        velg antall CPU-tråder
```
Resultater: `results/leaderboard.txt`, `results/league.json`, `results/matches.csv` (åpnes i Excel).

## For utviklere / andre AI-er
`engine.js` er hele spillmotoren (deterministisk, seedet). Fra Node:
```js
const T = require('./engine.js');
const m = new T.Match({ seed: 1, roster: [[{agent:'A', genome: T.defaultGenome()}, ...5], [...5]] });
const resultat = m.runToEnd();
```
Bytt ut `heroBrain` med din egen AI (f.eks. et nevralt nett) for å trene videre.
