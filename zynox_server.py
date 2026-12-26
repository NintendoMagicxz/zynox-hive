"""
ZynoX Hive — Cloud Server
==========================
Deployed on Railway. Reads all config from environment variables.
Never hardcode secrets in this file.
"""

import os, sys, json, time, hashlib, datetime, secrets, requests
from urllib.parse import urlsplit
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

# Local PC: read secrets from a .env file next to this script (cloud uses real env vars)
try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except ImportError:
    pass

# No static folder: serving "." let anyone download .env via /./.env
app = Flask(__name__, static_folder=None)

CLAUDE_MODEL   = "claude-sonnet-5-6"
CLAUDE_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ZYNOX_PASSWORD = os.getenv("ZYNOX_PASSWORD", "").strip()
ZAPIER_URL     = os.getenv("ZAPIER_WEBHOOK_URL", "")
TG_TOKEN       = os.getenv("TELEGRAM_BOT_TOKEN", "")
TG_CHAT        = os.getenv("TELEGRAM_CHAT_ID", "")
PORT           = int(os.getenv("PORT", 7474))
# On a Windows PC only this machine can reach Hive; in the cloud it must listen on all networks.
HOST           = os.getenv("HOST") or ("127.0.0.1" if os.name == "nt" else "0.0.0.0")
LOG_FILE       = "zynox_log.json"
LOOPBACK       = ("127.0.0.1", "localhost", "::1")
# Other sites that may call Hive from a browser, e.g. ALLOWED_ORIGINS=https://my-page.example
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]

# The old default password is public in the git history, so it counts as no password at all.
OLD_DEFAULT_SHA256 = "6fb9e4392ae52556261f93165e117a854f06ab6e49e29b961092676b0eb157f7"
if hashlib.sha256(ZYNOX_PASSWORD.encode()).hexdigest() == OLD_DEFAULT_SHA256:
    ZYNOX_PASSWORD = ""
if HOST not in LOOPBACK and not ZYNOX_PASSWORD:
    sys.exit("ZYNOX_PASSWORD is missing or is the old public default. Set your own password before opening the server to a network.")

if ALLOWED_ORIGINS:
    CORS(app, origins=ALLOWED_ORIGINS)

@app.before_request
def block_foreign_sites():
    """Only Hive's own pages and ALLOWED_ORIGINS may call the server from a browser."""
    # A foreign domain can be pointed at 127.0.0.1, so a local server also checks the name it was called by.
    if HOST in LOOPBACK and urlsplit(f"//{request.host}").hostname not in LOOPBACK \
            and request.host not in [urlsplit(o).netloc for o in ALLOWED_ORIGINS]:
        return jsonify({"error": "Unknown host"}), 403
    origin = request.headers.get("Origin")
    if origin and urlsplit(origin).netloc != request.host and origin not in ALLOWED_ORIGINS:
        return jsonify({"error": "Origin not allowed"}), 403

# Password guessing: after MAX_FAILS wrong tries an address must wait LOCK_SECONDS.
MAX_FAILS    = 5
LOCK_SECONDS = 60
fails = {}  # address -> (wrong tries, time of the last one)

def login_wait(addr):
    """Counts this try and returns the seconds left to wait, or 0 when it may go ahead."""
    now = time.monotonic()
    for a in [a for a, (_, last) in list(fails.items()) if now - last >= LOCK_SECONDS]:
        fails.pop(a, None)
    count, last = fails.get(addr, (0, now))
    if count >= MAX_FAILS:
        return int(LOCK_SECONDS - (now - last)) + 1
    fails[addr] = (count + 1, now)
    return 0

sessions = set()

from seek import create_seek
app.register_blueprint(create_seek(sessions))

