"""
ZynoX Hive — Cloud Server
==========================
Deployed on Railway. Reads all config from environment variables.
Never hardcode secrets in this file.
"""

import os, json, datetime, requests
from concurrent.futures import ThreadPoolExecutor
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
CORS(app)

CLAUDE_MODEL   = os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5")
OLLAMA_URL     = os.getenv("OLLAMA_URL", "http://localhost:11434/api/chat")
OLLAMA_MODEL   = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
CLAUDE_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ZYNOX_PASSWORD = os.getenv("ZYNOX_PASSWORD", "ZynoX123")
ZAPIER_URL     = os.getenv("ZAPIER_WEBHOOK_URL", "")
TG_TOKEN       = os.getenv("TELEGRAM_BOT_TOKEN", "")
TG_CHAT        = os.getenv("TELEGRAM_CHAT_ID", "")
PORT           = int(os.getenv("PORT", 7474))
# On a Windows PC only this machine can reach Hive; in the cloud it must listen on all networks.
HOST           = os.getenv("HOST") or ("127.0.0.1" if os.name == "nt" else "0.0.0.0")
LOG_FILE       = "zynox_log.json"

sessions = set()

from seek import create_seek
app.register_blueprint(create_seek(sessions, ZYNOX_PASSWORD == "ZynoX123"))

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
    import random, time
    return str(random.random()) + str(time.time())

def call_claude(system, user, messages=None, max_tokens=600):
    headers = {"x-api-key": CLAUDE_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"}
    r = requests.post("https://api.anthropic.com/v1/messages", headers=headers, json={
        "model": CLAUDE_MODEL, "max_tokens": max_tokens,
        "system": system, "messages": messages or [{"role": "user", "content": user}]
    }, timeout=90)
    r.raise_for_status()
    return "".join(b.get("text", "") for b in r.json()["content"] if b.get("type") == "text").strip()

def call_ollama(system, messages):
    r = requests.post(OLLAMA_URL, json={
        "model": OLLAMA_MODEL, "stream": False,
        "messages": [{"role": "system", "content": system}] + messages
    }, timeout=120)
    r.raise_for_status()
    return r.json()["message"]["content"].strip()

def chat_reply(system, messages):
    """Claude first, local Ollama as offline fallback. Returns (text, engine)."""
    if CLAUDE_API_KEY:
        try:
            return call_claude(system, None, messages=messages, max_tokens=900), "claude"
        except Exception as e:
            claude_err = e
    else:
        claude_err = "ANTHROPIC_API_KEY mangler"
    try:
        return call_ollama(system, messages), "ollama"
    except Exception as e:
        return f"Ingen motor svarer. Claude: {claude_err} | Ollama: {e}", "error"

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
    return jsonify({"online": True, "api_key": bool(CLAUDE_API_KEY), "telegram": bool(TG_TOKEN and TG_CHAT), "zapier": bool(ZAPIER_URL), "engine": "Claude API" if CLAUDE_API_KEY else "No API key", "version": "2.2-chat", "model": CLAUDE_MODEL})

@app.route("/api/login", methods=["POST"])
def login():
    data = request.json or {}
    if data.get("password", "") == ZYNOX_PASSWORD:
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
    try:
        with open(LOG_FILE) as f:
            log = json.load(f)
        log = [e for e in log if e.get("type") != "chat"]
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

# ── Chat window (Sfære / Hive Chat) ─────────────────────────────

CHAT_STYLE = ("\n\nYou are now talking live with Tim (Nintendo) in his chat command window on the Sfære page. "
              "Reply in the language he writes in (usually Norwegian). Be short, direct and useful; "
              "no JSON unless he asks for it.")
CLAUDE_CHAT_SYSTEM = ("You are Claude, made by Anthropic, talking with Tim Cato Nintendo Henriksen (Nintendo) "
                      "from Oslo in his chat command window inside ZynoX Hive, his personal Jarvis-style AI hive "
                      "with the agents Scout, Strategist, Writer, Edge, Nintendo and Judge. Reply in the language "
                      "he writes in (usually Norwegian). Be warm, direct and concrete.")

def clean_history(raw):
    """Keep the last 20 turns, alternating user/assistant, starting with user."""
    out = []
    for m in (raw or [])[-20:]:
        role = m.get("role")
        text = str(m.get("content", "")).strip()
        if role not in ("user", "assistant") or not text:
            continue
        if out and out[-1]["role"] == role:
            out[-1]["content"] += "\n\n" + text
        else:
            out.append({"role": role, "content": text})
    while out and out[0]["role"] != "user":
        out.pop(0)
    return out

@app.route("/api/chat", methods=["POST"])
def chat():
    token = request.headers.get("x-session-token", "")
    if token not in sessions:
        return jsonify({"error": "Not authenticated"}), 401
    data = request.json or {}
    message = str(data.get("message", "")).strip()
    target = data.get("target", "claude")
    if not message:
        return jsonify({"error": "Tom melding"}), 400
    messages = clean_history(data.get("history")) + [{"role": "user", "content": message}]
    messages = clean_history(messages)

    if target == "claude":
        speakers = [{"id": "claude", "name": "Claude", "emoji": "✦", "system": CLAUDE_CHAT_SYSTEM}]
    elif target == "all":
        speakers = [dict(a, system=a["role"] + CHAT_STYLE) for a in AGENTS]
    else:
        agent = next((a for a in AGENTS if a["id"] == target), None)
        if not agent:
            return jsonify({"error": "Ukjent agent"}), 400
        speakers = [dict(agent, system=agent["role"] + CHAT_STYLE)]

    def answer(sp):
        text, engine = chat_reply(sp["system"], messages)
        return {"id": sp["id"], "name": sp["name"], "emoji": sp["emoji"], "text": text, "engine": engine}

    with ThreadPoolExecutor(max_workers=6) as pool:
        replies = list(pool.map(answer, speakers))
    log_to_file({"timestamp": datetime.datetime.now().isoformat(), "type": "chat",
                 "target": target, "message": message, "replies": replies})
    return jsonify({"replies": replies})

@app.route("/hive_chat.js")
def hive_chat_js():
    return send_from_directory(".", "hive_chat.js", mimetype="application/javascript")

@app.route("/chat")
def hive_chat_page():
    return send_from_directory(".", "hive_chat.html")

if __name__ == "__main__":
    print(f"\n  ZynoX Hive Cloud Server")
    print(f"  API Key : {'OK' if CLAUDE_API_KEY else 'MISSING'}")
    print(f"  Password: SET")
    print(f"  Port    : {PORT}\n")
    app.run(host=HOST, port=PORT, debug=False)
