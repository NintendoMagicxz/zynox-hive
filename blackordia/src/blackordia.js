// Selve programmet: hver Discord-bruker får sin egen meldingsklient. Meldinger leses bare når brukeren trykker Vis.
import { createHash, randomUUID } from 'node:crypto';
import { Client } from '../lib/client.js';
import { showId, newVault, openVault } from '../lib/crypto.js';
import { Nearby, findPlaces } from './nearby.js';
import { fetchPhoto, isPhoto } from './photos.js';
import { qrPng } from './qr.js';
import { locTitle, mapFile, mapLink, readPoint } from './location.js';
import { PRIVATE, THEMES, batches, btn, colorOf, input, linkBtn, nameOf, none, photoFile, plain, row, say, ttlName, userError } from './ui.js';

const TOKEN_LIFE = 14 * 60e3, OPEN_FOR = 3 * 60e3, ALBUM_FOR = 5 * 60e3, DAY = 864e5, MAX_USERS = 500, MAX_ALBUM = 10, TRIES = 5;
const picKey = p => createHash('sha256').update(p).digest('base64url').slice(0, 22);
const STATUS = { wait: 'venter', sent: 'sendt', read: 'lest', failed: 'ikke sendt' };
const INTRO = 'Du får en Blackordia-ID, så andre kan nå deg uten å vite hvem du er på Discord.\n\n**Dette er ikke helt privat.** Det du skriver og leser går gjennom Discord, og både Discord og den som driver Blackordia kan lese det. Ikke bruk det til hemmeligheter.';
const HELP = `**Meldinger**
\`/blackordia id\` viser ID-en og QR-koden din, \`del\` viser ID-en i kanalen med en «Skriv til meg»-knapp
\`/blackordia send\` sender tekst eller bilde, \`innboks\` viser samtaler
\`/blackordia posisjon\` deler et sted eller et punkt på kart
\`/blackordia kontakt\` gir navn, setter levetid og viser sikkerhetskoden

**I nærheten (18+)**
\`/nær sted\` først, så \`innlegg\`, \`historier\` og \`folk\`
\`/nær skriv\`, \`historie\` og \`profil\` legger ut noe selv

**Ditt**
\`/blackordia navn\`, \`album\`, \`las\`, \`pause\` og \`innstillinger\`
\`/blackordia slett\` sletter ID-en og alt som er lagret om deg`;
// Må trykkes på nytt etter opplåsing: Discord kan ikke åpne et skjema rett etter et annet, og et menyvalg følger ikke med.
const AGAIN = new Set(['delpos', 'svar', 'skriv', 'n.kom', 'albslett', 'n.kvalg']);

export class Blackordia {
  // api: se gateway.js. relay(req) -> svar fra meldingstjeneren. stores: se store.js. owners: Discord-ID-er som ser rapporter
  constructor({ api, relay, stores, owners = [], fetch: get = fetch, log = console.error }) {
    Object.assign(this, { api, relay, stores, owners: new Set(owners), fetch: get, log, app: null, users: new Map(), making: new Map(), damaged: new Set(), erasing: new Map() });
    this.nearby = new Nearby(this);
  }

