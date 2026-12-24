// Broen: hver Discord-bruker får sin egen Hvisk-klient. Meldinger leses bare når brukeren trykker Vis.
import { Client, TTLS } from '../public/client.js';
import { showId, unb64 } from '../public/crypto.js';

const COLOR = 0x6d5dfc, PRIVATE = 64, TOKEN_LIFE = 14 * 60e3, MAX_USERS = 500;
const none = { parse: [] };
const btn = (label, custom_id, style = 2) => ({ type: 2, style, label, custom_id });
const row = (...components) => ({ type: 1, components });
const say = (content, ...components) => ({ content, components, embeds: [], allowed_mentions: none });
const nameOf = c => c.nick || c.claimed || showId(c.id);
const userError = msg => Object.assign(Error(msg), { user: true }); // vises til brukeren
const STATUS = { wait: 'venter', sent: 'sendt', read: 'lest', failed: 'ikke sendt' };
const ttlName = s => TTLS.find(t => t[0] === s)[1];
const INTRO = 'Du får en Hvisk-ID, så andre kan nå deg uten å vite hvem du er på Discord.\n\n**Dette er mindre privat enn Hvisk i nettleseren.** Det du skriver og leser her går ukryptert gjennom Discord, og den som driver boten kan lese det. Bruk nettutgaven til hemmeligheter.';
const HELP = [
  '`/hvisk id` viser ID-en din', '`/hvisk del` viser den i kanalen, med en knapp andre kan trykke på for å skrive til deg',
  '`/hvisk send` sender en melding til en kontakt eller en ny ID', '`/hvisk innboks` viser samtaler og uleste meldinger',
  '`/hvisk kontakt` gir navn, setter tid og viser sikkerhetskoden', '`/hvisk navn` velger navnet mottakere ser', '`/hvisk slett` sletter ID-en og alt boten har lagret om deg',
].join('\n');

const text = (name, description, more = {}) => ({ type: 3, name, description, ...more });
const sub = (name, description, ...options) => ({ type: 1, name, description, options });
const to = text('til', 'Kontakt, eller en ID på 12 sifre', { required: true, autocomplete: true, max_length: 60 });
export const COMMANDS = [{ name: 'hvisk', type: 1, description: 'Meldinger med ID i stedet for navn', options: [
  sub('start', 'Lag en Hvisk-ID'), sub('id', 'Vis ID-en din, bare for deg'), sub('del', 'Vis ID-en din for alle i kanalen'),
  sub('send', 'Send en melding', to, text('tekst', 'Meldingen', { required: true, max_length: 4000 })),
  sub('innboks', 'Vis samtaler og uleste meldinger'),
  sub('kontakt', 'Endre en kontakt og se sikkerhetskoden', to, text('navn', 'Hva du vil kalle kontakten', { max_length: 40 }),
    { type: 4, name: 'forsvinner', description: 'Hvor lenge nye meldinger varer', choices: TTLS.map(([value, name]) => ({ name, value })) }),
  sub('navn', 'Velg navnet mottakere ser', text('navn', 'La stå tomt for å fjerne det', { max_length: 40 })),
  sub('slett', 'Slett ID-en din og alt boten har lagret'), sub('hjelp', 'Vis kommandoene'),
] }];

