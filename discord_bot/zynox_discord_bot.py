"""
ZynoX Discord-bot: stoppeklokke og timer (med TimeGlass).

Slash-kommandoer:
  /stoppeklokke start | stopp | runde | nullstill | vis
  /timer sett <tid> [navn]    tid: 5m, 1t30m, 90s, 2:30, eller bare minutter (10)
  /timer liste
  /timer avbryt <nr>

Hver bruker har sin egen stoppeklokke. Timere pinger deg i kanalen når tiden er ute.
Token leses fra DISCORD_TOKEN (i .env eller miljøet).
"""
import asyncio
import os
import time
from dataclasses import dataclass, field

import discord
from discord import app_commands
from dotenv import load_dotenv

from tidsur import Stoppeklokke, fmt, parse_varighet, timeglass

load_dotenv()
load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))

MAKS_TIMER_SEK = 24 * 3600
MAKS_TIMERE_PER_BRUKER = 10
GULL = discord.Color.gold()

intents = discord.Intents.default()
klient = discord.Client(intents=intents)
tre = app_commands.CommandTree(klient)

klokker: dict[int, Stoppeklokke] = {}


@dataclass
class Timer:
    nr: int
    eier: int
    navn: str
    total: int
    slutt: float
    oppgave: asyncio.Task | None = field(default=None, repr=False)

    def igjen(self) -> float:
        return max(0.0, self.slutt - time.monotonic())


timere: dict[int, dict[int, Timer]] = {}
neste_nr: dict[int, int] = {}


# ── Stoppeklokke ──────────────────────────────────────────────

def klokke_for(bruker_id: int) -> Stoppeklokke:
    return klokker.setdefault(bruker_id, Stoppeklokke())


def klokke_embed(bruker: discord.abc.User, sw: Stoppeklokke, melding: str = "") -> discord.Embed:
    status = "▶️ går" if sw.kjorer else ("⏸️ pause" if sw.tid() else "⏹️ klar")
    e = discord.Embed(title=f"⏱️ Stoppeklokke · {fmt(sw.tid())}", description=melding or None, color=GULL)
    e.set_author(name=bruker.display_name)
    e.add_field(name="Status", value=status)
    if sw.runder:
        linjer, forrige = [], 0.0
        for i, r in enumerate(sw.runder[-10:], start=max(1, len(sw.runder) - 9)):
            linjer.append(f"`#{i:>2}` {fmt(r)}  (+{fmt(r - forrige)})")
            forrige = r
        e.add_field(name=f"Runder ({len(sw.runder)})", value="\n".join(linjer), inline=False)
    e.set_footer(text="Trykk 🔄 for å oppdatere tiden")
    return e


class KlokkeKnapper(discord.ui.View):
    def __init__(self, eier_id: int):
        super().__init__(timeout=None)
        self.eier_id = eier_id

    async def interaction_check(self, it: discord.Interaction) -> bool:
        if it.user.id != self.eier_id:
            await it.response.send_message("Dette er ikke din stoppeklokke. Bruk `/stoppeklokke start`.", ephemeral=True)
            return False
        return True

    async def _vis(self, it, melding=""):
        await it.response.edit_message(embed=klokke_embed(it.user, klokke_for(it.user.id), melding), view=self)

    @discord.ui.button(label="Start", emoji="▶️", style=discord.ButtonStyle.success)
    async def b_start(self, it, _):
        await self._vis(it, "Startet." if klokke_for(it.user.id).start() else "Går allerede.")

    @discord.ui.button(label="Runde", emoji="🏁", style=discord.ButtonStyle.primary)
    async def b_runde(self, it, _):
        sw = klokke_for(it.user.id)
        await self._vis(it, f"Runde {len(sw.runder) + 1}: {fmt(sw.runde())}")

    @discord.ui.button(label="Stopp", emoji="⏸️", style=discord.ButtonStyle.secondary)
    async def b_stopp(self, it, _):
        await self._vis(it, "Stoppet." if klokke_for(it.user.id).stopp() else "Står allerede stille.")

    @discord.ui.button(label="Nullstill", emoji="⏹️", style=discord.ButtonStyle.danger)
    async def b_null(self, it, _):
        klokke_for(it.user.id).nullstill()
        await self._vis(it, "Nullstilt.")

    @discord.ui.button(emoji="🔄", style=discord.ButtonStyle.secondary)
    async def b_oppdater(self, it, _):
        await self._vis(it)


stoppeklokke = app_commands.Group(name="stoppeklokke", description="Din egen stoppeklokke")


async def _svar_klokke(it: discord.Interaction, melding: str):
    await it.response.send_message(embed=klokke_embed(it.user, klokke_for(it.user.id), melding),
                                   view=KlokkeKnapper(it.user.id))


@stoppeklokke.command(name="start", description="Start (eller fortsett) stoppeklokka")
async def sk_start(it: discord.Interaction):
    await _svar_klokke(it, "Startet." if klokke_for(it.user.id).start() else "Går allerede.")


@stoppeklokke.command(name="stopp", description="Stopp/pause stoppeklokka")
async def sk_stopp(it: discord.Interaction):
    await _svar_klokke(it, "Stoppet." if klokke_for(it.user.id).stopp() else "Står allerede stille.")


