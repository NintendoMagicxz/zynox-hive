import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import * as path from 'node:path';
import { Relay } from '../public/relay.js'; import { Client, memoryStore } from '../public/client.js';
import { HviskBot, COMMANDS, plain, batches } from '../discord/hvisk-bot.js'; import { openStores } from '../discord/store.js'; import { discordApi, Gateway } from '../discord/gateway.js';

const until = async f => { for (let i = 0; i < 400; i++) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 25)); } assert.fail('tidsavbrudd: ' + f); };
let n = 1000;
// Etterligner Discords REST-API og husker hva som vises.
function fakeDiscord() {
  const calls = [], live = new Map(), tokens = new Map(), d = { calls, live, fail: null };
  d.api = async (method, path, body, file) => {
    calls.push({ method, path, body, file });
    const err = d.fail?.(method, path); if (err) throw Object.assign(Error('avvist'), { status: err });
    let m;
    if (path === '/users/@me/channels') return { id: '9' + body.recipient_id };
    if ((m = path.match(/^\/channels\/(\d+)\/messages$/))) { const id = String(n++); live.set(id, { ...body, id, channel_id: m[1], flags: 0 }); return { id }; }
    if (method === 'DELETE' && (m = path.match(/messages\/(.+)$/))) { live.delete(m[1] === '@original' ? tokens.get(path.split('/')[3]) : m[1]); return null; }
    if ((m = path.match(/^\/interactions\/\d+\/(\w+)\/callback$/))) {
      if ([4, 5].includes(body.type)) { const id = String(n++); live.set(id, { ...body.data, id }); tokens.set(m[1], id); }
      if (body.type === 7) live.set(tokens.get(m[1]), { ...live.get(tokens.get(m[1])), ...body.data });
      return null;
    }
    if ((m = path.match(/^\/webhooks\/1\/(\w+)\/messages\/@original$/))) { const id = tokens.get(m[1]); live.set(id, { ...live.get(id), ...body, file }); return { id }; }
    if (/^\/webhooks\/1\/\w+$/.test(path)) { const id = String(n++); live.set(id, { ...body, id, file }); return { id }; }
    throw Error('ukjent kall ' + method + ' ' + path);
  };
  d.user = (bot, id) => {
    const go = async i => { const token = 'tok' + n++; if (i.message) tokens.set(token, i.message.id); await bot.handle({ id: String(n++), token, user: { id }, ...i }); return live.get(tokens.get(token)); };
    return {
      cmd: (name, o = {}, type = 2) => go({ type, data: { options: [{ name, options: Object.entries(o).map(([name, value]) => ({ name, value, focused: type === 4 })) }] } }),
      click: (message, custom_id) => go({ type: 3, message, channel_id: message.channel_id, data: { custom_id } }),
      modal: (custom_id, value) => go({ type: 5, data: { custom_id, components: [{ type: 18, component: { custom_id: 'tekst', value } }] } }),
      dms: () => [...live.values()].filter(m => m.channel_id === '9' + id),
    };
  };
  return d;
}
const ids = m => (m.components || []).flatMap(r => r.components.map(c => c.custom_id));
async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hvisk-')), relay = new Relay({ wait: 200 }), send = r => relay.handle(JSON.parse(JSON.stringify(r))), log = [];
  const discord = fakeDiscord(), start = async () => { const b = new HviskBot({ api: discord.api, relay: send, stores: await openStores(dir), log: x => log.push(x) }); b.app = '1'; await b.load(); return b; };
  const bot = await start(), web = new Client(send, memoryStore()); await web.create('Webben', 'hemmelig'); await until(() => web.online);
  t.after(async () => { web.run++; await bot.stop(); await rm(dir, { recursive: true, force: true }); });
  const join = async uid => { const u = discord.user(bot, uid), intro = await u.cmd('start'); assert.match(intro.content, /mindre privat/); assert.equal(intro.flags, 64); await u.click(intro, 'lag'); u.id = bot.users.get(uid).client.s.me.id; await until(() => relay.users.has(u.id)); return u; };
  return { dir, relay, discord, bot, web, log, start, join };
}

