// I nærheten: innlegg, historier og folk. Alt vises ett om gangen, bare for den som ser på.
import { randomUUID } from 'node:crypto';
import { showId } from '../lib/crypto.js';
import places from '../lib/places.json' with { type: 'json' };
import { fetchPhoto } from './photos.js';
import { btn, row, say, plain, input, colorOf, photoFile, userError, none } from './ui.js';

export const REACH = [[10, 'Nabolaget (10 km)'], [50, 'Byen (50 km)'], [200, 'Regionen (200 km)'], [1000, 'Landet (1000 km)'], [99999, 'Hele verden']];
export const DAYS = [[1, '1 dag'], [3, '3 dager'], [7, '1 uke']];
const MAX_POSTS = 10, MAX_COMMENTS = 200, HIDE_AT = 3, DAY = 864e5;
const KIND = { i: 'innlegg', h: 'historier', f: 'folk' };

export function km(a, b) {
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
}
export const roughly = d => d < 10 ? 'Under 10 km unna' : `Rundt ${d < 100 ? Math.round(d / 10) * 10 : d < 1000 ? Math.round(d / 50) * 50 : Math.round(d / 500) * 500} km unna`;
const placeName = p => `${p[0]} (${p[1]})`;
export function findPlaces(q, n = 25) {
  q = q.trim().toLowerCase(); const first = [], rest = [];
  for (const p of places) { const s = placeName(p).toLowerCase(); if (s.startsWith(q)) first.push(p); else if (s.includes(q)) rest.push(p); if (first.length >= n) break; }
  return [...first, ...rest].slice(0, n);
}

export class Nearby {
  constructor(bot) { Object.assign(this, { bot, feed: bot.stores.feed, posts: new Map(), banned: new Set(), saving: Promise.resolve() }); }
  async load() {
    for (const id of await this.feed.all()) try {
      const p = await this.feed.get(id);
      if (id === 'utestengt') this.banned = new Set(p); else { p.hasImg = !!p.img; delete p.img; this.posts.set(id, p); }
    } catch (e) { this.bot.log('Et innlegg kunne ikke lastes: ' + e.message); }
  }
  // Bildet ligger bare på disk, så minnet ikke fylles opp.
  save(p, img) { const run = async () => { if (this.posts.get(p.id) !== p) return; await this.feed.set(p.id, { ...p, img: img ?? (p.hasImg ? (await this.feed.get(p.id)).img : undefined) }); }; return this.saving = this.saving.catch(() => {}).then(run); }
  remove(id) { this.posts.delete(id); return this.saving = this.saving.catch(() => {}).then(() => this.feed.del(id)); }
  async sweep() { for (const p of [...this.posts.values()]) if (p.until <= Date.now()) await this.remove(p.id); }
  async forget(uid) { // alt en bruker har lagt igjen
    for (const p of [...this.posts.values()]) {
      if (p.uid === uid) { await this.remove(p.id); continue; }
      const c = p.comments.filter(x => x.uid !== uid), l = p.likes.filter(x => x !== uid), r = p.reports.filter(x => x !== uid);
      if (c.length + l.length + r.length !== p.comments.length + p.likes.length + p.reports.length) { Object.assign(p, { comments: c, likes: l, reports: r }); await this.save(p); }
    }
    for (const o of this.bot.users.values()) { const n = o.client.s?.discord.near; if (n?.likes?.includes(uid)) { n.likes = n.likes.filter(x => x !== uid); o.client.save(); } }
  }
  async erase(uid) { await this.forget(uid); await this.saving; }