  async load() {
    for (const uid of await this.stores.list()) {
      const kv = this.stores.open(uid);
      try {
        if (!await kv.get('data')) { await kv.clear(); continue; } // opprettelsen ble avbrutt
        const client = new Client(this.relay, kv);
        await client.unlock(this.stores.code(uid)); this.adopt(uid, client);
      } catch (e) { this.damaged.add(uid); this.log('En bruker kunne ikke lastes: ' + e.message); }
    }
    await this.nearby.load();
  }
  adopt(uid, client) {
    client.s.discord = { channel: null, notes: {}, del: [], last: Date.now(), ...client.s.discord };
    const u = { uid, client, work: Promise.resolve(), quietUntil: 0, openUntil: 0, tries: 0, waitUntil: 0, album: null };
    this.users.set(uid, u);
    client.addEventListener('change', () => this.notify(u));
    this.notify(u); return u;
  }
  byHid(id) { return [...this.users.values()].find(u => u.client.s?.me.id === id); }
  create(uid) {
    if (this.users.has(uid)) return this.users.get(uid);
    if (!this.making.has(uid)) this.making.set(uid, (async () => {
      await this.erasing.get(uid)?.catch(() => {}); // ellers sletter nødbryteren den nye ID-en også
      if (this.users.size >= MAX_USERS) throw userError('Blackordia er full.');
      const kv = this.stores.open(uid), client = new Client(this.relay, kv);
      if (this.damaged.delete(uid)) await kv.aside(); // filene som ikke kunne leses, overskrives ikke
      await client.create('', this.stores.code(uid));
      const u = this.adopt(uid, client); await client.save(); return u;
    })().finally(() => this.making.delete(uid)));
    return this.making.get(uid);
  }
  async stop() { clearInterval(this.timer); for (const u of this.users.values()) u.client.run++; await Promise.allSettled([...this.users.values()].map(u => u.client.unsaved ? u.client.save() : u.client.saving)); await this.nearby.saving.catch(() => {}); }
  startClock() { this.timer = setInterval(() => this.tick(), 2000); }
  tick() {
    const now = Date.now();
    for (const u of this.users.values()) {
      if (!u.client.s) continue;
      const d = u.client.s.discord;
      if (d.autoDays && now - d.last > d.autoDays * DAY) { this.erase(u).catch(e => this.log('Automatisk sletting feilet: ' + e.message)); continue; }
      if (u.client.unsaved) this.log('Kunne ikke lagre for en bruker. Prøver igjen. Er disken full?');
      u.client.tick(); this.queue(u, () => this.sweep(u));
      if (u.album?.until < now) u.album = null;
      if (u.quietUntil && u.quietUntil < now) { u.quietUntil = 0; this.notify(u); }
    }
    this.nearby.sweep().catch(e => this.log('Feil: ' + e.message));
  }

  // Jobber for samme bruker går etter tur, så vi aldri varsler dobbelt.
  queue(u, job) { return u.work = u.work.then(() => u.client.s && job()).catch(e => this.log('Feil: ' + e.message)); }
  notify(u) { return this.queue(u, async () => {
    const s = u.client.s, d = s.discord;
    if (u.quietUntil > Date.now() || d.paused) return;
    for (const peer of new Set(s.msgs.filter(m => m.unread).map(m => m.peer))) {
      if (d.notes[peer]) continue;
      try {
        const sent = await this.dm(u, this.notice(s.contacts[peer]));
        if (u.client.s !== s) return void this.api('DELETE', `/channels/${d.channel}/messages/${sent.id}`).catch(() => {});
        d.notes[peer] = sent.id; await u.client.save();
      } catch (e) { u.quietUntil = Date.now() + 5 * 60e3; this.log('Kunne ikke varsle en bruker: ' + e.message); return; } // trolig stengte DM-er, innboksen virker likevel
    }
  }); }
  async dm(u, body) {
    const d = u.client.s.discord;
    d.channel ||= (await this.api('POST', '/users/@me/channels', { recipient_id: u.uid })).id;
    return this.api('POST', `/channels/${d.channel}/messages`, body);
  }
  // Varselet sier verken hvem eller hva, siden det kan dukke opp på en låst skjerm.
  notice(c) {
    return c.status === 'request' ? say('Noen du ikke kjenner vil skrive til deg på Blackordia.\nID: ' + showId(c.id), row(btn('Godta og vis', 'godta:' + c.id, 1), btn('Blokker', 'blokk:' + c.id, 4)))
      : say('Du har en ny melding på Blackordia.', row(btn('Vis', 'vis:' + c.id, 1)));
  }
  tellOwners() { // høyst ett varsel i timen
    if (this.told > Date.now() - 36e5) return;
    this.told = Date.now();
    const o = [...this.owners].map(id => this.users.get(id)).find(u => u?.client.s);
    if (o) this.dm(o, say('Noe er rapportert i «I nærheten». Se på det med `/nær rapporter`.')).catch(() => {});
    this.log('Noe er rapportert i «I nærheten». Skriv /nær rapporter i Discord.');
  }
  async sweep(u, all = false) {
    const d = u.client.s.discord, now = Date.now(), due = d.del.filter(x => all || x.at <= now);
    for (const x of due) {
      try { await this.api('DELETE', x.path); } catch (e) { if ((e.status === 429 || !(e.status >= 400 && e.status < 500)) && now - x.at < DAY) continue; } // prøves igjen
      d.del = d.del.filter(y => y !== x);
    }
    if (due.length && !all) await u.client.save();
  }

