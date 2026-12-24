import test from 'node:test'; import assert from 'node:assert/strict';
import * as C from '../public/crypto.js'; import { Relay } from '../public/relay.js'; import { Client, memoryStore } from '../public/client.js';
const until = async f => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise(r => setTimeout(r, 25)); } assert.fail('tidsavbrudd: ' + f); };
const code = c => e => e.code === c;
async function pair() {
  const seen = [], relay = new Relay({ wait: 200, onEnvelope: e => seen.push(e) }), mk = async n => { const kv = memoryStore(), c = new Client(r => relay.handle(JSON.parse(JSON.stringify(r))), kv); await c.create(n, 'hemmelig'); await until(() => c.online); return c; };
  const a = await mk('A'), b = await mk('B'); return { relay, seen, a, b, end: () => { a.run++; b.run++; } };
}
test('kryptering: bare mottakeren åpner, endringer avvises', async () => {
  const [a, b, x] = await Promise.all([C.newIdentity(), C.newIdentity(), C.newIdentity()]);
  const e = await C.seal(a, b.id, b.pub, 'm1', { text: 'hei' });
  assert.deepEqual(await C.open(b, e), { text: 'hei' });
  await assert.rejects(C.open({ ...x, id: b.id }, e));
  await assert.rejects(C.open(b, { ...e, mid: 'm2' }));
  await assert.rejects(C.open(b, { ...e, from: x.id, pub: x.pub }));
  await assert.rejects(C.open(b, { ...e, pub: x.pub }), /bad-sender/);
  assert.deepEqual(await C.safetyCode(a.pub, b.pub), await C.safetyCode(b.pub, a.pub));
});
test('reléet: signatur, gjentakelse og falsk avsender', async () => {
  const r = new Relay({ wait: 10 }), a = await C.newIdentity(), b = await C.newIdentity();
  await assert.rejects(r.handle(await C.signReq(a, 'pull')), code('unregistered'));
  for (const u of [a, b]) await r.handle(await C.signReq(u, 'register', { pub: u.pub }));
  const q = await C.signReq(a, 'pull'); await r.handle(q);
  await assert.rejects(r.handle(q), code('replay'));
  await assert.rejects(r.handle({ ...await C.signReq(b, 'pull'), id: a.id }), code('bad-signature'));
  await assert.rejects(r.handle(await C.signReq({ ...b, id: a.id }, 'register', { pub: b.pub })), code('bad-id'));
  await assert.rejects(r.handle(await C.signReq(b, 'send', { env: await C.seal(a, b.id, b.pub, 'm', {}) })), code('bad-request'));
  await assert.rejects(r.handle(await C.signReq(a, '__proto__')), code('bad-request'));
});
test('samtale: forespørsel, lest, utløp, blokkering, kryptert på reléet', async () => {
  const { a, b, seen, relay, end } = await pair();
  await a.addContact(b.s.me.id, 'B'); a.s.contacts[b.s.me.id].ttl = 30;
  await a.send(b.s.me.id, { text: 'møt meg klokka ni' });
  await until(() => b.s.msgs.length); const m = b.s.msgs[0], aid = a.s.me.id;
  assert.equal(m.text, 'møt meg klokka ni'); assert.equal(b.s.contacts[aid].status, 'request');
  assert.ok(!JSON.stringify(seen).includes('klokka'));
  b.markRead(aid); assert.ok(m.unread); // ingen kvittering før forespørselen er godtatt
  b.setStatus(aid, 'ok'); b.markRead(aid); await until(() => a.s.msgs[0].st === 'read');
  await until(() => relay.bytes === 0);
  m.exp = 1; b.tick(); assert.equal(b.s.msgs.length, 0);
  b.setStatus(aid, 'blocked'); await a.send(b.s.me.id, { text: 'hallo' }); await until(() => relay.bytes === 0);
  assert.equal(b.s.msgs.length, 0); end();
});
test('lås, album og nødbryter', async () => {
  const { a, b, relay, end } = await pair(), id = a.s.me.id;
  const al = await a.albumOpen('albumkode'); al.pics.push('x'); await a.albumSave(al);
  await assert.rejects(a.albumOpen('feilkode'));
  await a.lock(); assert.equal(a.s, null); await assert.rejects(a.unlock('feil-kode')); await a.unlock('hemmelig');
  assert.equal(a.s.me.id, id); assert.deepEqual((await a.albumOpen('albumkode')).pics, ['x']);
  a.save(); assert.equal(await a.kill(), true);
  assert.equal(await a.kv.get('meta'), undefined); assert.equal(await a.kv.get('data'), undefined);
  assert.ok(!relay.users.has(id)); await assert.rejects(b.addContact(id, ''), /Fant ingen/); end();
});
test('meldinger venter når reléet er startet på nytt', async () => {
  const { a, b, relay, end } = await pair(); await a.addContact(b.s.me.id, 'B');
  relay.users.clear(); await a.send(b.s.me.id, { text: 'sen' });
  await until(() => b.s.msgs.length === 1); end();
});
