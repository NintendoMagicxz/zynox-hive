"""
Trinidad — the three-part process of the ZynoX Hive
====================================================
Trinidad runs one objective through three forces, then joins them:

  1. Lys      (Light)   — the bold, hopeful, building side of the idea
  2. Skygge   (Shadow)  — the risks, the doubts, what could break it
  3. Balanse  (Balance) — weighs Lys against Skygge and gives one clear plan

Each phase is timed with a small TimeGlass so you can see how long the
process took. Every run is saved to trinidad_log.json.

Run it on its own:
  python trinidad.py

Or pick "4 — Run Trinidad process" in the ZynoX Hive menu (zynox_hive.py).
Uses the same engine as the Hive: Claude API if ANTHROPIC_API_KEY is set,
otherwise local Ollama.
"""

import os, json, time, datetime

from zynox_hive import (
    run_agent, check_internet, check_ollama, CLAUDE_API_KEY, USER_NAME,
    R, BOLD, PU, CY, GR, YE, RE,
)

LOG_FILE = "trinidad_log.json"

PHASES = [
    {
        "id": "lys",
        "name": "Lys",
        "color": YE,
        "role": "You are Lys, the light force of the Trinidad process. Look at the objective and "
                "find its strongest, most hopeful version: what it builds, who it lifts, why it "
                "matters now. Be concrete. 3-5 bullet points.",
    },
    {
        "id": "skygge",
        "name": "Skygge",
        "color": PU,
        "role": "You are Skygge, the shadow force of the Trinidad process. Look at the objective "
                "and the light view, and name honestly what could go wrong: risks, blind spots, "
                "costs, weak assumptions. No drama, just the truth. 3-5 bullet points.",
    },
    {
        "id": "balanse",
        "name": "Balanse",
        "color": GR,
        "role": "You are Balanse, the balancing force of the Trinidad process. Weigh the light "
                "view against the shadow view and give ONE clear plan: the goal in one line, "
                "then 3 numbered next steps that keep the light and guard against the shadow. "
                "End with a line 'Balanse: X/10' for how balanced the plan is.",
    },
]


def timeglass(seconds: float, total: float, width: int = 20) -> str:
    """A tiny text TimeGlass: how much of the run this phase used."""
    filled = 0 if total <= 0 else round(width * seconds / total)
    return "⌛ [" + "█" * filled + "·" * (width - filled) + f"] {seconds:5.1f}s"


def build_prompt(phase_id: str, objective: str, results: dict) -> str:
    if phase_id == "lys":
        return f"Objective: {objective}\nGive the light view."
    if phase_id == "skygge":
        return (f"Objective: {objective}\nLight view:\n{results.get('lys', '')}\n"
                f"Give the shadow view.")
    return (f"Objective: {objective}\nLight view:\n{results.get('lys', '')}\n"
            f"Shadow view:\n{results.get('skygge', '')}\nGive the balanced plan.")


def run_trinidad(objective: str, online: bool, agent_fn=run_agent) -> dict:
    """Runs Lys -> Skygge -> Balanse. Returns outputs and seconds per phase."""
    results, timings = {}, {}
    for phase in PHASES:
        print(f"  {phase['color']}{BOLD}[{phase['name']}]{R} thinking...", end="", flush=True)
        start = time.time()
        results[phase["id"]] = agent_fn(phase, build_prompt(phase["id"], objective, results), online)
        timings[phase["id"]] = time.time() - start
        print(f"\r  {phase['color']}{BOLD}[{phase['name']}]{R} done          ")
    return {"results": results, "timings": timings}


def display(run: dict, objective: str):
    results, timings = run["results"], run["timings"]
    total = sum(timings.values())
    print(f"\n{CY}{'═' * 56}{R}")
    print(f"  {BOLD}TRINIDAD COMPLETE — {objective[:40]}{R}")
    print(f"{CY}{'═' * 56}{R}\n")
    for phase in PHASES:
        print(f"  {phase['color']}{BOLD}{phase['name']}{R}")
        print(f"  {results.get(phase['id'], '')}\n")
    print(f"{CY}{'─' * 56}{R}")
    print(f"  {BOLD}TimeGlass{R}")
    for phase in PHASES:
        print(f"  {phase['name']:<8} {timeglass(timings.get(phase['id'], 0), total)}")
    print(f"  {'Totalt':<8} {total:.1f}s")
    print(f"{CY}{'─' * 56}{R}\n")


def log_run(objective: str, run: dict):
    entry = {
        "timestamp": datetime.datetime.now().isoformat(),
        "objective": objective,
        "plan": run["results"].get("balanse", ""),
        "seconds": {k: round(v, 1) for k, v in run["timings"].items()},
    }
    log = []
    if os.path.exists(LOG_FILE):
        try:
            with open(LOG_FILE) as f:
                log = json.load(f)
        except Exception:
            pass
    log.append(entry)
    with open(LOG_FILE, "w") as f:
        json.dump(log, f, indent=2, ensure_ascii=False)


def trinidad_session(online: bool):
    """Interactive entry used by both this file and the Hive menu."""
    print(f"\n  {BOLD}Trinidad{R} — {YE}Lys{R} → {PU}Skygge{R} → {GR}Balanse{R}")
    print(f"  What should Trinidad weigh, {USER_NAME}?")
    objective = input("  > ").strip()
    if not objective:
        print("  No objective. Try again.\n")
        return
    print()
    run = run_trinidad(objective, online)
    display(run, objective)
    log_run(objective, run)


def main():
    online = check_internet()
    engine = "Claude API" if (online and CLAUDE_API_KEY) else (
        "Local Ollama" if check_ollama() else "none")
    print(f"\n  {CY}{BOLD}TRINIDAD{R} — engine: {engine}")
    trinidad_session(online)


if __name__ == "__main__":
    main()