  near(u) { return u.client.s.discord.near ||= { adult: false, place: null, radius: 50, about: '', img: null, likes: [], reports: [], visible: true }; }
  author(t) { return this.bot.users.get(t.uid); }
  hid(t) { return this.author(t)?.client.s?.me.id; }
  name(uid) { const s = this.bot.users.get(uid)?.client.s; return s ? s.me.name || showId(s.me.id) : 'Slettet bruker'; }
  blocked(a, b) { const x = a.client.s, y = b.client.s; return x.contacts[y.me.id]?.status === 'blocked' || y.contacts[x.me.id]?.status === 'blocked'; }
  // Et mål er et innlegg, en historie eller en profil, med samme form.
  target(kind, id) {
    if (kind !== 'f') { const p = this.posts.get(id); return p?.kind === kind && p.until > Date.now() ? p : null; }
    // Profiler navngis med Blackordia-ID. Discord-ID-en må aldri havne i en knapp.
    const u = this.bot.byHid(id), n = u?.client.s.discord.near;
    return n?.place && n.adult ? { id, uid: u.uid, kind: 'f', text: n.about, place: n.place, reach: 99999, likes: n.likes, reports: n.reports, kept: n.kept, at: u.client.s.discord.last, near: n } : null;
  }
  visible(u, t) {
    const a = t && this.author(t), s = a?.client.s;
    if (!s || this.banned.has(t.uid)) return false;
    if (a === u) return true;
    return !s.discord.paused && !this.blocked(u, a) && !t.reports.includes(u.uid) && (t.kept || t.reports.length < HIDE_AT);
  }
  inReach(u, t) { const n = this.near(u); return t.uid === u.uid || km(n.place, t.place) <= Math.min(t.reach, n.radius); }
  list(u, kind) {
    const all = kind === 'f'
      ? [...this.bot.users.values()].filter(x => x !== u && x.client.s).map(x => this.target('f', x.client.s.me.id)).filter(t => t && t.near.visible && Date.now() - t.at < DAY)
      : [...this.posts.values()].filter(p => p.kind === kind && p.until > Date.now());
    return all.filter(t => this.visible(u, t) && this.inReach(u, t)).sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  }
  async touch(t) { if (t.kind === 'f') { Object.assign(t.near, { likes: t.likes, reports: t.reports, kept: t.kept }); await this.author(t).client.save(); } else await this.save(t); }
  async image(t) { return t.kind === 'f' ? t.near.img : t.hasImg ? (await this.feed.get(t.id)).img : null; }

  // ---- Visning
  async card(u, t, components) {
    const own = t.uid === u.uid, img = await this.image(t), n = this.near(u);
    const where = own ? 'Ditt' : roughly(km(n.place, t.place)), left = t.kind === 'f' ? '' : ` · forsvinner <t:${Math.ceil(t.until / 1000)}:R>`;
    const embed = { author: { name: this.name(t.uid) }, description: `${t.text ? plain(t.text).slice(0, 3800) + '\n\n' : ''}${where}${left}`, color: colorOf(u.client.s), ...(img && { image: { url: 'attachment://bilde.jpg' } }) };
    return [{ content: '', embeds: [embed], components, allowed_mentions: none }, img ? [photoFile(img)] : []];
  }
  buttons(u, t) {
    const k = `${t.kind}:${t.id}`, own = t.uid === u.uid, next = btn('Neste ›', 'n.neste:' + k);
    const talk = t.kind === 'f' ? [] : [btn(`Kommentarer ${t.comments.length}`, 'n.les:' + k)];
    if (own) return [row(btn(`♥ ${t.likes.length}`, 'n.hjerte:' + k), ...talk, btn('Slett', 'n.slett:' + k, 4), next)];
    return [row(btn(`♥ ${t.likes.length}`, 'n.hjerte:' + k, t.likes.includes(u.uid) ? 1 : 2), ...talk, btn('Skriv privat', 'skriv:' + this.hid(t), 1), next), row(btn('Rapporter', 'n.meld:' + k), btn('Blokker', 'n.blokk:' + k))];
  }
  async show(i, u, t) { const [body, files] = await this.card(u, t, this.buttons(u, t)); return this.bot.edit(i, body, files); }
  async browse(i, u, kind, after) {
    const all = this.list(u, kind), at = after ? all.findIndex(t => t.id === after) + 1 : 0;
    if (!all.length) return this.bot.edit(i, say(`Ingen ${KIND[kind]} innenfor radiusen din akkurat nå.`));
    if (at >= all.length) return this.bot.edit(i, say('Det var alt.', row(btn('Fra starten', `n.start:${kind}`))));
    return this.show(i, u, all[at]);
  }
  comments(u, t) { return t.comments.filter(c => { const a = this.bot.users.get(c.uid); return a?.client.s && !this.banned.has(c.uid) && !c.reports.includes(u.uid) && (c.kept || c.reports.length < HIDE_AT) && (a === u || !this.blocked(u, a)); }); }
  thread(i, u, t) {
    const list = this.comments(u, t).slice(-15), k = `${t.kind}:${t.id}`;
    const lines = list.map(c => `**${plain(this.name(c.uid))}**: ${plain(c.text)}`);
    const embed = { title: 'Kommentarer', description: lines.join('\n').slice(0, 4000) || 'Ingen kommentarer ennå.', color: colorOf(u.client.s) };
    const menu = list.length ? [row({ type: 3, custom_id: 'n.kvalg:' + k, placeholder: 'Slett eller rapporter en kommentar', options: list.map(c => ({ value: c.id, label: ((c.uid === u.uid || t.uid === u.uid ? 'Slett: ' : 'Rapporter: ') + c.text).slice(0, 100) })) })] : [];
    return this.bot.edit(i, { content: '', embeds: [embed], components: [row(btn('Skriv kommentar', 'n.kom:' + k, 1), btn('Tilbake', 'n.vis:' + k)), ...menu], allowed_mentions: none });
  }