// Tekst fra andre skal vises som den er: ingen formatering og ingen lenker med falsk tekst.
export const plain = s => s.split(/(https?:\/\/[^\s<>]+)/).map((x, i) => i % 2 ? x : x.replace(/[\\*_~`|>[\]#<]/g, '\\$&')).join('');
function chunks(s, max = 4000) {
  const out = [];
  for (let rest = plain(s); rest;) {
    let n = Math.min(max, rest.length);
    if (n < rest.length) while (n > max - 5 && (rest[n - 1] === '\\' || /[\ud800-\udbff]/.test(rest[n - 1]))) n--;
    out.push(rest.slice(0, n)); rest = rest.slice(n);
  }
  return out;
}
// Deler uleste meldinger i Discord-meldinger. Bare meldinger med samme levetid havner sammen.
export function batches(msgs, from) {
  const out = [];
  let size = 0;
  for (const m of msgs) {
    const parts = chunks(m.text).map(description => ({ description }));
    if (m.img) parts.push({ image: { url: 'attachment://bilde.jpg' }, file: { name: 'bilde.jpg', data: unb64(m.img.split(',')[1]) } });
    if (!parts.length) parts.push({ description: '(tom melding)' });
    for (const { file, ...embed } of parts) {
      let b = out.at(-1); const n = (embed.description?.length || 0) + from.length;
      if (!b || b.file || file || b.ttl !== m.ttl || b.embeds.length === 10 || size + n > 5500) { out.push(b = { embeds: [], ttl: m.ttl, mids: [], file }); size = 0; }
      size += n;
      b.embeds.push({ ...embed, author: { name: from }, color: COLOR, timestamp: new Date(m.at).toISOString() });
    }
    out.at(-1).mids.push(m.mid); // regnes som vist når den siste delen er sendt
  }
  return out;
}

export class HviskBot {
  // api: se gateway.js. relay(req) -> svar fra Hvisk. stores: se store.js
  constructor({ api, relay, stores, log = console.error }) { Object.assign(this, { api, relay, stores, log, app: null, users: new Map(), making: new Map() }); }

  async load() {
    for (const uid of await this.stores.list()) {
      const kv = this.stores.open(uid);
      if (!await kv.get('data')) { await kv.clear(); continue; } // opprettelsen ble avbrutt
      const client = new Client(this.relay, kv);
      try { await client.unlock(this.stores.code(uid)); this.adopt(uid, client); } catch (e) { this.log('En bruker kunne ikke lastes: ' + e.message); }
    }
  }
  adopt(uid, client) {
    client.s.discord ||= { channel: null, notes: {}, del: [] };
    const u = { uid, client, work: Promise.resolve(), quietUntil: 0 };
    this.users.set(uid, u);
    client.addEventListener('change', () => this.notify(u));
    this.notify(u); return u;
  }
  create(uid) {
    if (this.users.has(uid)) return this.users.get(uid);
    if (!this.making.has(uid)) this.making.set(uid, (async () => {
      if (this.users.size >= MAX_USERS) throw userError('Boten er full. Prøv nettutgaven av Hvisk.');
      const client = new Client(this.relay, this.stores.open(uid));
      await client.create('', this.stores.code(uid));
      return this.adopt(uid, client);
    })().finally(() => this.making.delete(uid)));
    return this.making.get(uid);
  }
  stop() { clearInterval(this.timer); for (const u of this.users.values()) u.client.run++; return Promise.all([...this.users.values()].map(u => u.client.saving)); }
  startClock() { this.timer = setInterval(() => this.tick(), 2000); }
  tick() { for (const u of this.users.values()) { u.client.tick(); this.queue(u, () => this.sweep(u)); if (u.quietUntil && u.quietUntil < Date.now()) { u.quietUntil = 0; this.notify(u); } } }

  // Jobber for samme bruker går etter tur, så vi aldri varsler dobbelt.
  queue(u, job) { return u.work = u.work.then(() => u.client.s && job()).catch(e => this.log('Feil: ' + e.message)); }
  notify(u) { return this.queue(u, async () => {
    const s = u.client.s, d = s.discord;
    if (u.quietUntil > Date.now()) return;
    for (const peer of new Set(s.msgs.filter(m => m.unread).map(m => m.peer))) {
      if (d.notes[peer]) continue;
      try {
        d.channel ||= (await this.api('POST', '/users/@me/channels', { recipient_id: u.uid })).id;
        const sent = await this.api('POST', `/channels/${d.channel}/messages`, this.notice(s.contacts[peer]));
        if (u.client.s !== s) return void this.api('DELETE', `/channels/${d.channel}/messages/${sent.id}`).catch(() => {});
        d.notes[peer] = sent.id; await u.client.save();
      } catch (e) { u.quietUntil = Date.now() + 5 * 60e3; this.log('Kunne ikke varsle en bruker: ' + e.message); return; } // trolig stengte DM-er, /hvisk innboks virker likevel
    }
  }); }
  // Varselet sier verken hvem eller hva, siden det kan dukke opp på en låst skjerm.
  notice(c) {
    return c.status === 'request' ? say('Noen du ikke kjenner vil skrive til deg på Hvisk.\nID: ' + showId(c.id), row(btn('Godta og vis', 'godta:' + c.id, 1), btn('Blokker', 'blokk:' + c.id, 4)))
      : say('Du har en ny melding på Hvisk.', row(btn('Vis', 'vis:' + c.id, 1)));
  }
  async sweep(u, all = false) {
    const d = u.client.s.discord, now = Date.now(), due = d.del.filter(x => all || x.at <= now);
    for (const x of due) {
      try { await this.api('DELETE', x.path); } catch (e) { if (!(e.status >= 400 && e.status < 500) && now - x.at < 864e5) continue; } // prøves igjen
      d.del = d.del.filter(y => y !== x);
    }
    if (due.length && !all) await u.client.save();
  }

  // ---- Svar til Discord
  reply(i, type, data) { i.answered = true; return this.api('POST', `/interactions/${i.id}/${i.token}/callback`, { type, data }); }
  whisper(i, content, ...components) { return this.reply(i, 4, { ...say(content, ...components), flags: PRIVATE }); }
  hook(i, tail = '') { return `/webhooks/${this.app}/${i.token}${tail}`; }
  edit(i, body, file) { return this.api('PATCH', this.hook(i, '/messages/@original'), body, file); }

  async handle(i) {
    try { await this.route(i); } catch (e) {
      if (e.status || !e.user) this.log('Feil i en kommando: ' + e.message);
      const msg = e.user ? e.message : 'Noe gikk galt. Prøv igjen.';
      if (i.type !== 4) await (i.answered ? this.api('POST', this.hook(i), { ...say(msg), flags: PRIVATE }) : this.whisper(i, msg)).catch(() => {});
    }
  }
  async route(i) {
    const uid = (i.member?.user || i.user).id, u = this.users.get(uid), d = i.data;
    if (i.type === 4) return this.suggest(i, u);
    const cmd = i.type === 2 ? d.options[0].name : null;
    const [act, peer] = i.type === 2 ? [] : d.custom_id.split(':');
    if (cmd === 'hjelp') return this.whisper(i, HELP);
    if (act === 'lag') {
      await this.reply(i, 6);
      const made = await this.create(uid);
      return this.edit(i, say(`Din Hvisk-ID er **${showId(made.client.s.me.id)}**\n\n${HELP}`));
    }
    if (!u) return this.whisper(i, INTRO, row(btn('Lag min ID', 'lag', 1)));
    if (cmd) return this.command(i, u, cmd, Object.fromEntries((d.options[0].options || []).map(o => [o.name, o.value])));
    if (i.type === 5) return this.send(i, u, peer, d.components[0].component.value);

    if (act === 'skriv') { if (peer === u.client.s.me.id) return this.whisper(i, 'Dette er din egen ID.'); return this.compose(i, peer); }
    if (act === 'svar') return this.compose(i, peer);
    if (act === 'slettalt') return this.wipe(i, u);
    const c = u.client.s.contacts[peer];
    if (!c) return this.whisper(i, 'Fant ikke kontakten.');
    if (act === 'blokk') {
      u.client.setStatus(peer, 'blocked'); delete u.client.s.discord.notes[peer]; await u.client.save();
      return this.reply(i, 7, { ...say('Blokkert.'), attachments: [] });
    }
    if (act === 'godta') { u.client.setStatus(peer, 'ok'); return this.show(i, u, peer); }
    if (act === 'vis') return this.show(i, u, peer);
  }
  suggest(i, u) {
    const o = i.data.options[0].options.find(x => x.focused), q = String(o.value).toLowerCase(), digits = q.replace(/\D/g, '');
    const list = Object.values(u?.client.s?.contacts || {}).filter(c => c.status !== 'blocked' && (nameOf(c).toLowerCase().includes(q) || digits && c.id.includes(digits)));
    return this.reply(i, 8, { choices: list.slice(0, 25).map(c => ({ name: nameOf(c) === showId(c.id) ? showId(c.id) : `${nameOf(c)} (${showId(c.id)})`, value: c.id })) });
  }
  compose(i, peer) {
    return this.reply(i, 9, { custom_id: 'send:' + peer, title: 'Skriv på Hvisk', components: [
      { type: 18, label: 'Melding', description: 'Går ukryptert gjennom Discord.', component: { type: 4, custom_id: 'tekst', style: 2, max_length: 4000, required: true } }] });
  }

  // Finner kontakten, eller legger til en ny ID
  async contact(u, value) {
    const s = u.client.s, id = value.replace(/[\s-]/g, '');
    if (!/^\d{12}$/.test(id)) {
      const hits = Object.values(s.contacts).filter(c => nameOf(c).toLowerCase() === value.trim().toLowerCase());
      if (hits.length !== 1) throw userError(hits.length ? 'Flere kontakter heter det. Velg fra listen.' : 'Fant ikke kontakten. Skriv en ID på 12 sifre eller velg fra listen.');
      return hits[0];
    }
    if (s.contacts[id]?.status !== 'ok') try { await u.client.addContact(id, ''); } catch (e) { throw userError(e.message); }
    return s.contacts[id];
  }

  async command(i, u, cmd, o) {
    const { client } = u, s = client.s, mine = showId(s.me.id);
    if (cmd === 'start' || cmd === 'id') return this.whisper(i, `Din Hvisk-ID er **${mine}**`);
    if (cmd === 'del') return this.reply(i, 4, { allowed_mentions: none, embeds: [{ title: 'Skriv til meg på Hvisk', description: `ID: **${mine}**`, color: COLOR }], components: [row(btn('Skriv til meg', 'skriv:' + s.me.id, 1))] });
    if (cmd === 'send') return this.send(i, u, o.til, o.tekst);
    if (cmd === 'slett') return this.whisper(i, 'Dette sletter ID-en din, kontaktene og alle meldinger boten har. Det kan ikke angres.', row(btn('Slett alt', 'slettalt', 4)));
    if (cmd === 'navn') {
      s.me.name = (o.navn || '').trim().slice(0, 40); await client.save();
      return this.whisper(i, s.me.name ? `Mottakere ser nå navnet ${plain(s.me.name)}.` : 'Mottakere ser nå bare ID-en din.');
    }
    if (cmd === 'innboks') {
      const all = Object.values(s.contacts).filter(c => c.status !== 'blocked')
        .map(c => { const ms = s.msgs.filter(m => m.peer === c.id); return { c, n: ms.filter(m => m.unread).length, last: ms.at(-1), out: ms.findLast(m => m.out) }; })
        .sort((a, b) => !!b.n - !!a.n || (b.last?.at || 0) - (a.last?.at || 0)).slice(0, 20);
      if (!all.length) return this.whisper(i, 'Ingen samtaler ennå. Bruk `/hvisk send` med en ID, eller `/hvisk del` for å gi bort din egen.');
      const lines = all.map(({ c, n, out }) => `**${plain(nameOf(c))}**: ${n ? n + (n > 1 ? ' nye' : ' ny') : 'ingen nye'}${out ? `, din siste er ${STATUS[out.st]}` : ''}${c.status === 'request' ? ', ny forespørsel' : ''}`);
      const buttons = all.filter(x => x.n).slice(0, 5).map(({ c }) => btn((c.status === 'request' ? 'Godta ' : 'Vis ') + nameOf(c), (c.status === 'request' ? 'godta:' : 'vis:') + c.id, 1));
      return this.whisper(i, lines.join('\n').slice(0, 2000), ...(buttons.length ? [row(...buttons)] : []));
    }
    if (cmd === 'kontakt') {
      await this.reply(i, 5, { flags: PRIVATE });
      const c = await this.contact(u, o.til);
      if (o.navn) c.nick = o.navn.trim().slice(0, 40);
      if (o.forsvinner) c.ttl = o.forsvinner;
      await client.save();
      const code = await client.safety(c.id), rows = [0, 4, 8].map(n => code.slice(n, n + 4).join(' ')).join('\n');
      return this.edit(i, say(`**${plain(nameOf(c))}** (${showId(c.id)})\nMeldinger forsvinner etter ${ttlName(c.ttl)}.\n\nSikkerhetskode, skal være lik hos begge:\n\`\`\`\n${rows}\n\`\`\``, row(btn('Skriv', 'svar:' + c.id, 1), btn('Blokker', 'blokk:' + c.id, 4))));
    }
  }

  async send(i, u, target, body) {
    await this.reply(i, 5, { flags: PRIVATE });
    const c = await this.contact(u, target), msg = body.trim();
    if (!msg) throw userError('Meldingen er tom.');
    await u.client.send(c.id, { text: msg });
    const st = u.client.s?.msgs.findLast(m => m.out && m.peer === c.id)?.st;
    return this.edit(i, say(st === 'failed' ? 'Meldingen ble ikke sendt.' : st === 'wait' ? 'Meldingen ligger i kø og sendes så snart Hvisk svarer.'
      : `Sendt til ${plain(nameOf(c))}. Den forsvinner ${ttlName(c.ttl)} etter at den er lest.`));
  }

  async show(i, u, peer) {
    await this.reply(i, 6);
    let problem;
    await this.queue(u, () => this.reveal(i, u, peer).catch(e => { problem = e; }));
    if (problem) throw problem;
  }
  async reveal(i, u, peer) {
    const { client } = u, s = client.s, d = s.discord, c = s.contacts[peer], hidden = !!(i.message.flags & PRIVATE);
    const fresh = s.msgs.filter(m => m.peer === peer && m.unread), note = d.notes[peer];
    let first = true;
    try {
      if (c?.status !== 'ok' || !fresh.length) { await this.edit(i, say('Ingen nye meldinger.')); first = false; return; }
      for (const b of batches(fresh, nameOf(c).slice(0, 80))) {
        // Svar som bare du ser, kan boten bare slette i 15 minutter. De går derfor senest da.
        const at = Date.now() + (hidden ? Math.min(b.ttl * 1000, TOKEN_LIFE) : b.ttl * 1000);
        const body = { content: `Forsvinner <t:${Math.ceil(at / 1000)}:R>`, embeds: b.embeds, components: first ? [row(btn('Svar', 'svar:' + peer, 1), btn('Blokker', 'blokk:' + peer))] : [], allowed_mentions: none };
        const sent = first ? await this.edit(i, body, b.file) : await this.api('POST', this.hook(i), hidden ? { ...body, flags: PRIVATE } : body, b.file);
        d.del.push({ at, path: hidden ? this.hook(i, '/messages/' + (first ? '@original' : sent.id)) : `/channels/${i.message.channel_id || i.channel_id}/messages/${first ? i.message.id : sent.id}` });
        first = false;
        client.markRead(peer, b.mids); // først når de faktisk er vist
      }
    } finally {
      if (!first && note) { // varselet er brukt opp, også om det lå i DM og ble lest fra innboksen
        delete d.notes[peer];
        if (note !== i.message.id) d.del.push({ at: 0, path: `/channels/${d.channel}/messages/${note}` });
      }
      await client.save();
      this.notify(u); // resten, hvis noe ikke kom fram
    }
  }

  async wipe(i, u) {
    await this.reply(i, 6);
    await u.work;
    const d = u.client.s?.discord; if (!d) return;
    d.del.push(...Object.values(d.notes).map(id => ({ at: 0, path: `/channels/${d.channel}/messages/${id}` })));
    this.users.delete(u.uid);
    await this.sweep(u, true);
    const relay = await u.client.kill();
    return this.edit(i, say('Alt er slettet.' + (relay ? '' : ' Hvisk svarte ikke, så ID-en kan ligge der til serveren startes på nytt.')));
  }
}
