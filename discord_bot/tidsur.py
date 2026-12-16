"""Stoppeklokke og timer: ren logikk uten Discord, så den kan testes alene."""
import time


def fmt(sek: float) -> str:
    """Sekunder -> 'T:MM:SS.t' eller 'MM:SS.t'."""
    sek = max(0.0, sek)
    t, rest = divmod(sek, 3600)
    m, s = divmod(rest, 60)
    if t:
        return f"{int(t)}:{int(m):02d}:{s:04.1f}"
    return f"{int(m):02d}:{s:04.1f}"


def timeglass(igjen: float, total: float, bredde: int = 12) -> str:
    """Tekst-TimeGlass: øvre del er tid igjen, nedre del er brukt tid."""
    andel = 0.0 if total <= 0 else min(1.0, max(0.0, igjen / total))
    fylt = round(andel * bredde)
    return f"⏳ [{'█' * fylt}{'░' * (bredde - fylt)}] {round(andel * 100)}% igjen"


def parse_varighet(tekst: str) -> int:
    """'90', '5m', '1t30m', '1h 2m 3s', '2:30', '1:00:00' -> sekunder."""
    tekst = tekst.strip().lower().replace(" ", "")
    if not tekst:
        raise ValueError("tom varighet")
    if ":" in tekst:
        deler = [int(d) for d in tekst.split(":")]
        if len(deler) > 3:
            raise ValueError(tekst)
        sek = 0
        for d in deler:
            sek = sek * 60 + d
        return sek
    if tekst.isdigit():
        return int(tekst) * 60  # rent tall = minutter
    enheter = {"t": 3600, "h": 3600, "m": 60, "s": 1}
    sek, tall = 0, ""
    for c in tekst:
        if c.isdigit():
            tall += c
        elif c in enheter and tall:
            sek += int(tall) * enheter[c]
            tall = ""
        else:
            raise ValueError(tekst)
    if tall:
        raise ValueError(tekst)
    return sek


class Stoppeklokke:
    def __init__(self, klokke=time.monotonic):
        self._klokke = klokke
        self._start = None      # når nåværende løp startet
        self._lagret = 0.0      # tid fra tidligere løp (etter pause)
        self.runder = []        # rundetider (totaltid ved hver runde)

    @property
    def kjorer(self) -> bool:
        return self._start is not None

    def tid(self) -> float:
        if self._start is None:
            return self._lagret
        return self._lagret + self._klokke() - self._start

    def start(self) -> bool:
        if self.kjorer:
            return False
        self._start = self._klokke()
        return True

    def stopp(self) -> bool:
        if not self.kjorer:
            return False
        self._lagret = self.tid()
        self._start = None
        return True

    def runde(self) -> float:
        total = self.tid()
        self.runder.append(total)
        return total

    def nullstill(self):
        self._start, self._lagret, self.runder = None, 0.0, []