AGENTS = [
    {
        "id": "scout", "name": "Scout", "emoji": "🔍",
        "role": "You are Scout — a research agent. Analyse the topic and identify the sharpest angle, the tension, the 'why now', and what Elon Musk would find genuinely interesting. Be concise. Output 3-4 bullet points max."
    },
    {
        "id": "strategist", "name": "Strategist", "emoji": "♟",
        "role": "You are Strategist — a mission logic agent. Given the topic and Scout research, define the single best content strategy: format, emotional hook, and outcome. 3-4 bullets max."
    },
    {
        "id": "writer", "name": "Writer", "emoji": "✍",
        "role": "You are Writer — a content creation agent. Given the strategy, write the actual content. Crisp, bold, no filler. Respect character limits when given."
    },
    {
        "id": "edge", "name": "Edge", "emoji": "⚡",
        "role": "You are Edge — a sharpening agent. Take the draft and make it 30% bolder, more provocative, more memorable. Cut weak words. Raise the stakes. Keep format and character limit. Output improved version only."
    },
    {
        "id": "nintendo", "name": "Nintendo", "emoji": "🎮",
        "role": "You are Nintendo — the personal brand agent for Tim Cato Nintendo Henriksen. Here is who Tim really is:\n- Real person from Oslo, Norway. Born 1988. Creative, tech-obsessed, unconventional.\n- Building ZynoX — his personal Jarvis. A self-improving AI hive that automates his life like Jarvis does for Iron Man.\n- ZynoX is not a product or startup. It is Tim personal AI system built by one person with vision and obsession.\n- Projects: Nintendo-Hive (Jarvis core), Musicinjo (AI music), Ketamine Ceremony (personal transformation), showcasing ZynoX to Elon Musk as proof of what one human plus AI can build.\n- Tone: Real, bold, direct, human. Not corporate. Not sci-fi thriller. Not fake hype.\n- Voice: Brilliant friend building the future from Oslo. Confident but grounded. Visionary but never pretentious.\n- Elon goal: Show Elon that ZynoX is the next wave — one human amplified by a personal AI hive, operating at a level that used to require a full team.\nYour job: Make content sound authentically like Tim. Inject his real voice and mission. Remove fake thriller language. Keep it sharp, real, unmistakably Nintendo. Output final branded version only."
    },
    {
        "id": "judge", "name": "Judge", "emoji": "⚖",
        "role": "You are Judge — a quality filter. Score: Hook /10, Elon relevance /10, Brand authenticity /10, Viral potential /10. PASS or REVISE verdict with one sentence. Respond ONLY with JSON: {\"hook\":8,\"elon\":9,\"brand\":8,\"viral\":7,\"verdict\":\"PASS\",\"feedback\":\"...\"}"
    },
]

def make_token():
    return secrets.token_urlsafe(32)

def claude_text(data):
    """Joins the text blocks; replies can start with thinking blocks."""
    text = "".join(b["text"] for b in data.get("content", []) if b.get("type") == "text").strip()
    if not text:
        raise RuntimeError(f"Claude returned no text (stop reason: {data.get('stop_reason')})")
    return text

