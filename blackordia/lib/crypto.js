// Kryptering for Blackordia. Samme format som Hvisk. Bruker bare innebygd WebCrypto, ingen egne algoritmer.
const S = crypto.subtle, te = new TextEncoder(), td = new TextDecoder();
const DH = { name: 'ECDH', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

export const b64 = buf => {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const rnd = n => crypto.getRandomValues(new Uint8Array(n));
export const newId = () => b64(rnd(16));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.byteLength, 0)); let p = 0; for (const x of a) { o.set(new Uint8Array(x), p); p += x.byteLength; } return o; };

// ---- Identitet: ID-en regnes ut fra nøklene, så reléet kan ikke bytte dem ut i det stille.
export async function newIdentity() {
  const sig = await S.generateKey(SIG, true, ['sign', 'verify']);
  const dh = await S.generateKey(DH, true, ['deriveBits']);
  const pub = { sig: b64(await S.exportKey('raw', sig.publicKey)), dh: b64(await S.exportKey('raw', dh.publicKey)) };
  return { id: await idFrom(pub), pub, priv: { sig: await S.exportKey('jwk', sig.privateKey), dh: await S.exportKey('jwk', dh.privateKey) } };
}
export async function idFrom(pub) {
  const s = unb64(pub.sig), d = unb64(pub.dh);
  if (s.length !== 65 || d.length !== 65) throw Error('bad-key');
  const h = new Uint8Array(await S.digest('SHA-256', join(te.encode('hvisk-id-v1'), s, d)));
  return (new DataView(h.buffer).getBigUint64(0) % 10n ** 12n).toString().padStart(12, '0');
}
export const showId = id => id.replace(/(\d{3})(?=\d)/g, '$1 ');
export async function safetyCode(a, b) {
  const h = new Uint8Array(await S.digest('SHA-512', te.encode(['hvisk-safety-v1', ...[a.sig + a.dh, b.sig + b.dh].sort()].join('|'))));
  return Array.from({ length: 12 }, (_, i) => String(h.slice(i * 5, i * 5 + 5).reduce((n, x) => n * 256 + x, 0) % 1e5).padStart(5, '0'));
}

// ---- Signerte forespørsler til reléet
export async function signReq(me, op, body = {}) {
  const r = { op, id: me.id, ts: Date.now(), nonce: newId(), body: JSON.stringify(body) };
  const k = await S.importKey('jwk', me.priv.sig, SIG, false, ['sign']);
  r.sig = b64(await S.sign(SIGN, k, te.encode([r.op, r.id, r.ts, r.nonce, r.body].join('\n'))));
  return r;
}
export async function verifyReq(r, pub) {
  const k = await S.importKey('raw', unb64(pub.sig), SIG, false, ['verify']);
  return S.verify(SIGN, k, unb64(r.sig), te.encode([r.op, r.id, r.ts, r.nonce, r.body].join('\n')));
}

// ---- Meldinger: engangsnøkkel + begge parters faste nøkler -> HKDF -> AES-256-GCM
const importDh = p => S.importKey('raw', unb64(p), DH, false, []);
async function msgKey(priv1, pub1, priv2, pub2, eph, info) {
  const bits = async (priv, pub) => S.deriveBits({ name: 'ECDH', public: await importDh(pub) }, priv, 256);
  const ikm = await S.importKey('raw', join(await bits(priv1, pub1), await bits(priv2, pub2)), 'HKDF', false, ['deriveKey']);
  return S.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: unb64(eph), info }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const context = e => te.encode(['hvisk-msg-v1', e.from, e.to, e.mid].join('|'));
const pad = bytes => {
  const block = bytes.length > 4096 ? 16384 : 256, out = new Uint8Array(Math.ceil((bytes.length + 4) / block) * block);
  new DataView(out.buffer).setUint32(0, bytes.length); out.set(bytes, 4); return out;
};
const unpad = u => u.slice(4, 4 + new DataView(u.buffer).getUint32(0));

export async function seal(me, to, peerPub, mid, payload) {
  const eph = await S.generateKey(DH, false, ['deriveBits']);
  const mine = await S.importKey('jwk', me.priv.dh, DH, false, ['deriveBits']);
  const e = { mid, from: me.id, to, pub: me.pub, eph: b64(await S.exportKey('raw', eph.publicKey)) };
  const iv = rnd(12), info = context(e);
  const key = await msgKey(eph.privateKey, peerPub.dh, mine, peerPub.dh, e.eph, info);
  e.iv = b64(iv);
  e.ct = b64(await S.encrypt({ name: 'AES-GCM', iv, additionalData: info }, key, pad(te.encode(JSON.stringify(payload)))));
  return e;
}
export async function open(me, e) {
  if (e.to !== me.id || await idFrom(e.pub) !== e.from) throw Error('bad-sender');
  const mine = await S.importKey('jwk', me.priv.dh, DH, false, ['deriveBits']), info = context(e);
  const key = await msgKey(mine, e.eph, mine, e.pub.dh, e.eph, info);
  return JSON.parse(td.decode(unpad(new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: unb64(e.iv), additionalData: info }, key, unb64(e.ct))))));
}

// ---- Lagring på enheten: tilfeldig nøkkel, pakket inn med en nøkkel laget av koden din
const pinKey = async (code, salt) => S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
  await S.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
export async function newVault(code) {
  const key = await S.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const salt = rnd(16), iv = rnd(12);
  const wrapped = await S.wrapKey('raw', key, await pinKey(code, salt), { name: 'AES-GCM', iv });
  return { key, meta: { salt: b64(salt), iv: b64(iv), wrapped: b64(wrapped) } };
}
export const openVault = async (code, m) => S.unwrapKey('raw', unb64(m.wrapped), await pinKey(code, unb64(m.salt)),
  { name: 'AES-GCM', iv: unb64(m.iv) }, 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function lockData(key, obj) {
  const iv = rnd(12);
  return { iv: b64(iv), ct: b64(await S.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj)))) };
}
export const unlockData = async (key, d) => JSON.parse(td.decode(await S.decrypt({ name: 'AES-GCM', iv: unb64(d.iv) }, key, unb64(d.ct))));