  // ---- Kommandoer
  suggest(q) { return findPlaces(q).map(p => ({ name: placeName(p), value: placeName(p) })); }
  gate(i, u, needPlace = true) { // svarer selv og gir true hvis brukeren ikke slipper inn
    if (this.banned.has(u.uid)) return this.bot.whisper(i, 'Du er utestengt fra «I nærheten».').then(() => true);
    if (!this.near(u).adult) return this.bot.whisper(i, '«I nærheten» er for deg som er 18 år eller eldre.\n\nAndre ser navnet ditt og omtrent hvor langt unna du er, ut fra stedet du velger selv. Innlegg er ikke private: alle som bruker denne Blackordia-boten kan se dem.', row(btn('Jeg er 18 år eller eldre', 'n.voksen', 1))).then(() => true);
    if (needPlace && !this.near(u).place) return this.bot.whisper(i, 'Velg hvor du er først, med `/nær sted`. Velg gjerne en by i nærheten i stedet for der du bor.').then(() => true);
    return false;
  }
  async command(i, u, cmd, o) {
    const n = this.near(u), save = () => u.client.save(), { bot } = this;
    if (cmd === 'rapporter') { if (!bot.owners.has(u.uid)) return bot.whisper(i, 'Bare den som driver Blackordia kan se rapporter.'); await bot.defer(i); return this.review(i, u); }
    if (await this.gate(i, u, cmd !== 'sted')) return;
    if (cmd === 'sted') {
      const p = findPlaces(o.sted, 1)[0];
      if (!p) return bot.whisper(i, 'Fant ikke stedet. Velg et fra listen.');
      n.place = { name: p[0], lat: p[2], lon: p[3] }; await save();
      return bot.whisper(i, `Stedet ditt er ${plain(placeName(p))}. Andre ser bare omtrent hvor langt unna du er.`);
    }
    await bot.defer(i);
    if (cmd === 'profil') {
      if (o.om !== undefined) n.about = o.om.trim();
      if (o.bilde) n.img = await fetchPhoto(o.bilde, bot.fetch);
      if (o.om !== undefined || o.bilde) n.kept = false;
      if (o.synlig !== undefined) n.visible = o.synlig;
      await save();
      const [body, files] = await this.card(u, this.target('f', u.client.s.me.id), []);
      return bot.edit(i, { ...body, content: `Slik ser andre deg. ♥ ${n.likes.length}. ${n.visible ? 'Du vises under folk i nærheten når du er aktiv.' : 'Du vises ikke under folk i nærheten.'}` }, files);
    }
    if (cmd === 'skriv' || cmd === 'historie') {
      if ([...this.posts.values()].filter(p => p.uid === u.uid).length >= MAX_POSTS) throw userError(`Du kan ha ${MAX_POSTS} innlegg ute om gangen. Slett et først.`);
      if (u.client.s.discord.paused) throw userError('Du er på pause. Skru den av med `/blackordia pause`.');
      const img = o.bilde ? await fetchPhoto(o.bilde, bot.fetch) : undefined, id = randomUUID(), now = Date.now();
      const p = { id, uid: u.uid, kind: cmd === 'skriv' ? 'i' : 'h', text: (o.tekst || '').trim(), place: n.place, reach: o.rekkevidde || 50, at: now, until: now + (o.varighet || 1) * DAY, likes: [], comments: [], reports: [], hasImg: !!img };
      if (!p.text && !img) throw userError('Innlegget er tomt.');
      this.posts.set(id, p); await this.save(p, img);
      return this.show(i, u, p);
    }
    if (o.radius) { n.radius = o.radius; await save(); }
    return this.browse(i, u, { innlegg: 'i', historier: 'h', folk: 'f' }[cmd]);
  }