def call_claude(system, user):
    headers = {"x-api-key": CLAUDE_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"}
    r = requests.post("https://api.anthropic.com/v1/messages", headers=headers, json={
        "model": CLAUDE_MODEL, "max_tokens": 4000,
        "output_config": {"effort": "low"},  # thinking is always on and counts toward max_tokens
        "system": system, "messages": [{"role": "user", "content": user}]
    }, timeout=60)
    r.raise_for_status()
    return claude_text(r.json())

def run_agent(agent, prompt):
    try:
        return call_claude(agent["role"], prompt)
    except Exception as e:
        return f"Agent error: {e}"

def log_to_file(entry):
    log = []
    try:
        if os.path.exists(LOG_FILE):
            with open(LOG_FILE) as f:
                log = json.load(f)
    except Exception:
        pass
    log.append(entry)
    with open(LOG_FILE, "w") as f:
        json.dump(log, f, indent=2)

def send_telegram(text):
    if not TG_TOKEN or not TG_CHAT:
        return
    try:
        requests.post(f"https://api.telegram.org/bot{TG_TOKEN}/sendMessage",
            json={"chat_id": TG_CHAT, "text": text, "parse_mode": "Markdown"}, timeout=10)
    except Exception:
        pass

@app.route("/")
def index():
    return send_from_directory(".", "zynox_dashboard.html")

@app.route("/api/status")
def status():
    return jsonify({"online": True, "api_key": bool(CLAUDE_API_KEY), "telegram": bool(TG_TOKEN and TG_CHAT), "zapier": bool(ZAPIER_URL), "engine": "Claude API" if CLAUDE_API_KEY else "No API key", "version": "2.1-cloud"})

@app.route("/api/login", methods=["POST"])
def login():
    if not ZYNOX_PASSWORD:
        return jsonify({"ok": False, "error": "Sett et eget ZYNOX_PASSWORD i .env og start serveren på nytt."}), 503
    wait = login_wait(request.remote_addr)
    if wait:
        return jsonify({"ok": False, "error": f"For mange forsøk. Vent {wait} sekunder."}), 429, {"Retry-After": str(wait)}
    data = request.get_json(silent=True)
    password = data.get("password") if isinstance(data, dict) else None
    if isinstance(password, str) and secrets.compare_digest(password.encode(), ZYNOX_PASSWORD.encode()):
        fails.pop(request.remote_addr, None)
        token = make_token()
        sessions.add(token)
        return jsonify({"ok": True, "token": token})
    return jsonify({"ok": False, "error": "Wrong password"}), 401

@app.route("/api/run_hive", methods=["POST"])
def run_hive():
    token = request.headers.get("x-session-token", "")
    if token not in sessions:
        return jsonify({"error": "Not authenticated"}), 401
    data = request.json or {}
    objective = data.get("objective", "")
    mode = data.get("mode", "free")
    if not objective:
        return jsonify({"error": "No objective provided"}), 400
    mode_hint = {"post": "Final output must be an X post under 280 characters.", "reply": "Final output must be an X reply under 220 characters.", "pitch": "Final output must be a DM pitch under 320 characters.", "thread": "Final output must be a 4-post X thread, each numbered, under 280 chars each.", "free": "Final output format is open."}.get(mode, "")
    results = {}
    for agent in AGENTS:
        aid = agent["id"]
        if aid == "scout":      prompt = f"Topic: {objective}\nFormat: {mode_hint}\nAnalyse and give your research."
        elif aid == "strategist": prompt = f"Topic: {objective}\nScout:\n{results.get('scout','')}\nBuild the strategy."
        elif aid == "writer":   prompt = f"Topic: {objective}\nStrategy:\n{results.get('strategist','')}\n{mode_hint}\nWrite it."
        elif aid == "edge":     prompt = f"Draft:\n{results.get('writer','')}\n{mode_hint}\nMake it bolder."
        elif aid == "nintendo": prompt = f"Content to brand:\n{results.get('edge','')}\nObjective: {objective}"
        elif aid == "judge":    prompt = f"Objective: {objective}\nFinal:\n{results.get('nintendo','')}\nScore and judge. JSON only."
        results[aid] = run_agent(agent, prompt)
    entry = {"timestamp": datetime.datetime.now().isoformat(), "objective": objective, "mode": mode, "final": results.get("nintendo",""), "judge": results.get("judge",""), "results": results}
    log_to_file(entry)
    send_telegram(f"*ZynoX Hive complete*\n\n*Objective:* {objective}\n\n{results.get('nintendo','')}")
    return jsonify({"results": results, "agents": AGENTS})

@app.route("/api/history")
def history():
    if request.headers.get("x-session-token", "") not in sessions:
        return jsonify({"error": "Not authenticated"}), 401
    try:
        with open(LOG_FILE) as f:
            log = json.load(f)
        return jsonify(list(reversed(log[-20:])))
    except Exception:
        return jsonify([])

@app.route("/api/run_agent", methods=["POST"])
def single_agent():
    token = request.headers.get("x-session-token", "")
    if token not in sessions:
        return jsonify({"error": "Not authenticated"}), 401
    data = request.json or {}
    aid = data.get("agent_id")
    prompt = data.get("prompt", "")
    agent = next((a for a in AGENTS if a["id"] == aid), None)
    if not agent:
        return jsonify({"error": "Unknown agent"}), 400
    return jsonify({"result": run_agent(agent, prompt)})

if __name__ == "__main__":
    print(f"\n  ZynoX Hive Cloud Server")
    print(f"  API Key : {'OK' if CLAUDE_API_KEY else 'MISSING'}")
    print(f"  Password: {'SET' if ZYNOX_PASSWORD else 'MISSING'}")
    print(f"  Port    : {PORT}\n")
    app.run(host=HOST, port=PORT, debug=False)
