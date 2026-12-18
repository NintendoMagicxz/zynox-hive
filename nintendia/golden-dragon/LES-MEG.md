# Baby Golden Dragon – slik gjør du

1. **Lagre en kopi** av .blend-fila først (Fil > Lagre som…), så har du den lilla dragen trygt.
2. Gi gjerne delene navn i Outliner (dobbeltklikk): `Head`, `Wing.L`, `Wing.R`, `Leg.FL` osv., `Horn`. Da blir babyformen og vingeslaget best. Norske navn virker også (hode, vinge, bein, horn, pigg).
3. **Velg alle dragedelene** (ikke sokkelen): klikk, og Shift-klikk resten.
4. Gå til **Scripting**-fanen > **New** > lim inn `baby_golden_dragon.py` > trykk **▶ Run Script**.
5. Hold musa over 3D-vinduet og trykk **Mellomrom** for å spille av loopen.

Hvis vingene vrir feil vei: endre `VINGE_AKSE = 'Y'` til `'X'` øverst i skriptet, Ctrl+Z, og kjør igjen.
Vil du bare ha gull uten baby/animasjon: sett `GJOR_BABY` eller `GJOR_ANIM` til `False`.
Får du en feil: Window > Toggle System Console viser hva som skjedde – send meg teksten.