  // ---- Knapper, skjemaer og valg
  async action(i, u, act, kind, id, cid) {
    const { bot } = this;
    if (act.startsWith('m.')) return this.judge(i, u, act, kind, id, cid);
    if (act === 'n.voksen') { this.near(u).adult = true; await u.client.save(); return bot.reply(i, 7, say('Takk. Velg nå hvor du er med `/nær sted`.')); }
    if (await this.gate(i, u)) return;
    const t = this.target(kind, id);
    if (act === 'n.kom') return bot.reply(i, 9, { custom_id: `n.nykom:${kind}:${id}`, title: 'Kommentar', components: [input('Kommentar', 'tekst', { style: 2, max_length: 500 }, 'Alle som ser innlegget kan se den.')] });
    await bot.reply(i, 6);
    if (act === 'n.start') return this.browse(i, u, kind);
    if (act === 'n.neste') return this.browse(i, u, kind, id);
    if (!this.visible(u, t)) return bot.edit(i, say('Dette er ikke her lenger.', row(btn('Vis andre', `n.start:${kind}`))));
    if (act === 'n.vis') return this.show(i, u, t);
    if (act === 'n.les') return this.thread(i, u, t);
    if (act === 'n.hjerte') { t.likes = t.likes.includes(u.uid) ? t.likes.filter(x => x !== u.uid) : [...t.likes, u.uid]; await this.touch(t); return this.show(i, u, t); }
    if (act === 'n.nykom' && kind !== 'f') {
      const text = i.data.components[0].component.value.trim();
      if (text && t.comments.length < MAX_COMMENTS) { t.comments.push({ id: randomUUID(), uid: u.uid, text: text.slice(0, 500), at: Date.now(), reports: [] }); await this.save(t); }
      return this.thread(i, u, t);
    }
    if (act === 'n.kvalg' && kind !== 'f') {
      const c = t.comments.find(x => x.id === i.data.values[0]);
      if (c && (c.uid === u.uid || t.uid === u.uid)) t.comments = t.comments.filter(x => x !== c);
      else if (c && !c.reports.includes(u.uid)) c.reports.push(u.uid);
      await this.save(t); return this.thread(i, u, t);
    }
    if (act === 'n.slett' && kind !== 'f' && t.uid === u.uid) { await this.remove(id); return bot.edit(i, say('Slettet.', row(btn('Vis andre', `n.start:${kind}`)))); }
    if (t.uid === u.uid) return;
    if (act === 'n.meld') { t.reports.push(u.uid); await this.touch(t); bot.tellOwners(); return bot.edit(i, say('Rapportert. Du ser det ikke mer, og den det gjelder får ikke vite hvem som sa fra. Er det ulovlig, bør du også tipse politiet.', row(btn('Vis andre', `n.start:${kind}`)))); }
    if (act === 'n.blokk') { bot.block(u, this.author(t)); await u.client.save(); return bot.edit(i, say('Blokkert. Dere ser ikke hverandre mer.', row(btn('Vis andre', `n.start:${kind}`)))); }
  }

  // ---- Gjennomgang av rapporter
  reported() {
    const out = [], open = x => x.reports.length && !x.kept;
    for (const p of this.posts.values()) { if (open(p) && !this.banned.has(p.uid)) out.push({ t: p }); for (const c of p.comments) if (open(c) && !this.banned.has(c.uid)) out.push({ t: p, c }); }
    for (const x of this.bot.users.values()) { const t = x.client.s && this.target('f', x.client.s.me.id); if (t && open(t) && !this.banned.has(t.uid)) out.push({ t }); }
    return out;
  }
  async review(i, u) {
    const all = this.reported(), x = all[0];
    if (!x) return this.bot.edit(i, say('Ingen rapporter.'));
    const { t, c } = x, k = `${t.kind}:${t.id}${c ? ':' + c.id : ''}`, img = c ? null : await this.image(t), who = c || t;
    const embed = { title: `${c ? 'Kommentar' : { i: 'Innlegg', h: 'Historie', f: 'Profil' }[t.kind]}, rapportert av ${who.reports.length}`, author: { name: this.name(who.uid) }, description: plain((c || t).text || '(uten tekst)').slice(0, 4000), color: 0xe5484d, ...(img && { image: { url: 'attachment://bilde.jpg' } }) };
    return this.bot.edit(i, { content: `${all.length} å se på`, embeds: [embed], components: [row(btn('Behold', 'm.behold:' + k), btn('Fjern', 'm.fjern:' + k, 4), btn('Fjern og utesteng', 'm.steng:' + k, 4))], allowed_mentions: none }, img ? [photoFile(img)] : []);
  }
  async judge(i, u, act, kind, id, cid) {
    if (!this.bot.owners.has(u.uid)) return this.bot.whisper(i, 'Bare den som driver Blackordia kan gjøre dette.');
    await this.bot.reply(i, 6);
    const t = this.target(kind, id), c = cid && t?.comments.find(x => x.id === cid), x = cid ? c : t;
    if (x && act === 'm.behold') { x.kept = true; await this.touch(t); }
    else if (x) {
      const uid = x.uid;
      if (c) { t.comments = t.comments.filter(y => y !== c); await this.save(t); }
      else if (kind === 'f') { Object.assign(t.near, { about: '', img: null, reports: [], kept: false }); await this.author(t).client.save(); }
      else await this.remove(id);
      if (act === 'm.steng') { this.banned.add(uid); await this.forget(uid); await this.feed.set('utestengt', [...this.banned]); }
    }
    return this.review(i, u);
  }
}
