// Forbindelsen til Discord: REST-kall og en WebSocket som holder seg selv i live.
const API = 'https://discord.com/api/v10';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FATAL = { 4004: 'Discord godtok ikke bot-tokenet.', 4010: 'Ugyldig shard.', 4011: 'Boten er på for mange servere for denne utgaven.', 4012: 'Ugyldig API-versjon.', 4013: 'Ugyldige intents.', 4014: 'Boten mangler tillatelse til intents.' };

// api(metode, sti, body, filer) -> svar fra Discord. filer: [{ name, data, type }]
export const discordApi = (token, { base = API, fetch: get = fetch } = {}) => async (method, path, body, files = []) => {
  for (let i = 0; ; i++) {
    const headers = { authorization: 'Bot ' + token, 'user-agent': 'DiscordBot (blackordia, 0.1)' };
    let data;
    if (files.length) {
      data = new FormData();
      data.append('payload_json', JSON.stringify(body));
      files.forEach((f, n) => data.append(`files[${n}]`, new Blob([f.data], { type: f.type || 'image/jpeg' }), f.name));
    } else if (body !== undefined) { headers['content-type'] = 'application/json'; data = JSON.stringify(body); }
    const r = await get(base + path, { method, headers, body: data, signal: AbortSignal.timeout(20000) });
    const j = r.status === 204 ? null : await r.json().catch(() => null);
    if (r.ok) return j;
    if (r.status === 429 && i < 5) { await sleep(Math.min(j?.retry_after ?? 1, 60) * 1000 + 50); continue; }
    throw Object.assign(Error(`Discord svarte ${r.status}: ${j?.message || ''}`), { status: r.status, code: j?.code });
  }
};

export class Gateway {
  constructor({ token, url, onEvent, onFatal = () => {}, WebSocket: WS = globalThis.WebSocket, pause = 1000 }) {
    Object.assign(this, { token, url, onEvent, onFatal, WS, firstPause: pause, pause, session: null, resumeUrl: null, seq: null, misses: 0, stopped: false });
  }
  connect() {
    if (this.stopped) return;
    const ws = this.ws = new this.WS((this.session ? this.resumeUrl : this.url) + '/?v=10&encoding=json');
    // Kommer det ikke noe Hello, er forbindelsen død.
    this.hello = setTimeout(() => this.drop(ws), 20000);
    ws.addEventListener('message', e => { if (ws === this.ws) this.receive(ws, JSON.parse(e.data)); });
    ws.addEventListener('close', e => { if (ws === this.ws) this.closed(e.code); });
    ws.addEventListener('error', () => { if (ws === this.ws) this.drop(ws); });
  }
  send(op, d) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ op, d })); }
  clear() { clearTimeout(this.hello); clearTimeout(this.first); clearInterval(this.beat); }
  drop(ws) { this.closed(4000); try { ws.close(4000); } catch { /* allerede lukket */ } }
  closed(code) {
    this.clear(); this.ws = null;
    if (this.stopped) return;
    if (FATAL[code]) { this.stopped = true; return this.onFatal(FATAL[code]); }
    if (code === 4007 || code === 4009 || ++this.misses >= 3) this.session = null; // svarer ikke adressen for gjenopptakelse, starter vi på nytt
    setTimeout(() => this.connect(), this.pause * (1 + Math.random()));
    this.pause = Math.min(this.pause * 2, 60000);
  }
  receive(ws, { op, d, s, t }) {
    if (s != null) this.seq = s;
    const beat = () => {
      if (this.waiting) return this.drop(ws); // forrige hjerteslag fikk aldri svar
      this.waiting = true; this.send(1, this.seq);
    };
    if (op === 10) {
      clearTimeout(this.hello); this.waiting = false; this.misses = 0;
      this.first = setTimeout(() => { beat(); this.beat = setInterval(beat, d.heartbeat_interval); }, d.heartbeat_interval * Math.random());
      if (this.session) this.send(6, { token: this.token, session_id: this.session, seq: this.seq });
      else this.send(2, { token: this.token, intents: 0, properties: { os: process.platform, browser: 'blackordia', device: 'blackordia' } });
    } else if (op === 11) this.waiting = false;
    else if (op === 1) this.send(1, this.seq);
    else if (op === 7) this.drop(ws);
    else if (op === 9) { if (!d) { this.session = null; this.seq = null; } this.drop(ws); }
    else if (op === 0) {
      if (t === 'READY') { this.session = d.session_id; this.resumeUrl = d.resume_gateway_url; }
      if (t === 'READY' || t === 'RESUMED') this.pause = this.firstPause;
      this.onEvent(t, d);
    }
  }
  stop() { this.stopped = true; this.clear(); try { this.ws?.close(1000); } catch { /* allerede lukket */ } }
}
