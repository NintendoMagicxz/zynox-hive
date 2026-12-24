// Reléet: tar imot lukkede konvolutter og holder dem i minnet til mottakeren har hentet dem.
// Ingenting skrives til disk.
import { idFrom, verifyReq } from './crypto.js';

const SKEW = 5 * 60e3, KEEP = 7 * 864e5, MAX_QUEUE = 300, MAX_BYTES = 256e6, MAX_ENV = 2.5e6, PER_MIN = 240, MAX_USERS = 1e5;
const fail = code => { throw Object.assign(Error(code), { code }); };

export class Relay {
  constructor({ wait = 25000, onEnvelope } = {}) {
    Object.assign(this, { wait, onEnvelope, users: new Map(), nonces: new Map(), bytes: 0 });
  }
  async handle(r) {
    if (!r || typeof r !== 'object' || ['op', 'id', 'nonce', 'body', 'sig'].some(k => typeof r[k] !== 'string') || r.nonce.length > 40) fail('bad-request');
    if (!(Math.abs(Date.now() - r.ts) < SKEW)) fail('clock');
    let body, user = this.users.get(r.id), pub = user?.pub;
    try { body = JSON.parse(r.body); } catch { fail('bad-request'); }
    if (r.op === 'register') {
      pub = { sig: body?.pub?.sig, dh: body?.pub?.dh };
      if (await idFrom(pub).catch(() => 0) !== r.id) fail('bad-id');
    }
    if (!pub) fail('unregistered');
    if (!await verifyReq(r, pub).catch(() => false)) fail('bad-signature');
    if (this.nonces.has(r.nonce)) fail('replay');
    this.nonces.set(r.nonce, Date.now());
    if (r.op === 'register') {
      if (!this.users.has(r.id)) {
        if (this.users.size >= MAX_USERS) fail('full');
        this.users.set(r.id, { pub, queue: [], hits: 0, minute: 0 });
      }
      return {};
    }
    user = this.users.get(r.id) || fail('unregistered');
    const min = Math.floor(Date.now() / 6e4);
    if (user.minute !== min) { user.minute = min; user.hits = 0; }
    if (++user.hits > PER_MIN) fail('slow-down');
    if (!['lookup', 'send', 'pull', 'ack', 'wipe'].includes(r.op)) fail('bad-request');
    return this[r.op](r.id, user, body || {});
  }
  lookup(_, __, { id }) { return { pub: (this.users.get(id) || fail('not-found')).pub }; }
  send(id, _, { env: e }) {
    if (!e || e.from !== id || ['mid', 'to', 'eph', 'iv', 'ct'].some(k => typeof e[k] !== 'string')) fail('bad-request');
    const to = this.users.get(e.to) || fail('not-found');
    const size = JSON.stringify(e).length;
    if (size > MAX_ENV) fail('too-big');
    if (to.queue.some(q => q.env.mid === e.mid && q.env.from === id)) return {};
    if (to.queue.length >= MAX_QUEUE || this.bytes + size > MAX_BYTES) fail('full');
    to.queue.push({ env: e, size, at: Date.now() }); this.bytes += size;
    this.onEnvelope?.(e); to.wake?.();
    return {};
  }
  async pull(_, user) {
    user.wake?.();
    if (!user.queue.length) await new Promise(done => {
      const t = setTimeout(done, this.wait);
      user.wake = () => { clearTimeout(t); user.wake = null; done(); };
    });
    let n = 0; // omtrent 5 MB per henting
    return { envs: user.queue.filter(q => (n += q.size) - q.size < 5e6).map(q => q.env) };
  }
  ack(_, user, { mids }) { if (Array.isArray(mids)) this.drop(user, q => mids.includes(q.env.mid)); return {}; }
  wipe(id, user) { this.drop(user, () => true); this.users.delete(id); user.wake?.(); return {}; }
  drop(user, test) { user.queue = user.queue.filter(q => !test(q) || (this.bytes -= q.size, false)); }
  sweep() {
    const now = Date.now();
    for (const [n, t] of this.nonces) if (now - t > 2 * SKEW) this.nonces.delete(n);
    for (const u of this.users.values()) this.drop(u, q => now - q.at > KEEP);
  }
}
