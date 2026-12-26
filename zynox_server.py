"""
ZynoX Hive — Cloud Server
==========================
Deployed on Railway. Reads all config from environment variables.
Never hardcode secrets in this file.
"""

import os, sys, json, base64, binascii, datetime, secrets, requests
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

# This password was the public default in the repo, so it only counts on this machine.
PUBLIC_PASSWORD = "ZynoX123"
if HOST not in ("127.0.0.1", "localhost", "::1") and ZYNOX_PASSWORD in ("", PUBLIC_PASSWORD):
    sys.exit("ZYNOX_PASSWORD is missing or is the old public default. Set your own password before opening the server to a network.")

sessions = set()

from seek import create_seek
app.register_blueprint(create_seek(sessions, ZYNOX_PASSWORD == PUBLIC_PASSWORD))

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

def call_claude(system, user, max_tokens=4000, effort="low", timeout=60):
    headers = {"x-api-key": CLAUDE_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json"}
    r = requests.post("https://api.anthropic.com/v1/messages", headers=headers, json={
        "model": CLAUDE_MODEL, "max_tokens": max_tokens,
        "output_config": {"effort": effort},  # thinking is always on and counts toward max_tokens
        "system": system, "messages": [{"role": "user", "content": user}]
    }, timeout=timeout)
    r.raise_for_status()
    return claude_text(r.json())

IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif")
MAX_IMAGE_BASE64 = 5_000_000  # keep in step with hive_image.js
SOLVER = "You are ZynoX Hive, solving what the user shows you in an image. If there is a question, answer it using the image. If there is none, work out what needs solving (a task, puzzle, error message, code, form or text) and solve it; if nothing needs solving, say what the image shows and what matters in it. Give the answer first, then the steps that lead to it. If something is unreadable, say so instead of guessing. Answer in the language of the question, or in Norwegian if there is none. Write plain text without Markdown or LaTeX, since it is shown as is."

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
        return jsonify({"ok": False, "error": "Set ZYNOX_PASSWORD in .env and restart the server"}), 503
    data = request.get_json(silent=True)
    password = data.get("password") if isinstance(data, dict) else None
    if isinstance(password, str) and secrets.compare_digest(password.encode(), ZYNOX_PASSWORD.encode()):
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

@app.route("/hive_image.js")
def hive_image_js():
    return send_from_directory(".", "hive_image.js")

@app.route("/api/solve_image", methods=["POST"])
def solve_image():
    if request.headers.get("x-session-token", "") not in sessions:
        return jsonify({"error": "Not authenticated"}), 401
    if (request.content_length or 0) > MAX_IMAGE_BASE64 + 100_000:
        return jsonify({"error": "Image is too large"}), 413
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = {}
    image, media_type, question = data.get("image"), data.get("media_type"), data.get("question") or ""
    try:
        valid = isinstance(image, str) and bool(base64.b64decode(image, validate=True))
    except (binascii.Error, ValueError):
        valid = False
    if not valid or media_type not in IMAGE_TYPES or not isinstance(question, str):
        return jsonify({"error": "Send a JPEG, PNG, WebP or GIF image"}), 400
    content = [
        {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": image}},
        {"type": "text", "text": question.strip() or "Løs det som er i bildet."},
    ]
    try:
        return jsonify({"result": call_claude(SOLVER, content, max_tokens=16000, effort="medium", timeout=300)})
    except requests.HTTPError as e:
        try:
            message = e.response.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            message = str(e)
        return jsonify({"error": message}), 502
    except Exception as e:
        return jsonify({"error": str(e)}), 502

if __name__ == "__main__":
    print(f"\n  ZynoX Hive Cloud Server")
    print(f"  API Key : {'OK' if CLAUDE_API_KEY else 'MISSING'}")
    print(f"  Password: SET")
    print(f"  Port    : {PORT}\n")
    app.run(host=HOST, port=PORT, debug=False)