  // ---- Svar til Discord
  reply(i, type, data, files) { i.answered = true; return this.api('POST', `/interactions/${i.id}/${i.token}/callback`, { type, data }, files); }
  whisper(i, content, ...components) { return this.reply(i, 4, { ...say(content, ...components), flags: PRIVATE }); }
  defer(i) { return this.reply(i, 5, { flags: PRIVATE }); }
  hook(i, tail = '') { return `/webhooks/${this.app}/${i.token}${tail}`; }
  // attachments sier hvilke filer meldingen skal ha, så gamle bilder ikke blir hengende igjen.
  edit(i, body, files = []) { return this.api('PATCH', this.hook(i, '/messages/@original'), { ...body, attachments: files.map((f, id) => ({ id, filename: f.name })) }, files); }

  async handle(i) {
    try { await this.route(i); } catch (e) {
      if (!e.user) this.log('Feil i en kommando: ' + e.message);
      const msg = e.user ? e.message : 'Noe gikk galt. Prøv igjen.';
      // Et utsatt svar må fylles ut, ellers står det og tenker.
      if (i.type !== 4) await (i.answered ? this.api('POST', this.hook(i), { ...say(msg), flags: PRIVATE }) : this.whisper(i, msg)).catch(() => {});
    }
  }
  async route(i) {
    const uid = (i.member?.user || i.user).id, u = this.users.get(uid), d = i.data;
    if (i.type === 4) return this.suggest(i, u);
    const cmd = i.type === 2 ? d.options[0].name : null;
    let [act, ...args] = cmd ? [] : d.custom_id.split(':');
    if (cmd === 'hjelp') return this.whisper(i, HELP);
    if (act === 'lag') {
      await this.reply(i, 6);
      const made = await this.create(uid);
      return this.edit(i, say(`Din Blackordia-ID er **${showId(made.client.s.me.id)}**\n\n${HELP}`));
    }
    if (!u?.client.s) return this.whisper(i, INTRO, row(btn('Lag min ID', 'lag', 1)));
    const s = u.client.s, now = Date.now();
    if (now - s.discord.last > 36e5) { s.discord.last = now; u.client.save(); } else s.discord.last = now;

    if (act === 'pin') {
      await this.checkCode(u, () => openVault(d.components[0].component.value, s.discord.lock));
      u.openUntil = Date.now() + OPEN_FOR;
      if (args[0] === 'cmd') return this.whisper(i, 'Låst opp i 3 minutter. Kjør kommandoen en gang til.');
      if (AGAIN.has(args[0])) return this.whisper(i, 'Låst opp i 3 minutter. Prøv en gang til.');
      [act, ...args] = args;
    } else if (s.discord.lock && i.type !== 5 && cmd !== 'slett' && act !== 'slettalt') {
      if (u.openUntil < now) return this.reply(i, 9, { custom_id: 'pin:' + (cmd ? 'cmd' : d.custom_id), title: 'Blackordia er låst', components: [input('Kode', 'kode', { max_length: 100 })] });
      u.openUntil = now + OPEN_FOR;
    }
    if (cmd) {
      const o = Object.fromEntries((d.options[0].options || []).map(x => [x.name, x.type === 11 ? d.resolved?.attachments?.[x.value] : x.value]));
      return d.name === 'nær' ? this.nearby.command(i, u, cmd, o) : this.command(i, u, cmd, o);
    }
    return this.action(i, u, act, args);
  }
  async action(i, u, act, [peer, ...rest]) {
    const { client } = u, s = client.s;
    if (/^[nm]\./.test(act)) return this.nearby.action(i, u, act, peer, ...rest);
    if (act === 'send') return this.send(i, u, peer, i.data.components[0].component.value);
    if (act === 'skriv' && peer === s.me.id) return this.whisper(i, 'Dette er din egen ID.');
    if (act === 'svar' || act === 'skriv') return this.reply(i, 9, { custom_id: 'send:' + peer, title: 'Skriv på Blackordia', components: [input('Melding', 'tekst', { style: 2, max_length: 4000 }, 'Går gjennom Discord.')] });
    if (act === 'slettalt') {
      await this.reply(i, 6);
      const gone = await this.erase(u);
      return this.edit(i, say('Alt er slettet.' + (gone ? '' : ' Meldingstjeneren svarte ikke, så ID-en kan ligge der til den startes på nytt.')));
    }
    if (act === 'delpos') return this.shareLocation(i, u, peer);
    if (act === 'laspa') return this.setLock(i, u);
    if (act === 'lasav') { s.discord.lock = null; await client.save(); return this.reply(i, 7, say('Kodelåsen er av.')); }
    if (act === 'alb') return this.openAlbum(i, u, peer === 'ny');
    if (act === 'albslett') {
      await this.reply(i, 6);
      if (!u.album) throw userError('Albumet er låst igjen. Åpne det på nytt.');
      const at = u.album.pics.findIndex(p => picKey(p) === i.data.values[0].split(':')[1]); // en gammel visning kan ha andre numre
      if (at >= 0) { u.album.pics.splice(at, 1); await client.albumSave(u.album); }
      return this.showAlbum(i, u);
    }
    const c = s.contacts[peer];
    if (!c) return this.whisper(i, 'Fant ikke kontakten.');
    if (act === 'blokk') { this.block(u, null, peer); await client.save(); return this.reply(i, 7, { ...say('Blokkert.'), attachments: [] }); }
    if (act === 'godta') { client.setStatus(peer, 'ok'); return this.show(i, u, peer); }
    if (act === 'vis') return this.show(i, u, peer);
  }
  block(u, other, id = other.client.s.me.id) {
    const s = u.client.s;
    s.contacts[id] ||= { id, pub: other.client.s.me.pub, nick: '', status: 'ok', ttl: s.ttl };
    u.client.setStatus(id, 'blocked'); delete s.discord.notes[id];
  }
  suggest(i, u) {
    const o = i.data.options[0].options.find(x => x.focused), q = String(o.value).toLowerCase(), digits = q.replace(/\D/g, '');
    if (o.name === 'sted') return this.reply(i, 8, { choices: this.nearby.suggest(q) });
    // Er appen låst, skal ikke kontaktene vises i forslagene.
    const s = u?.client.s, open = s && (!s.discord.lock || u.openUntil > Date.now());
    const list = Object.values(open ? s.contacts : {}).filter(c => c.status !== 'blocked' && (nameOf(c).toLowerCase().includes(q) || digits && c.id.includes(digits)));
    return this.reply(i, 8, { choices: list.slice(0, 25).map(c => ({ name: nameOf(c) === showId(c.id) ? showId(c.id) : `${nameOf(c)} (${showId(c.id)})`, value: c.id })) });
  }

