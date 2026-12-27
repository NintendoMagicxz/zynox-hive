import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import * as path from 'node:path';
import { Relay } from '../lib/relay.js'; import { Client, memoryStore } from '../lib/client.js';
import { Blackordia } from '../src/blackordia.js'; import { COMMANDS } from '../src/commands.js'; import { plain, batches } from '../src/ui.js'; import { cleanJpeg, fetchPhoto } from '../src/photos.js'; import { roughly, km, findPlaces } from '../src/nearby.js'; import { qrPng } from '../src/qr.js'; import { readPoint, mapLink } from '../src/location.js'; import { drawMap } from '../src/map.js'; import { openStores } from '../src/store.js'; import { discordApi, Gateway } from '../src/gateway.js';

const until = async f => { for (let i = 0; i < 400; i++) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 25)); } assert.fail('tidsavbrudd: ' + f); };
let n = 1000;
const seg = (m, ...b) => [0xff, m, b.length + 2 >> 8, b.length + 2 & 255, ...b], str = s => [...Buffer.from(s)];
const JPEG = Uint8Array.from([0xff, 0xd8, ...seg(0xe0, ...str('JFIF')), ...seg(0xe1, ...str('Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0GPS-HER')), ...seg(0xfe, ...str('kommentar')), ...seg(0xda, 1), 5, 0xff, 0, 0xff, 0xd0, 6, 0xff, 0xd9, ...str('HALE')]);
const PHOTO = { content_type: 'image/jpeg', size: 100, url: 'https://cdn/x', proxy_url: 'https://media/x?ex=1', width: 4000, height: 3000 };
// Etterligner Discords REST-API og husker hva som vises.
function fakeDiscord() {
  const calls = [], live = new Map(), tokens = new Map(), d = { calls, live, fail: null };
  d.api = async (method, path, body, files = []) => {
    calls.push({ method, path, body, files });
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
    if ((m = path.match(/^\/webhooks\/1\/(\w+)\/messages\/@original$/))) { const id = tokens.get(m[1]); live.set(id, { ...live.get(id), ...body, files }); return { id }; }
    if (/^\/webhooks\/1\/\w+$/.test(path)) { const id = String(n++); live.set(id, { ...body, id, files }); return { id }; }
    throw Error('ukjent kall ' + method + ' ' + path);
  };
  d.user = (bot, id, top = 'blackordia') => {
    const go = async i => { const token = 'tok' + n++; if (i.message) tokens.set(token, i.message.id); await bot.handle({ id: String(n++), token, user: { id }, ...i }); return live.get(tokens.get(token)); };
    return {
      cmd: (name, o = {}, type = 2) => go({ type, data: { name: top, resolved: { attachments: { 77: o.bilde } }, options: [{ name, options: Object.entries(o).map(([name, value]) => name === 'bilde' ? { name, type: 11, value: '77' } : { name, value, focused: type === 4 }) }] } }),
      click: (message, custom_id, ...values) => go({ type: 3, message, channel_id: message.channel_id, data: { custom_id, values } }),
      modal: (custom_id, value, message) => go({ type: 5, message, data: { custom_id, components: [{ type: 18, component: { custom_id: 'tekst', value } }] } }),
      dms: () => [...live.values()].filter(m => m.channel_id === '9' + id),
    };
  };
  return d;
}
const ids = m => (m.components || []).flatMap(r => r.components.map(c => c.custom_id));
async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'blackordia-')), relay = new Relay({ wait: 200 }), send = r => relay.handle(JSON.parse(JSON.stringify(r))), log = [];
  const discord = fakeDiscord(), start = async () => { const b = new Blackordia({ api: discord.api, relay: send, stores: await openStores(dir), owners: ['11'], fetch: async () => new Response(JPEG), log: x => log.push(x) }); b.app = '1'; await b.load(); return b; };
  const bot = await start(), web = new Client(send, memoryStore()); await web.create('Webben', 'hemmelig'); await until(() => web.online);
  t.after(async () => { web.run++; await bot.stop(); await rm(dir, { recursive: true, force: true }); });
  const join = async uid => { const u = discord.user(bot, uid), intro = await u.cmd('start'); assert.match(intro.content, /ikke helt privat/); assert.equal(intro.flags, 64); await u.click(intro, 'lag'); u.id = bot.users.get(uid).client.s.me.id; u.near = discord.user(bot, uid, 'nær'); await until(() => relay.users.has(u.id)); return u; };
  return { dir, relay, discord, bot, web, log, start, join };
}

