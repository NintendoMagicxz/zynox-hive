// Feil funnet i gjennomgangen desember 2026. Hver test feilet før rettelsen.
import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import * as path from 'node:path';
import { Relay } from '../lib/relay.js'; import { Client, memoryStore } from '../lib/client.js';
import { Blackordia } from '../src/blackordia.js'; import { openStores } from '../src/store.js'; import { Gateway } from '../src/gateway.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async f => { for (let i = 0; i < 200; i++) { const x = await f(); if (x) return x; await wait(25); } assert.fail('tidsavbrudd: ' + f); };
async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'blackordia-')), relay = new Relay({ wait: 200 }), send = r => relay.handle(JSON.parse(JSON.stringify(r)));
  const d = { calls: [], log: [], fail: null, slow: 0 }, bots = [];
  const api = async (method, p, body) => { d.calls.push({ method, path: p, body }); if (d.slow && method === 'DELETE') await wait(d.slow); const err = d.fail?.(method, p); if (err) throw Object.assign(Error('avvist'), { status: err }); return { id: '5' }; };
  const start = async () => { const b = new Blackordia({ api, relay: send, stores: await openStores(dir), log: x => d.log.push(x) }); b.app = '1'; bots.push(b); await b.load(); return b; };
  t.after(async () => { for (const b of bots) await b.stop().catch(() => {}); await rm(dir, { recursive: true, force: true }); });
  return { dir, d, start, send };
}
const sent = d => d.calls.map(c => c.body?.content || c.body?.data?.content || '').join('\n');

test('skadet brukerfil stopper ikke de andre, og overskrives ikke', async t => {
  const { dir, d, start } = await setup(t), one = await start(); await one.create('11'); await one.create('22'); const id = one.users.get('22').client.s.me.id; await one.stop();
  await writeFile(path.join(dir, 'brukere', '11', 'data.json'), '');
  const two = await start(); assert.equal(two.users.get('22')?.client.s.me.id, id); assert.ok(!two.users.has('11')); assert.match(d.log.join(), /kunne ikke lastes/);
  await two.create('11'); assert.ok(two.users.has('11')); assert.deepEqual((await readdir(path.join(dir, 'brukere'))).sort(), ['11', '11.skadet', '22']);
  await two.erase(two.users.get('11')); assert.deepEqual(await readdir(path.join(dir, 'brukere')), ['22']);
});
test('en mislykket lagring ødelegger ikke de neste, og prøves igjen', async t => {
  const kv = memoryStore(), set = kv.set, c = new Client(async () => { throw Error('av'); }, kv); await c.create('', 'kode'); t.after(() => { c.run++; });
  let bad = true; kv.set = async (k, v) => { if (bad) throw Object.assign(Error('EPERM'), { code: 'EPERM' }); return set(k, v); };
  c.s.me.name = 'Ny'; await assert.rejects(c.save(), /EPERM/); c.save(); await wait(20); // ingen venter på den siste, og programmet skal ikke stoppe
  bad = false; c.tick(); await c.saving;
  const again = new Client(async () => { throw Error('av'); }, kv); await again.unlock('kode'); again.run++; assert.equal(again.s.me.name, 'Ny');
});
test('fartsgrense hos Discord gjør ikke at en melding blir liggende', async t => {
  const { d, start } = await setup(t), bot = await start(), u = await bot.create('11'), del = u.client.s.discord.del;
  del.push({ at: 1 + Date.now() - 1000, path: '/channels/1/messages/2' }); d.fail = m => m === 'DELETE' ? 429 : null;
  await bot.sweep(u); assert.equal(u.client.s.discord.del.length, 1);
  d.fail = m => m === 'DELETE' ? 404 : null; await bot.sweep(u); assert.equal(u.client.s.discord.del.length, 0);
});
test('navn på blokkerte og ukjente gir ikke en mottaker', async t => {
  const { d, start } = await setup(t), bot = await start(), a = await bot.create('11'), pub = { sig: '', dh: '' };
  const cmd = o => bot.handle({ id: '1', token: 'x', type: 2, user: { id: '11' }, data: { name: 'blackordia', options: [{ name: 'send', options: Object.entries(o).map(([name, value]) => ({ name, value })) }] } });
  for (const status of ['request', 'blocked']) {
    a.client.s.contacts = { '000000000001': { id: '000000000001', pub, nick: '', claimed: 'Anna', status, ttl: 30 } }; d.calls.length = 0;
    await cmd({ til: 'Anna', tekst: 'hemmelig' }); assert.equal(a.client.s.msgs.length, 0, status); assert.match(sent(d), /Fant ikke kontakten/);
  }
});
test('gammel albumvisning sletter ikke feil bilde', async t => {
  const { start } = await setup(t), bot = await start(), u = await bot.create('11'), pic = x => 'data:image/jpeg;base64,' + btoa(x), menus = [];
  const album = await u.client.albumOpen('albumkode'); u.album = Object.assign(album, { pics: ['a', 'b', 'c'].map(pic), until: Date.now() + 6e4 }); await u.client.albumSave(album);
  bot.edit = async (_, body) => { const m = body.components[0]?.components[0]; if (m) menus.push(m.options); };
  const pick = value => bot.handle({ id: '1', token: 'x', type: 3, user: { id: '11' }, message: {}, data: { custom_id: 'albslett', values: [value] } });
  await bot.showAlbum({}, u); const first = menus[0][0].value; await pick(first); assert.deepEqual(u.album.pics, ['b', 'c'].map(pic));
  await pick(first); assert.deepEqual(u.album.pics, ['b', 'c'].map(pic));
});
test('ny ID mens den gamle slettes, blir ikke slettet med den', async t => {
  const { d, start } = await setup(t), one = await start(), u = await one.create('11'); u.client.s.discord.del.push({ at: 0, path: '/channels/1/messages/2' }); await u.client.save();
  d.slow = 1500; const gone = one.erase(u), fresh = await one.create('11'); await gone; const id = fresh.client.s.me.id; await fresh.client.save(); await one.stop();
  const two = await start(); assert.equal(two.users.get('11')?.client.s.me.id, id);
});
test('gateway: gir opp en død gjenopptakelse og starter på nytt', async () => {
  const urls = []; class WS extends EventTarget { constructor(url) { super(); urls.push(url); this.readyState = 1; setTimeout(() => this.dispatchEvent(new Event('error')), 1); } send() {} close() {} }
  const g = new Gateway({ token: 't', url: 'wss://hoved', WebSocket: WS, pause: 1, onEvent() {} }); Object.assign(g, { session: 's', resumeUrl: 'wss://borte', seq: 5 });
  g.connect(); await wait(400); g.stop(); assert.ok(urls[0].startsWith('wss://borte')); assert.ok(urls.at(-1).startsWith('wss://hoved'));
});