test('nettutgaven til Discord: forespørsel, vis, lest og sletting', async t => {
  const { discord, bot, web, join } = await setup(t), a = await join('11');
  await web.addContact(a.id, 'A'); web.s.contacts[a.id].ttl = 30;
  await web.send(a.id, { text: 'hemmelig *plan* @everyone' });
  const [note] = await until(() => a.dms().length && a.dms());
  assert.ok(!JSON.stringify(note).includes('plan')); assert.ok(!JSON.stringify(note).includes('Webben'));
  assert.equal(web.s.msgs[0].st, 'sent');
  const shown = await a.click(note, 'godta:' + web.s.me.id);
  assert.equal(shown.embeds[0].description, 'hemmelig \\*plan\\* @everyone'); assert.deepEqual(shown.allowed_mentions, { parse: [] });
  await until(() => web.s.msgs[0].st === 'read');
  bot.tick(); await bot.users.get('11').work; assert.equal(a.dms().length, 1);
  for (const x of bot.users.get('11').client.s.discord.del) x.at = 1;
  bot.tick(); await until(() => a.dms().length === 0);
  await web.send(a.id, { text: 'en til' }); await until(() => a.dms().length === 1); // kjent kontakt varsles også
  assert.deepEqual(ids(a.dms()[0]), ['vis:' + web.s.me.id]);
});
test('Discord til nettutgaven og mellom to Discord-brukere', async t => {
  const { discord, bot, web, join } = await setup(t), a = await join('11'), b = await join('22');
  assert.match((await a.cmd('send', { til: web.s.me.id, tekst: 'hei' })).content, /^Sendt/);
  await until(() => web.s.msgs[0]?.text === 'hei');
  assert.match((await a.cmd('send', { til: '000000000000', tekst: 'hei' })).content + JSON.stringify([...discord.live.values()].at(-1)), /Fant ingen/);
  const card = await a.cmd('del'); assert.equal(card.flags, undefined); assert.deepEqual(ids(card), ['skriv:' + a.id]);
  await b.click(card, 'skriv:' + a.id); assert.equal(discord.calls.at(-1).body.type, 9);
  assert.match((await b.modal('send:' + a.id, 'fra b')).content, /^Sendt/);
  const [note] = await until(() => a.dms().length && a.dms());
  assert.equal((await a.click(note, 'godta:' + b.id)).embeds[0].description, 'fra b');
  await b.cmd('kontakt', { til: a.id, navn: 'Anna', forsvinner: 300 }); assert.equal(bot.users.get('22').client.s.contacts[a.id].ttl, 300);
  await b.cmd('send', { til: 'an' }, 4); assert.equal(discord.calls.at(-1).body.data.choices[0].value, a.id);
});
test('omstart beholder ID-en, og ingenting ligger i klartekst', async t => {
  const { dir, bot, web, start, join, discord } = await setup(t), a = await join('11');
  await a.cmd('send', { til: web.s.me.id, tekst: 'klartekst' }); await bot.stop();
  for (const f of await readdir(path.join(dir, 'brukere', '11'))) assert.ok(!(await readFile(path.join(dir, 'brukere', '11', f), 'utf8')).includes('klartekst'));
  const again = await start(); t.after(() => again.stop());
  assert.equal(again.users.get('11').client.s.me.id, a.id);
  assert.match((await discord.user(again, '11').cmd('innboks')).content, /din siste er sendt/);
});
test('stengte DM-er: innboksen virker, og svaret er bare synlig for brukeren', async t => {
  const { discord, web, join, bot } = await setup(t), a = await join('11');
  discord.fail = (m, p) => p.startsWith('/channels/') && m === 'POST' ? 403 : null;
  await web.addContact(a.id, ''); await web.send(a.id, { text: 'x'.repeat(4000) }); await web.send(a.id, { img: 'data:image/jpeg;base64,/9j/' });
  await until(() => bot.users.get('11').client.s.msgs.length === 2 && bot.users.get('11').quietUntil);
  const box = await a.cmd('innboks'); assert.equal(box.flags, 64);
  const shown = await a.click(box, ids(box)[0]); assert.equal(shown.embeds[0].description.length, 4000);
  const extra = [...discord.live.values()].at(-1); assert.equal(extra.flags, 64); assert.equal(extra.file.data.length, 3);
  assert.ok(bot.users.get('11').client.s.discord.del.every(x => x.path.startsWith('/webhooks/') && x.at <= Date.now() + 14 * 60e3));
});
test('feil under visning mister ikke meldingen', async t => {
  const { discord, web, join, bot } = await setup(t), a = await join('11');
  await web.addContact(a.id, ''); await web.send(a.id, { text: 'viktig' });
  const [note] = await until(() => a.dms().length && a.dms());
  discord.fail = (m) => m === 'PATCH' ? 500 : null;
  await a.click(note, 'godta:' + web.s.me.id); assert.ok(bot.users.get('11').client.s.msgs[0].unread);
  discord.fail = null;
  assert.equal((await a.click(note, 'vis:' + web.s.me.id)).embeds[0].description, 'viktig');
});
test('slett alt fjerner data, varsler og ID', async t => {
  const { dir, relay, discord, web, join, bot } = await setup(t), a = await join('11');
  await web.addContact(a.id, ''); await web.send(a.id, { text: 'hei' }); await until(() => a.dms().length);
  await until(() => Object.keys(bot.users.get('11').client.s.discord.notes).length);
  const ask = await a.cmd('slett'); assert.match((await a.click(ask, 'slettalt')).content, /Alt er slettet/);
  assert.equal(a.dms().length, 0); assert.ok(!relay.users.has(a.id)); assert.deepEqual(await readdir(path.join(dir, 'brukere')), []);
  assert.match((await a.cmd('id')).content, /mindre privat/);
});
test('blokkert avsender varsler ikke', async t => {
  const { web, join, bot } = await setup(t), a = await join('11');
  await web.addContact(a.id, ''); await web.send(a.id, { text: 'hei' });
  const [note] = await until(() => a.dms().length && a.dms()); const before = (await a.click(note, 'blokk:' + web.s.me.id)); assert.equal(before.content, 'Blokkert.');
  await web.send(a.id, { text: 'igjen' }); await new Promise(r => setTimeout(r, 300));
  assert.equal(bot.users.get('11').client.s.msgs.length, 0); assert.equal(a.dms().length, 1);
});
test('formatering og grenser', () => {
  assert.equal(plain('[bank](https://ond.no/a_b) ||x||'), '\\[bank\\](https://ond.no/a_b) \\|\\|x\\|\\|');
  const many = Array.from({ length: 13 }, (_, i) => ({ mid: 'm' + i, text: '*'.repeat(4000), at: 1, ttl: i < 6 ? 30 : 300 })), out = batches(many, 'A');
  assert.deepEqual(out.flatMap(b => b.mids), many.map(m => m.mid));
  for (const b of out) { assert.ok(b.embeds.length <= 10); assert.ok(b.embeds.reduce((s, e) => s + e.description.length + 1, 0) <= 6000); for (const e of b.embeds) { assert.ok(e.description.length <= 4096); assert.match(e.description, /^(\\\*)+$/); } }
  const names = /^[-_\p{L}\p{N}]{1,32}$/u, walk = o => { assert.match(o.name, names); assert.ok(o.description.length <= 100); o.options?.forEach(walk); }; COMMANDS.forEach(walk);
});
test('REST venter ved fartsgrense, og sender filer', async () => {
  const seen = [], answers = [new Response('{"retry_after":0.01}', { status: 429 }), new Response('{"id":"1"}'), new Response(null, { status: 204 }), new Response('{"code":50007,"message":"nei"}', { status: 403 })];
  const api = discordApi('hemmelig', { base: 'http://x', fetch: async (u, o) => { seen.push(o); return answers.shift(); } });
  assert.deepEqual(await api('POST', '/a', { b: 1 }), { id: '1' }); assert.equal(seen.length, 2);
  assert.equal(await api('POST', '/a', {}, { name: 'b.jpg', data: new Uint8Array(3) }), null); assert.equal(seen[2].body.get('files[0]').size, 3);
  await assert.rejects(api('GET', '/a'), e => e.status === 403 && e.code === 50007 && !e.message.includes('hemmelig'));
});
test('gateway: identifiserer seg, gjenopptar, gir opp ved feil token', async () => {
  const socks = [], events = []; let fatal;
  class WS extends EventTarget { constructor(url) { super(); Object.assign(this, { url, readyState: 1, out: [] }); socks.push(this); } send(x) { this.out.push(JSON.parse(x)); } close() { this.readyState = 3; }
    in(o) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(o) })); } end(code) { this.dispatchEvent(Object.assign(new Event('close'), { code })); } }
  const g = new Gateway({ token: 't', url: 'wss://a', WebSocket: WS, pause: 1, onEvent: (t, d) => events.push(t), onFatal: m => fatal = m });
  const hello = { op: 10, d: { heartbeat_interval: 20 } };
  g.connect(); socks[0].in(hello); assert.equal(socks[0].out[0].op, 2); assert.equal(socks[0].out[0].d.intents, 0);
  socks[0].in({ op: 0, s: 1, t: 'READY', d: { session_id: 's', resume_gateway_url: 'wss://b' } });
  await until(() => socks.length === 2); // ingen svar på hjerteslag: ny forbindelse
  assert.ok(socks[1].url.startsWith('wss://b')); socks[1].in(hello); assert.deepEqual(socks[1].out[0], { op: 6, d: { token: 't', session_id: 's', seq: 1 } });
  socks[1].in({ op: 9, d: false }); await until(() => socks.length === 3); socks[2].in(hello); assert.equal(socks[2].out[0].op, 2);
  socks[2].end(4004); assert.match(fatal, /token/); await new Promise(r => setTimeout(r, 30)); assert.equal(socks.length, 3); assert.deepEqual(events, ['READY']);
});