  // Finner kontakten, eller legger til en ny ID
  async contact(u, value) {
    const s = u.client.s, id = value.replace(/[\s-]/g, '');
    if (!/^\d{12}$/.test(id)) {
      const hits = Object.values(s.contacts).filter(c => c.status === 'ok' && nameOf(c).toLowerCase() === value.trim().toLowerCase());
      if (hits.length !== 1) throw userError(hits.length ? 'Flere kontakter heter det. Velg fra listen.' : 'Fant ikke kontakten. Skriv en ID på 12 sifre eller velg fra listen.');
      return hits[0];
    }
    if (s.contacts[id]?.status !== 'ok') try { await u.client.addContact(id, ''); } catch (e) { throw userError(e.message); }
    return s.contacts[id];
  }

  async command(i, u, cmd, o) {
    const { client } = u, s = client.s, d = s.discord, mine = showId(s.me.id);
    if (cmd === 'start' || cmd === 'id') return this.reply(i, 4, { ...say(`Din Blackordia-ID er **${mine}**${d.paused ? '\nDu er på pause, så ingen kan finne deg.' : ''}`), flags: PRIVATE, attachments: [{ id: 0, filename: 'qr.png' }] }, [{ name: 'qr.png', data: qrPng(s.me.id), type: 'image/png' }]);
    if (cmd === 'del') return this.reply(i, 4, { allowed_mentions: none, embeds: [{ title: 'Skriv til meg på Blackordia', description: `ID: **${mine}**`, color: colorOf(s) }], components: [row(btn('Skriv til meg', 'skriv:' + s.me.id, 1))] });
    if (cmd === 'send') return this.send(i, u, o.til, o.tekst, o.bilde);
    if (cmd === 'posisjon') return this.previewLocation(i, u, o);
    if (cmd === 'slett') return this.whisper(i, 'Dette sletter ID-en din, kontaktene, meldingene, albumet, profilen og innleggene dine med en gang. Det kan ikke angres.\n\nVil du bare være i fred en stund, bruk `/blackordia pause`.', row(btn('Slett alt', 'slettalt', 4)));
    if (cmd === 'navn') {
      s.me.name = (o.navn || '').trim().slice(0, 40); await client.save();
      return this.whisper(i, s.me.name ? `Andre ser nå navnet ${plain(s.me.name)}.` : 'Andre ser nå bare ID-en din.');
    }
    if (cmd === 'album') {
      if (o.bilde && !isPhoto(o.bilde)) throw userError('Filen må være et bilde.');
      u.pending = o.bilde ? { photo: o.bilde, until: Date.now() + 10 * 60e3 } : null;
      return this.reply(i, 9, { custom_id: 'alb:' + (o.bilde ? 'ny' : 'vis'), title: s.album ? 'Åpne albumet' : 'Lag et privat album', components: [input('Albumkode', 'kode', { min_length: 6, max_length: 100 }, s.album ? undefined : 'Velg en ny kode. Glemmer du den, er bildene tapt.')] });
    }
    if (cmd === 'las') return d.lock ? this.whisper(i, 'Kodelåsen er på.', row(btn('Slå av', 'lasav', 4)))
      : this.reply(i, 9, { custom_id: 'laspa', title: 'Slå på kodelås', components: [input('Ny kode', 'kode', { min_length: 6, max_length: 100 }, 'Glemmer du den, må du slette alt og begynne på nytt.')] });
    if (cmd === 'pause') {
      await this.defer(i);
      if (!!d.paused !== o.pa) await client.pause(o.pa);
      return this.edit(i, say(o.pa ? 'Du er på pause. Ingen kan finne ID-en din, innleggene dine er skjult, og nye meldinger venter hos avsenderen i opptil 7 dager.' : 'Du er tilbake.'));
    }
    if (cmd === 'innstillinger') {
      if (o.farger) d.theme = o.farger;
      if (o.lesekvittering !== undefined) s.receipts = o.lesekvittering;
      if (o.autoslett !== undefined) d.autoDays = o.autoslett;
      await client.save();
      return this.whisper(i, `Farger: ${(THEMES[d.theme] || THEMES.gull)[0]}\nLesekvitteringer: ${s.receipts === false ? 'av' : 'på'}\nAutomatisk sletting: ${d.autoDays ? `etter ${d.autoDays} dager uten bruk` : 'av'}\nKodelås: ${d.lock ? 'på' : 'av'}`);
    }
    if (cmd === 'innboks') {
      const all = Object.values(s.contacts).filter(c => c.status !== 'blocked')
        .map(c => { const ms = s.msgs.filter(m => m.peer === c.id); return { c, n: ms.filter(m => m.unread).length, last: ms.at(-1), out: ms.findLast(m => m.out) }; })
        .sort((a, b) => !!b.n - !!a.n || (b.last?.at || 0) - (a.last?.at || 0)).slice(0, 20);
      if (!all.length) return this.whisper(i, 'Ingen samtaler ennå. Bruk `/blackordia send` med en ID, eller `/blackordia del` for å gi bort din egen.');
      const lines = all.map(({ c, n, out }) => `**${plain(nameOf(c))}**: ${n ? n + (n > 1 ? ' nye' : ' ny') : 'ingen nye'}${out ? `, din siste er ${STATUS[out.st]}` : ''}${c.status === 'request' ? ', ny forespørsel' : ''}`);
      const buttons = all.filter(x => x.n).slice(0, 5).map(({ c }) => btn((c.status === 'request' ? 'Godta ' : 'Vis ') + nameOf(c), (c.status === 'request' ? 'godta:' : 'vis:') + c.id, 1));
      return this.whisper(i, lines.join('\n').slice(0, 2000), ...(buttons.length ? [row(...buttons)] : []));
    }
    if (cmd === 'kontakt') {
      await this.defer(i);
      const c = await this.contact(u, o.til);
      if (o.navn) c.nick = o.navn.trim().slice(0, 40);
      if (o.forsvinner) c.ttl = o.forsvinner;
      await client.save();
      const code = await client.safety(c.id), rows = [0, 4, 8].map(n => code.slice(n, n + 4).join(' ')).join('\n');
      return this.edit(i, say(`**${plain(nameOf(c))}** (${showId(c.id)})\nMeldinger forsvinner etter ${ttlName(c.ttl)}.\n\nSikkerhetskode, skal være lik hos begge:\n\`\`\`\n${rows}\n\`\`\``, row(btn('Skriv', 'svar:' + c.id, 1), btn('Blokker', 'blokk:' + c.id, 4))));
    }
  }

