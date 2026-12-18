# Nintendia-drager i Unreal Engine 5

Ett Python-skript bygger tre originale drager rett i Unreal-scenen din, og lager en animasjon der de flyr i ring rundt en glødende Nintendia-sfære.

- **Gullunge**: baby golden dragon (stort hode, små vinger, gull med turkise krystaller)
- **Akkani**: stor kosmisk lilla drage med gulldetaljer
- **ZynoXiouS**: rask turkis krystalldrage som flyr motsatt vei

## Første gang (ca. 5 min)

1. Åpne **Epic Games Launcher** > Unreal Engine > Library > start UE 5.x (5.3 eller nyere).
2. Lag et nytt prosjekt: **Games > Blank**, eller bruk et prosjekt du har.
3. **Edit > Plugins**, søk `Python`, huk av **Python Editor Script Plugin**. Restart hvis den ber om det.
4. Lag en ny bane: **File > New Level > Basic** (den har himmel og lys).

## Lag dragene

1. **Tools > Execute Python Script...** (i noen versjoner ligger den under **File**).
2. Velg `nintendia_drager.py`.
3. Dragene, sfæren og gullringene dukker opp rundt punktet (0, 0, 400). Trykk **F** på sfæren i Outliner for å fly dit.
4. Trykk **Play** (Alt+P) for å se dem fly, slå med vingene og svinge med halen.

Alt havner i mappa `Nintendia_Drager` i Outliner, og materialene og animasjonen i `Content/NintendiaDrager`.

## Endre ting

Åpne skriptet i Notepad. Øverst kan du endre:

- `DRAGER`: størrelse, hvor langt ute de flyr, høyde, retning og farger
- `MATERIALER`: farger, glans og glød
- `LOOP_SEK` og `VINGESLAG_FRAMES`: fart
- `LAGE_ANIMASJON = False` gir bare stillestående drager

Kjør skriptet på nytt etterpå. Gamle drager slettes og bygges på nytt. Ctrl+Z angrer.

## Hvis noe feiler

- **Window > Output Log** viser hva som skjedde. Send meg den røde teksten.
- Hvis dragene står stille i Play: klikk `Drage_Sekvens` i Outliner, og huk av **Auto Play** og **Loop** under Playback i Details.
- Du kan også dobbeltklikke `LS_DrageFlukt` i Content Browser og trykke play i Sequencer.