test('melding til en Discord-bruker: forespørsel, vis, lest og sletting', async t => {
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
test('Discord til en annen klient og mellom to Discord-brukere', async t => {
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
  const extra = [...discord.live.values()].at(-1); assert.equal(extra.flags, 64); assert.equal(extra.files[0].data.length, 3);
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
  assert.match((await a.cmd('id')).content, /ikke helt privat/);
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
  const names = /^[-_\p{L}\p{N}]{1,32}$/u, walk = o => { assert.match(o.name, names); assert.equal(o.name, o.name.toLowerCase()); assert.ok(o.description.length <= 100); assert.ok((o.options?.length || 0) <= 25); const need = (o.options || []).map(x => !!x.required); assert.deepEqual(need, [...need].sort((a, b) => b - a)); o.options?.forEach(walk); }; COMMANDS.forEach(walk);
});
test('REST venter ved fartsgrense, og sender filer', async () => {
  const seen = [], answers = [new Response('{"retry_after":0.01}', { status: 429 }), new Response('{"id":"1"}'), new Response(null, { status: 204 }), new Response('{"code":50007,"message":"nei"}', { status: 403 })];
  const api = discordApi('hemmelig', { base: 'http://x', fetch: async (u, o) => { seen.push(o); return answers.shift(); } });
  assert.deepEqual(await api('POST', '/a', { b: 1 }), { id: '1' }); assert.equal(seen.length, 2);
  assert.equal(await api('POST', '/a', {}, [{ name: 'b.jpg', data: new Uint8Array(3) }]), null); assert.equal(seen[2].body.get('files[0]').size, 3);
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
test('bilder: metadata fjernes, retningen beholdes, og resten av filen er lik', async () => {
  const out = Buffer.from(cleanJpeg(JPEG)); for (const x of ['GPS', 'kommentar', 'HALE']) assert.ok(!out.includes(x)); assert.ok(out.includes('JFIF')); assert.ok(out.includes(Buffer.from([5, 0xff, 0, 0xff, 0xd0, 6, 0xff, 0xd9]))); assert.ok(out.includes(Buffer.from([1, 18, 0, 3, 0, 0, 0, 1, 0, 6])));
  for (const bad of [[], [0xff, 0xd8], JPEG.slice(0, 30)]) assert.throws(() => cleanJpeg(Uint8Array.from(bad)), e => e.user);
  const seen = []; await fetchPhoto(PHOTO, async u => { seen.push(u); return new Response(JPEG); }); assert.equal(seen[0], 'https://media/x?ex=1&format=jpeg&width=1280&height=960');
  await assert.rejects(fetchPhoto({ ...PHOTO, size: 9e6 }, async () => new Response('nei')), e => e.user); await assert.rejects(fetchPhoto({ content_type: 'text/html' }), e => e.user);
});
test('sende bilde, QR-kode og lesekvittering av', async t => {
  const { web, join, bot } = await setup(t), a = await join('11'), b = await join('22');
  assert.equal((await a.cmd('id')).attachments[0].filename, 'qr.png'); assert.equal(qrPng('123').subarray(1, 4).toString(), 'PNG');
  assert.match((await a.cmd('send', { til: web.s.me.id, bilde: PHOTO })).content, /^Sendt/); await until(() => web.s.msgs[0]?.img);
  await b.cmd('innstillinger', { lesekvittering: false, farger: 'rosa' }); await a.cmd('send', { til: b.id, tekst: 'x' });
  const [note] = await until(() => b.dms().length && b.dms()); assert.equal((await b.click(note, 'godta:' + a.id)).embeds[0].color, 0xff6fae);
  await new Promise(r => setTimeout(r, 200)); assert.equal(bot.users.get('11').client.s.msgs.at(-1).st, 'sent');
});
test('kodelås stopper alt unntatt sletting, og album har egen kode', async t => {
  const { discord, join, bot } = await setup(t), a = await join('11'), u = bot.users.get('11');
  assert.match((await a.modal('laspa', 'hemmelig')).content, /er på/); u.openUntil = 0;
  await a.cmd('innboks'); const form = discord.calls.at(-1).body; assert.equal(form.type, 9); assert.equal(form.data.custom_id, 'pin:cmd');
  assert.match((await a.modal('pin:cmd', 'feil')).content, /Feil kode/); assert.match((await a.modal('pin:cmd', 'hemmelig')).content, /Låst opp/); assert.match((await a.cmd('innboks')).content, /Ingen samtaler/);
  await a.cmd('album', { bilde: PHOTO }); assert.equal(discord.calls.at(-1).body.data.custom_id, 'alb:ny');
  const shown = await a.modal('alb:ny', 'albumkode'); assert.equal(shown.files.length, 1); assert.deepEqual(shown.attachments, [{ id: 0, filename: 'bilde-1.jpg' }]);
  await a.modal('alb:vis', 'feilkode'); assert.match([...discord.live.values()].at(-1).content, /Feil kode/);
  assert.match((await a.click(shown, 'albslett', shown.components[0].components[0].options[0].value)).content, /tomt/);
  for (let k = 0; k < 6; k++) await a.modal('pin:cmd', 'feil' + k); assert.match((await a.modal('pin:cmd', 'hemmelig')).content, /For mange/);
  u.openUntil = 0; assert.match((await a.cmd('slett')).content, /kan ikke angres/);
});
test('pause gjør deg usynlig, og meldinger kommer fram etterpå', async t => {
  const { web, relay, join, bot } = await setup(t), a = await join('11');
  await web.addContact(a.id, ''); await a.cmd('pause', { pa: true }); assert.ok(!relay.users.has(a.id));
  await web.send(a.id, { text: 'venter' }); assert.equal(web.s.msgs[0].st, 'wait');
  await a.cmd('pause', { pa: false }); await until(() => bot.users.get('11').client.s.msgs[0]?.text === 'venter');
});
test('automatisk sletting når den ikke brukes', async t => {
  const { join, bot } = await setup(t), a = await join('11'); await a.cmd('innstillinger', { autoslett: 30 });
  bot.tick(); assert.ok(bot.users.has('11')); bot.users.get('11').client.s.discord.last = Date.now() - 31 * 864e5; bot.tick(); assert.ok(!bot.users.has('11'));
  await until(async () => (await bot.stores.list()).length === 0);
});
test('i nærheten: 18+, rekkevidde, hjerter, kommentarer, rapporter og utestenging', async t => {
  const { discord, join, bot, start } = await setup(t), a = await join('11'), b = await join('22'), c = await join('33'), last = m => ids(m);
  const gate = await b.near.cmd('innlegg'); assert.match(gate.content, /18 år/);
  for (const [x, sted] of [[a, 'Oslo (NO)'], [b, 'Drammen (NO)'], [c, 'Tromsø (NO)']]) { await x.click(gate, 'n.voksen'); assert.match((await x.near.cmd('sted', { sted })).content, /Stedet ditt/); }
  const mine = await b.near.cmd('skriv', { tekst: 'Noen som vil *løpe*?', bilde: PHOTO, rekkevidde: 200 }); assert.equal(mine.files.length, 1);
  let seen = await a.near.cmd('innlegg'); const id = [...bot.nearby.posts.keys()][0];
  assert.match(seen.embeds[0].description, /\\\*løpe\\\*[^]*Rundt 40 km unna/); assert.equal(seen.files.length, 1); assert.ok(last(seen).includes('skriv:' + b.id));
  assert.match((await c.near.cmd('innlegg', { radius: 99999 })).content, /^Ingen innlegg/); // for langt unna for innlegget
  await a.click(seen, 'n.hjerte:i:' + id); assert.deepEqual(bot.nearby.posts.get(id).likes, ['11']);
  seen = await a.modal('n.nykom:i:' + id, 'Jeg!', seen); assert.match(seen.embeds[0].description, /Jeg!/); assert.equal(seen.files.length, 0);
  const folk = await a.near.cmd('folk'); assert.ok(last(folk).includes('n.hjerte:f:' + b.id)); await a.click(folk, 'n.hjerte:f:' + b.id); assert.deepEqual(bot.nearby.near(bot.users.get('22')).likes, ['11']);
  for (const m of discord.calls) if (m.path.includes('webhooks')) assert.ok(!JSON.stringify(m.body).match(/:(11|22|33)"/)); // Discord-ID-er lekker aldri
  await bot.nearby.saving; const again = await start(); assert.equal(again.nearby.posts.get(id).comments.length, 1); assert.ok(await again.nearby.image(again.nearby.posts.get(id))); await again.stop();
  assert.match((await a.click(seen, 'n.meld:i:' + id)).content, /Rapportert/); assert.match((await a.near.cmd('innlegg')).content, /^Ingen innlegg/);
  assert.match((await b.near.cmd('rapporter')).content, /Bare den/); assert.match((await b.click(seen, 'm.fjern:i:' + id)).content || [...discord.live.values()].at(-1).content, /Bare den/); assert.ok(bot.nearby.posts.has(id));
  const report = await a.near.cmd('rapporter'); assert.match(report.embeds[0].title, /rapportert av 1/); await a.click(report, 'm.steng:i:' + id);
  assert.equal(bot.nearby.posts.size, 0); assert.match((await b.near.cmd('innlegg')).content, /utestengt/); await bot.nearby.saving; assert.deepEqual(await bot.stores.feed.all(), ['utestengt']);
});
test('i nærheten: blokkering, utløp og sletting av konto rydder opp', async t => {
  const { join, bot } = await setup(t), a = await join('11'), b = await join('22');
  for (const x of [a, b]) { bot.nearby.near(bot.users.get(x === a ? '11' : '22')).adult = true; await x.near.cmd('sted', { sted: 'Oslo' }); }
  await b.near.cmd('skriv', { tekst: 'en' }); await a.near.cmd('historie', { bilde: PHOTO }); const [p, h] = bot.nearby.posts.values();
  await b.modal('n.nykom:h:' + h.id, 'fin', await b.near.cmd('historier')); assert.equal(h.comments.length, 1);
  await a.click(await a.near.cmd('innlegg'), 'n.blokk:i:' + p.id); assert.match((await a.near.cmd('innlegg')).content, /^Ingen/); assert.match((await b.near.cmd('historier')).content, /^Ingen/);
  await b.click(await b.cmd('slett'), 'slettalt'); assert.ok(!bot.nearby.posts.has(p.id)); assert.equal(h.comments.length, 0);
  h.until = 1; await bot.nearby.sweep(); assert.deepEqual(await bot.stores.feed.all(), []);
});
test('avstand er omtrentlig, og steder kan søkes opp', () => {
  assert.equal(roughly(3), 'Under 10 km unna'); assert.equal(roughly(34), 'Rundt 30 km unna'); assert.equal(roughly(312), 'Rundt 300 km unna');
  assert.ok(Math.abs(km({ lat: 59.9, lon: 10.7 }, { lat: 60.4, lon: 5.3 }) - 305) < 15); assert.equal(findPlaces('oslo')[0][0], 'Oslo'); assert.equal(findPlaces('tromsø')[0][1], 'NO');
});
test('posisjon deles først etter bekreftelse, og bare med den ene', async t => {
  const { web, discord, join, bot } = await setup(t), a = await join('11'), b = await join('22');
  const seen = await a.cmd('posisjon', { til: b.id, punkt: '59.9139, 10.7522' }); assert.equal(seen.flags, 64); assert.equal(seen.files[0].name, 'kart.png');
  assert.equal(bot.users.get('22').client.s.msgs.length, 0); const id = ids(seen)[0];
  assert.match((await a.click(seen, 'delpos:nei')).content, /Ikke delt/); assert.match((await a.click(seen, id)).content, /for gammelt/); assert.equal(bot.users.get('22').client.s.msgs.length, 0);
  const two = await a.cmd('posisjon', { til: b.id, sted: 'Drammen (NO)' }); assert.match((await a.click(two, ids(two)[0])).content, /^Delt/); assert.match((await a.click(two, ids(two)[0])).content, /for gammelt/);
  const [note] = await until(() => b.dms().length && b.dms()); assert.ok(!JSON.stringify(note).includes('Drammen'));
  const shown = await b.click(note, 'godta:' + a.id); assert.equal(shown.embeds[0].description, 'Ved Drammen'); assert.equal(shown.files[0].name, 'kart.png'); assert.equal(shown.components.at(-1).components[0].style, 5);
  await a.cmd('posisjon', { til: b.id }); assert.match([...discord.live.values()].map(m => m.content).join(), /enten et sted/);
  const w = await a.cmd('posisjon', { til: web.s.me.id, punkt: '1 2' }); await a.click(w, ids(w)[0]); await until(() => /openstreetmap/.test(web.s.msgs[0]?.text));
});
test('posisjon leses fra tall og kartlenker, og ugyldige avvises', () => {
  const at = s => { const l = readPoint(s); return [l.lat, l.lon]; };
  for (const s of ['59.9139, 10.7522', '59,9139 10,7522', '59.9139,10.7522', 'https://www.google.com/maps/place/X/@1.5,2.5,17z/data=!3d59.9139!4d10.7522', 'https://www.google.com/maps/@59.9139,10.7522,15z', 'https://maps.google.com/?q=59.9139,10.7522', 'https://maps.apple.com/?ll=59.9139%2C10.7522', 'https://www.openstreetmap.org/#map=16/59.9139/10.7522', mapLink({ lat: 59.9139, lon: 10.7522, exact: true })]) assert.deepEqual(at(s), [59.9139, 10.7522], s);
  assert.deepEqual(at('-33.9 -70'), [-33.9, -70]); for (const s of ['95, 10', 'hei', '1', 'https://maps.app.goo.gl/abc']) assert.throws(() => readPoint(s), e => e.user, s);
  for (const [lat, lon] of [[59.9, 10.7], [90, 0], [-90, 180], [0, -180]]) assert.equal(drawMap({ lat, lon, exact: false }).subarray(1, 4).toString(), 'PNG');
});