  async send(i, u, target, body, photo) {
    await this.defer(i);
    if (u.client.s.discord.paused) throw userError('Du er på pause. Skru den av med `/blackordia pause`.');
    const text = (body || '').trim();
    if (!text && !photo) throw userError('Skriv en tekst eller legg ved et bilde.');
    const c = await this.contact(u, target), img = photo ? await fetchPhoto(photo, this.fetch) : null;
    await u.client.send(c.id, { text, img });
    const st = u.client.s?.msgs.findLast(m => m.out && m.peer === c.id)?.st;
    return this.edit(i, say(st === 'failed' ? 'Meldingen ble ikke sendt.' : st === 'wait' ? 'Meldingen ligger i kø og sendes så snart mottakeren kan nås.'
      : `Sendt til ${plain(nameOf(c))}. Den forsvinner ${ttlName(c.ttl)} etter at den er lest.`));
  }

  // Ingenting sendes før brukeren har sett kartet og trykket Del.
  async previewLocation(i, u, o) {
    await this.defer(i);
    if (!o.sted === !o.punkt) throw userError('Velg enten et sted (omtrentlig) eller et punkt (nøyaktig).');
    let loc;
    if (o.punkt) loc = readPoint(o.punkt);
    else { const p = findPlaces(o.sted, 1)[0]; if (!p) throw userError('Fant ikke stedet. Velg et fra listen.'); loc = { lat: p[2], lon: p[3], name: p[0], exact: false }; }
    const c = await this.contact(u, o.til), id = randomUUID();
    u.location = { id, loc, peer: c.id, until: Date.now() + 10 * 60e3 };
    return this.edit(i, { content: `Dette deler du med **${plain(nameOf(c))}**: ${loc.exact ? 'det nøyaktige punktet' : 'stedet, ikke hvor du er'}. Discord og den som driver Blackordia kan også se det. Det deles én gang og følger ikke med deg videre.`, embeds: [{ description: plain(locTitle(loc)), image: { url: 'attachment://kart.png' }, color: colorOf(u.client.s) }], components: [row(btn('Del', 'delpos:' + id, 1), btn('Avbryt', 'delpos:nei'))], allowed_mentions: none }, [mapFile(loc)]);
  }
  async shareLocation(i, u, id) {
    await this.reply(i, 6);
    const l = u.location; u.location = null;
    if (id === 'nei') return this.edit(i, say('Ikke delt.'));
    if (l?.id !== id || l.until < Date.now()) return this.edit(i, say('Kartet er for gammelt. Kjør kommandoen på nytt.'));
    const c = u.client.s.contacts[l.peer];
    if (c?.status !== 'ok') return this.edit(i, say('Fant ikke kontakten.'));
    if (u.client.s.discord.paused) return this.edit(i, say('Du er på pause. Skru den av med `/blackordia pause`.'));
    await u.client.send(c.id, { text: `Posisjon: ${locTitle(l.loc)}\n${mapLink(l.loc)}`, loc: l.loc });
    return this.edit(i, say(`Delt med ${plain(nameOf(c))}. Forsvinner ${ttlName(c.ttl)} etter at den er sett.`));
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
      for (const b of batches(fresh, nameOf(c).slice(0, 80), colorOf(s))) {
        // Svar som bare du ser, kan boten bare slette i 15 minutter. De går derfor senest da.
        const at = Date.now() + (hidden ? Math.min(b.ttl * 1000, TOKEN_LIFE) : b.ttl * 1000);
        const body = { content: `Forsvinner <t:${Math.ceil(at / 1000)}:R>`, embeds: b.embeds, components: [...(first ? [row(btn('Svar', 'svar:' + peer, 1), btn('Blokker', 'blokk:' + peer))] : []), ...(b.link ? [row(linkBtn('Åpne i OpenStreetMap', b.link))] : [])], allowed_mentions: none };
        const sent = first ? await this.edit(i, body, b.files) : await this.api('POST', this.hook(i), hidden ? { ...body, flags: PRIVATE } : body, b.files);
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

  // ---- Kodelås og album
  async checkCode(u, open) {
    if (u.waitUntil > Date.now()) throw userError('For mange feil koder. Vent ti minutter.');
    u.tries++; // telles før prøven, så mange samtidige forsøk ikke slipper gjennom
    if (u.tries >= TRIES) { u.waitUntil = Date.now() + 10 * 60e3; u.tries = 0; }
    let r;
    try { r = await open(); } catch { throw userError('Feil kode.'); }
    u.tries = 0; u.waitUntil = 0; return r;
  }
  async setLock(i, u) {
    await this.defer(i);
    if (u.client.s.discord.lock) throw userError('Kodelåsen er allerede på.');
    u.client.s.discord.lock = (await newVault(i.data.components[0].component.value)).meta;
    await u.client.save(); u.openUntil = Date.now() + OPEN_FOR;
    return this.edit(i, say('Kodelåsen er på. Blackordia låses etter 3 minutter uten bruk.'));
  }
  async openAlbum(i, u, adding) {
    await this.defer(i);
    const album = await this.checkCode(u, () => u.client.albumOpen(i.data.components[0].component.value));
    u.album = Object.assign(album, { until: Date.now() + ALBUM_FOR });
    const p = u.pending; u.pending = null;
    if (adding) {
      if (!(p?.until > Date.now())) throw userError('Bildet er borte. Kjør kommandoen på nytt.');
      if (album.pics.length >= MAX_ALBUM) throw userError(`Albumet har plass til ${MAX_ALBUM} bilder. Slett et først.`);
      album.pics.push(await fetchPhoto(p.photo, this.fetch)); await u.client.albumSave(album);
    }
    await this.showAlbum(i, u);
    u.client.s.discord.del.push({ at: Date.now() + ALBUM_FOR, path: this.hook(i, '/messages/@original') });
    await u.client.save();
  }
  showAlbum(i, u) {
    const { pics } = u.album;
    if (!pics.length) return this.edit(i, say('Albumet er tomt. Legg til bilder med `/blackordia album` og et vedlegg.'));
    const menu = { type: 3, custom_id: 'albslett', placeholder: 'Slett et bilde', options: pics.map((p, n) => ({ label: `Bilde ${n + 1}`, value: `${n}:${picKey(p)}` })) };
    return this.edit(i, say(`${pics.length} av ${MAX_ALBUM} bilder. Vises i 5 minutter.`, row(menu)), pics.map((p, n) => photoFile(p, `bilde-${n + 1}.jpg`)));
  }

  // Nødbryteren
  async erase(u) {
    if (!this.users.delete(u.uid)) return true;
    const job = this.eraseData(u); this.erasing.set(u.uid, job);
    try { return await job; } finally { this.erasing.delete(u.uid); }
  }
  async eraseData(u) {
    const d = u.client.s.discord;
    await u.work;
    d.del.push(...Object.values(d.notes).map(id => ({ at: 0, path: `/channels/${d.channel}/messages/${id}` })));
    await this.sweep(u, true);
    const [gone] = await Promise.all([u.client.kill(), this.nearby.erase(u.uid)]);
    return gone || !!d.paused; // på pause er ID-en alt fjernet fra meldingstjeneren
  }
}
