"""
HiveNet Seek - one chat box, several AI models.
Keys stay on the server; the browser only ever sees text and token counts.
"""

import json, os

import anthropic
import requests
from flask import Blueprint, Response, jsonify, request, send_from_directory

HERE = os.path.dirname(os.path.abspath(__file__))
REFUSAL_FALLBACK_BETA = "server-side-fallback-2026-07-01"
CLAUDE_MODELS = {
    "claude-opus-5-6":   {"name": "Claude Opus 5.6",   "note": "smartest, dyrest",    "fallback": True},
    "claude-sonnet-5-6": {"name": "Claude Sonnet 5.6", "note": "halv pris", "fallback": True},
    "claude-haiku-5-5":  {"name": "Claude Haiku 5.5",  "note": "billigst",     "fallback": False},
}
SYSTEM = "You are HiveNet Seek, a helpful assistant. Answer in the language the user writes in."
SAVE = " Keep answers short: lead with the answer and skip extras unless asked."


def available_models():
    models = []
    if os.getenv("ANTHROPIC_API_KEY"):
        models += [{"id": k, "name": v["name"], "note": v["note"]} for k, v in CLAUDE_MODELS.items()]
    # OpenAI appears only when both the key and the model name are configured
    if os.getenv("OPENAI_API_KEY") and os.getenv("OPENAI_MODEL"):
        models.append({"id": "openai", "name": os.environ["OPENAI_MODEL"], "note": "OpenAI"})
    return models


def clean_messages(raw):
    """Return validated messages, or None when the request is malformed."""
    if not isinstance(raw, list) or not raw:
        return None
    out = []
    for m in raw:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant"):
            return None
        text = m.get("content")
        if not isinstance(text, str) or not text.strip():
            return None
        out.append({"role": m["role"], "content": text})
    return out if out[0]["role"] == "user" and out[-1]["role"] == "user" else None


def stream_claude(model, messages, save):
    extra = {}
    if CLAUDE_MODELS[model]["fallback"]:
        extra = {"betas": [REFUSAL_FALLBACK_BETA], "fallbacks": "default"}
    with anthropic.Anthropic().beta.messages.stream(
        model=model,
        max_tokens=64000,
        system=SYSTEM + (SAVE if save else ""),
        output_config={"effort": "low" if save else "medium"},
        cache_control={"type": "ephemeral"},
        messages=messages,
        **extra,
    ) as stream:
        for text in stream.text_stream:
            yield {"text": text}
        final = stream.get_final_message()
    u = final.usage
    yield {
        "done": True,
        "stop": final.stop_reason,
        "input": u.input_tokens + (u.cache_read_input_tokens or 0) + (u.cache_creation_input_tokens or 0),
        "output": u.output_tokens,
    }


def stream_openai(messages, save):
    with requests.post(
        "https://api.openai.com/v1/chat/completions",
        headers={"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"},
        json={
            "model": os.environ["OPENAI_MODEL"],
            "messages": [{"role": "system", "content": SYSTEM + (SAVE if save else "")}] + messages,
            "stream": True,
            "stream_options": {"include_usage": True},
        },
        stream=True,
        timeout=(10, 300),
    ) as r:
        r.raise_for_status()
        usage, stop = {}, None
        for line in r.iter_lines():
            if not line.startswith(b"data: ") or line == b"data: [DONE]":
                continue
            chunk = json.loads(line[6:])
            usage = chunk.get("usage") or usage
            for choice in chunk.get("choices", []):
                stop = choice.get("finish_reason") or stop
                text = choice.get("delta", {}).get("content")
                if text:
                    yield {"text": text}
    yield {
        "done": True,
        "stop": "max_tokens" if stop == "length" else stop,
        "input": usage.get("prompt_tokens", 0),
        "output": usage.get("completion_tokens", 0),
    }


def explain(e):
    """Short user-facing error. Never includes keys or raw response bodies."""
    status = getattr(e, "status_code", None)
    if status is None and getattr(e, "response", None) is not None:
        status = e.response.status_code
    if status in (401, 403):
        return "API-nøkkelen ble avvist. Sjekk .env på serveren."
    if status == 404:
        return "Modellen finnes ikke eller er ikke tilgjengelig for denne nøkkelen."
    if status == 429:
        return "For mange forespørsler, eller kvoten er brukt opp. Prøv igjen senere."
    if status == 400:
        return "Forespørselen ble avvist. Sjekk saldoen på kontoen, eller start en ny chat."
    if status:
        return f"AI-tjenesten svarte med feil {status}. Prøv igjen."
    if isinstance(e, (anthropic.APIConnectionError, requests.RequestException)):
        return "Fikk ikke kontakt med AI-tjenesten."
    return "Noe gikk galt på serveren."


def create_seek(sessions, default_password):
    bp = Blueprint("seek", __name__)

    def denied():
        if request.headers.get("x-session-token", "") not in sessions:
            return jsonify({"error": "Not authenticated"}), 401

    @bp.route("/seek")
    def page():
        return send_from_directory(HERE, "seek.html")

    @bp.route("/api/seek/models")
    def models():
        return denied() or jsonify({"models": available_models(), "default_password": default_password})

    @bp.route("/api/seek/chat", methods=["POST"])
    def chat():
        no = denied()
        if no:
            return no
        data = request.get_json(silent=True)
        data = data if isinstance(data, dict) else {}
        messages, model = clean_messages(data.get("messages")), data.get("model")
        if messages is None:
            return jsonify({"error": "Ugyldig melding"}), 400
        if model not in [m["id"] for m in available_models()]:
            return jsonify({"error": "Ukjent modell"}), 400
        save = bool(data.get("save", True))

        def events():
            try:
                source = stream_openai(messages, save) if model == "openai" else stream_claude(model, messages, save)
                for event in source:
                    yield json.dumps(event) + "\n"
            except Exception as e:
                print(f"[seek] {type(e).__name__} status={getattr(e, 'status_code', '-')}")
                yield json.dumps({"error": explain(e)}) + "\n"

        return Response(events(), mimetype="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    return bp
