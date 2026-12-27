// Klienten: identitet, kontakter, samtaler, forsvinnende meldinger og nødsletting. Ingen UI her.
import * as C from './crypto.js';

export const TTLS = [[30, '30 sekunder'], [300, '5 minutter'], [3600, '1 time'], [86400, '1 døgn']];
const okTtl = t => TTLS.some(x => x[0] === t) ? t : 86400;
// En delt posisjon: et punkt (exact) eller et sted med navn
export const okLoc = l => l && Number.isFinite(l.lat) && Number.isFinite(l.lon) && Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180 ? { lat: +l.lat.toFixed(5), lon: +l.lon.toFixed(5), name: String(l.name || '').slice(0, 80), exact: !!l.exact } : null;
const GIVE_UP = 7 * 864e5;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export class Client extends EventTarget {
  // send(req) -> svar fra reléet. kv: { get, set, clear }
  constructor(send, kv) { super(); Object.assign(this, { post: send, kv, s: null, key: null, online: false, saving: Promise.resolve(), run: 0 }); }
  emit() { this.dispatchEvent(new Event('change')); }
  async exists() { return !!await this.kv.get('meta'); }
  async rpc(op, body, me = this.s.me) { return this.post(await C.signReq(me, op, body)); }

  async create(name, code) {
    const v = await C.newVault(code);
    this.key = v.key;
    this.s = { me: { ...await C.newIdentity(), name }, contacts: {}, msgs: [], outbox: [], seen: [], ttl: 86400, album: null };
    await this.kv.set('meta', v.meta); await this.save(); this.start();
  }
  async unlock(code) {
    this.key = await C.openVault(code, await this.kv.get('meta')); // kaster feil ved gal kode
    this.s = await C.unlockData(this.key, await this.kv.get('data'));
    this.tick(); this.start();
  }
  async lock() { this.run++; await this.saving; this.s = this.key = null; this.online = false; this.emit(); }
  save() {
    const { s, key, run } = this;
    // En feil skal verken stoppe de neste lagringene eller programmet. tick() prøver igjen.
    const job = this.saving.catch(() => {}).then(async () => { if (s && this.killed !== run) { await this.kv.set('data', await C.lockData(key, s)); this.unsaved = false; } });
    job.catch(() => { this.unsaved = true; });
    return this.saving = job;
  }
  async kill() {
    const me = this.s.me;
    this.killed = this.run++; this.s = this.key = null; this.online = false;
    await this.saving.catch(() => {}); await this.kv.clear(); this.emit();
    // Lokale data er borte uansett om reléet svarer.
    return Promise.race([this.rpc('wipe', {}, me).then(() => true, () => false), sleep(5000).then(() => false)]);
  }

  async start() {
    if (this.s.discord?.paused) return this.emit(); // på pause: ikke på nett, og kan ikke finnes
    const run = ++this.run, alive = () => this.run === run;
    this.emit();
    let registered = false, pause = 1000;
    while (alive()) {
      try {
        if (!registered) { await this.rpc('register', { pub: this.s.me.pub }); registered = true; }
        if (!alive()) return;
        if (!this.online) { this.online = true; this.emit(); }
        this.flush();
        const { envs } = await this.rpc('pull');
        if (!alive()) return;
        for (const e of envs) { await this.receive(e); if (!alive()) return; }
        if (envs.length) { await this.save(); if (!alive()) return; await this.rpc('ack', { mids: envs.map(e => e.mid) }); this.emit(); }
        pause = 1000;
      } catch (e) {
        if (!alive()) return;
        if (e.code === 'unregistered') registered = false;
        this.online = false; this.problem = e.code; this.emit();
        await sleep(pause); pause = Math.min(pause * 2, 30000);
      }
    }
  }
  async receive(e) {
    const s = this.s, tag = e.from + e.mid;
    let p; try { p = await C.open(s.me, e); } catch { return; } // ødelagt eller forfalsket: kastes
    if (this.s !== s || s.seen.includes(tag)) return;
    s.seen = [...s.seen.slice(-1999), tag];
    let c = s.contacts[e.from];
    if (c?.status === 'blocked') return;
    if (p.t === 'read' && c && Array.isArray(p.mids)) {
      for (const m of s.msgs) if (m.out && m.peer === e.from && p.mids.includes(m.mid)) m.st = 'read';
    } else if (p.t === 'msg') {
      const img = typeof p.img === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.img) ? p.img : null;
      c ||= s.contacts[e.from] = { id: e.from, pub: e.pub, nick: '', status: 'request', ttl: okTtl(p.ttl) };
      c.claimed = String(p.name || '').slice(0, 40);
      s.msgs.push({ mid: e.mid, peer: e.from, text: String(p.text || '').slice(0, 4000), img, loc: okLoc(p.loc), at: Date.now(), ttl: okTtl(p.ttl), unread: true });
    }
  }

  async addContact(id, nick) {
    id = id.replace(/\D/g, ''); const s = this.s, c = s.contacts[id];
    if (id.length !== 12) throw Error('En ID har 12 sifre.');
    if (id === s.me.id) throw Error('Dette er din egen ID.');
    if (c) { c.status = 'ok'; if (nick) c.nick = nick; } else {
      let pub;
      try { ({ pub } = await this.rpc('lookup', { id })); } catch (e) { throw Error(e.code === 'not-found' ? 'Fant ingen med denne ID-en.' : 'Får ikke kontakt med reléet.'); }
      if (await C.idFrom(pub) !== id) throw Error('Nøklene passer ikke til ID-en. Kontakten ble ikke lagt til.');
      s.contacts[id] = { id, pub, nick, status: 'ok', ttl: s.ttl };
    }
    await this.save(); this.emit(); return id;
  }
  setStatus(id, status) { this.s.contacts[id].status = status; if (status === 'blocked') this.forget(id); else { this.save(); this.emit(); } }
  forget(id) { const s = this.s; s.msgs = s.msgs.filter(m => m.peer !== id); s.outbox = s.outbox.filter(o => o.peer !== id); this.save(); this.emit(); }
  send(peer, { text = '', img = null, loc = null }) {
    const s = this.s, ttl = s.contacts[peer].ttl, mid = C.newId();
    s.msgs.push({ mid, peer, text, img, loc, ttl, at: Date.now(), out: true, st: 'wait' });
    s.outbox.push({ mid, peer, at: Date.now(), payload: { t: 'msg', text, img, loc, ttl, name: s.me.name } });
    this.save(); this.emit(); return this.flush();
  }
  markRead(peer, only) { // only: bare disse meldings-ID-ene
    const s = this.s, now = Date.now(), fresh = s.msgs.filter(m => m.peer === peer && m.unread && (!only || only.includes(m.mid)));
    if (!fresh.length || s.contacts[peer].status !== 'ok') return;
    for (const m of fresh) { m.unread = false; m.exp = now + m.ttl * 1000; }
    if (s.receipts !== false) s.outbox.push({ mid: C.newId(), peer, at: now, payload: { t: 'read', mids: fresh.map(m => m.mid) } });
    this.save(); this.flush();
  }
  async flush() {
    if (this.flushing) { this.again = true; return; }
    this.flushing = true; const s = this.s;
    try {
      do {
        this.again = false;
        for (const o of [...s.outbox]) {
          const m = s.msgs.find(x => x.mid === o.mid && x.out);
          try {
            await this.rpc('send', { env: await C.seal(s.me, o.peer, s.contacts[o.peer].pub, o.mid, o.payload) }, s.me);
            if (m) { if (m.st === 'wait') m.st = 'sent'; m.exp = Date.now() + m.ttl * 1000; }
          } catch (e) {
            if (e.code !== 'too-big' && Date.now() - o.at < GIVE_UP) { if (e.code === 'not-found' || e.code === 'full') continue; return; }
            if (m) m.st = 'failed';
          }
          s.outbox = s.outbox.filter(x => x !== o);
          if (this.s !== s) return;
          this.save(); this.emit();
        }
      } while (this.again && this.s === s);
    } finally { this.flushing = false; }
  }
  async pause(on) {
    this.s.discord.paused = on; await this.save();
    if (!on) return void this.start();
    this.run++; this.online = false; this.emit();
    await this.rpc('wipe', {}).catch(() => {}); // meldinger venter hos avsenderen til vi er tilbake
  }
  tick() { // sletter utløpte meldinger
    const s = this.s; if (!s) return;
    if (this.unsaved) { this.unsaved = false; this.save(); }
    const left = s.msgs.filter(m => !(m.exp <= Date.now()));
    if (left.length !== s.msgs.length) { s.msgs = left; this.save(); this.emit(); }
  }
  safety(id) { return C.safetyCode(this.s.me.pub, this.s.contacts[id].pub); }

  // Album med egen kode, kryptert inne i det allerede krypterte lageret
  async albumOpen(code) {
    const s = this.s;
    if (!s.album) { const v = await C.newVault(code); s.album = { meta: v.meta, data: await C.lockData(v.key, []) }; await this.save(); return { key: v.key, pics: [] }; }
    const key = await C.openVault(code, s.album.meta);
    return { key, pics: await C.unlockData(key, s.album.data) };
  }
  async albumSave(a) { this.s.album.data = await C.lockData(a.key, a.pics); await this.save(); }
}

export function memoryStore() { const m = new Map(); return { get: async k => m.get(k), set: async (k, v) => { m.set(k, v); }, clear: async () => m.clear() }; }
export function browserStore(name = 'hvisk') {
  const db = new Promise((ok, no) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, f) => { const t = (await db).transaction('kv', mode), r = f(t.objectStore('kv')); return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
  return { get: k => tx('readonly', o => o.get(k)), set: (k, v) => tx('readwrite', o => o.put(v, k)), clear: () => tx('readwrite', o => o.clear()) };
}
export const httpRelay = (url = '/api') => async req => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({ error: 'offline' }));
  if (j.error) throw Object.assign(Error(j.error), { code: j.error });
  return j;
};