@stoppeklokke.command(name="runde", description="Ta en rundetid")
async def sk_runde(it: discord.Interaction):
    sw = klokke_for(it.user.id)
    await _svar_klokke(it, f"Runde {len(sw.runder) + 1}: {fmt(sw.runde())}")


@stoppeklokke.command(name="nullstill", description="Nullstill stoppeklokka og rundene")
async def sk_null(it: discord.Interaction):
    klokke_for(it.user.id).nullstill()
    await _svar_klokke(it, "Nullstilt.")


@stoppeklokke.command(name="vis", description="Vis stoppeklokka med knapper")
async def sk_vis(it: discord.Interaction):
    await _svar_klokke(it, "")


# ── Timer ─────────────────────────────────────────────────────

def timer_embed(t: Timer, ferdig: bool = False) -> discord.Embed:
    if ferdig:
        return discord.Embed(title=f"⌛ {t.navn} er ferdig!", description=f"{fmt(t.total)} har gått.", color=GULL)
    igjen = t.igjen()
    e = discord.Embed(title=f"⏳ {t.navn} · {fmt(igjen)} igjen", description=timeglass(igjen, t.total), color=GULL)
    e.set_footer(text=f"Timer #{t.nr} · /timer avbryt {t.nr}")
    return e


async def kjor_timer(t: Timer, kanal: discord.abc.Messageable, melding: discord.Message | None):
    try:
        steg = min(60.0, max(5.0, t.total / 12))
        while t.igjen() > 0:
            await asyncio.sleep(min(steg, t.igjen()))
            if melding and t.igjen() > 0:
                try:
                    await melding.edit(embed=timer_embed(t))
                except discord.HTTPException:
                    pass
        if melding:
            try:
                await melding.edit(embed=timer_embed(t, ferdig=True))
            except discord.HTTPException:
                pass
        await kanal.send(f"⏰ <@{t.eier}> **{t.navn}** er ferdig! ({fmt(t.total)})",
                         allowed_mentions=discord.AllowedMentions(users=True))
    except asyncio.CancelledError:
        pass
    finally:
        timere.get(t.eier, {}).pop(t.nr, None)


timer = app_commands.Group(name="timer", description="Nedtelling som pinger deg når tiden er ute")


@timer.command(name="sett", description="Start en timer")
@app_commands.describe(tid="F.eks. 5m, 1t30m, 90s, 2:30 eller bare minutter (10)", navn="Hva timeren er for")
async def timer_sett(it: discord.Interaction, tid: str, navn: str = "Timer"):
    try:
        sek = parse_varighet(tid)
    except ValueError:
        await it.response.send_message("Skjønte ikke tiden. Prøv `5m`, `1t30m`, `90s`, `2:30` eller `10`.", ephemeral=True)
        return
    if not 1 <= sek <= MAKS_TIMER_SEK:
        await it.response.send_message("Tiden må være mellom 1 sekund og 24 timer.", ephemeral=True)
        return
    mine = timere.setdefault(it.user.id, {})
    if len(mine) >= MAKS_TIMERE_PER_BRUKER:
        await it.response.send_message(f"Du har allerede {MAKS_TIMERE_PER_BRUKER} timere. Avbryt en først.", ephemeral=True)
        return
    nr = neste_nr.get(it.user.id, 0) + 1
    neste_nr[it.user.id] = nr
    t = Timer(nr=nr, eier=it.user.id, navn=navn[:80], total=sek, slutt=time.monotonic() + sek)
    mine[nr] = t
    await it.response.send_message(embed=timer_embed(t))
    melding = await it.original_response()
    t.oppgave = asyncio.create_task(kjor_timer(t, it.channel, melding))


@timer.command(name="liste", description="Vis dine aktive timere")
async def timer_liste(it: discord.Interaction):
    mine = timere.get(it.user.id, {})
    if not mine:
        await it.response.send_message("Du har ingen aktive timere.", ephemeral=True)
        return
    linjer = [f"`#{t.nr}` **{t.navn}**: {fmt(t.igjen())} igjen  {timeglass(t.igjen(), t.total, 8)}"
              for t in sorted(mine.values(), key=lambda t: t.slutt)]
    await it.response.send_message("\n".join(linjer), ephemeral=True)


@timer.command(name="avbryt", description="Avbryt en timer")
@app_commands.describe(nr="Nummeret fra /timer liste")
async def timer_avbryt(it: discord.Interaction, nr: int):
    t = timere.get(it.user.id, {}).pop(nr, None)
    if not t:
        await it.response.send_message(f"Fant ingen timer #{nr}.", ephemeral=True)
        return
    if t.oppgave:
        t.oppgave.cancel()
    await it.response.send_message(f"🛑 Timer #{nr} **{t.navn}** er avbrutt.")


tre.add_command(stoppeklokke)
tre.add_command(timer)


@klient.event
async def on_ready():
    guild_id = os.getenv("DISCORD_GUILD_ID")
    if guild_id:  # rask synk til én server under testing
        g = discord.Object(id=int(guild_id))
        tre.copy_global_to(guild=g)
        await tre.sync(guild=g)
    else:
        await tre.sync()
    print(f"[ZynoX] Discord-bot pålogget som {klient.user} — /stoppeklokke og /timer klare.")


def main():
    token = os.getenv("DISCORD_TOKEN")
    if not token:
        raise SystemExit("Mangler DISCORD_TOKEN. Legg den i .env (se discord_bot/README.md).")
    klient.run(token)


if __name__ == "__main__":
    main()
