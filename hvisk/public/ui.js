// Skjermbildene. All tekst fra andre settes som ren tekst, aldri som HTML.
import { TTLS } from './client.js';
import { showId } from './crypto.js';

const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
};
const time = t => new Date(t).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' });
const left = m => { const s = Math.max(0, Math.ceil((m.exp - Date.now()) / 1000)); return s < 60 ? s + ' s' : s < 3600 ? Math.ceil(s / 60) + ' min' : Math.ceil(s / 3600) + ' t'; };
const nameOf = c => c.nick || c.claimed || showId(c.id);
const STATUS = { wait: 'Venter', sent: 'Sendt', read: 'Lest', failed: 'Ikke sendt' };
let uid = 0;

// Tegner bildet på nytt i en canvas. Da forsvinner GPS, kameramodell og andre metadata.
async function cleanPhoto(file) {
  const bmp = await createImageBitmap(file);
  for (const [max, q] of [[1280, .82], [1024, .7], [720, .6]]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = h('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length < 1.2e6) return url;
  }
  throw Error('too-big');
}

export function mount(root, client, { hint = '' } = {}) {
  const p = 'h' + (++uid) + '-';
  let view = 'inbox', arg = null, album = null, list = null, drafts = {};
  const go = (v, a = null) => { if (v !== 'album') album = null; view = v; arg = a; draw(); };
  const field = (id, label, props = {}) => h('label', { htmlFor: p + id }, label, h('input', { id: p + id, autocomplete: 'off', ...props }));
  const val = id => root.querySelector('#' + p + id).value.trim();
  const form = (submit, button, ...kids) => {
    const err = h('p', { className: 'err', role: 'alert' }), b = h('button', { className: 'main' }, button);
    return h('form', { onsubmit: async e => {
      e.preventDefault(); err.textContent = ''; b.disabled = true;
      try { await submit(); } catch (x) { err.textContent = x.message || 'Noe gikk galt.'; } finally { b.disabled = false; }
    } }, ...kids, err, b);
  };
  const top = (title, back, ...more) => h('header', {}, back && h('button', { className: 'back', ariaLabel: 'Tilbake', onclick: back }, '‹'), h('h2', {}, title), ...more);
  const photoButton = (label, use) => {
    const f = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      const file = f.files[0]; f.value = ''; if (!file) return;
      try { await use(await cleanPhoto(file)); } catch { b.textContent = 'Kunne ikke lese bildet'; setTimeout(() => b.textContent = label, 2500); }
    } });
    const b = h('button', { type: 'button', className: 'photo', onclick: () => f.click() }, label);
    return [f, b];
  };
  const tabs = () => h('nav', {}, ...[['inbox', 'Samtaler'], ['album', 'Album'], ['me', 'Meg']].map(([v, t]) =>
    h('button', { ariaCurrent: String(view === v), onclick: () => go(v) }, t)));

  const screens = {
    setup: () => h('main', { className: 'center' }, h('h1', {}, 'Hvisk'), h('p', {}, 'Du får en ID. Ikke telefonnummer, ikke e-post.'),
      form(async () => {
        if (val('code').length < 6) throw Error('Koden må ha minst 6 tegn.');
        view = 'inbox'; await client.create(val('name').slice(0, 40), val('code'));
      }, 'Lag min ID',
        field('name', 'Navn mottakere ser (valgfritt)', { maxLength: 40 }),
        field('code', 'Kode som låser appen', { type: 'password', autocomplete: 'new-password' }),
        h('small', {}, 'Glemmer du koden, finnes det ingen vei tilbake. En lang setning er tryggere enn seks sifre.'))),
    lock: () => h('main', { className: 'center' }, h('h1', {}, 'Hvisk'), h('p', {}, 'Låst'),
      form(async () => { try { await client.unlock(val('code')); } catch { throw Error('Feil kode.'); } }, 'Lås opp',
        field('code', 'Kode', { type: 'password', autocomplete: 'current-password' }), hint && h('small', {}, hint))),
    inbox: () => [top('Samtaler', null, h('button', { className: 'add', onclick: () => go('add') }, 'Ny')), list = h('main', { className: 'list' }), tabs()],
    add: () => [top('Ny samtale', () => go('inbox')), h('main', {},
      form(async () => go('chat', await client.addContact(val('id'), val('nick').slice(0, 40))), 'Start samtale',
        field('id', 'ID til den du vil nå', { inputMode: 'numeric', placeholder: '000 000 000 000' }), field('nick', 'Hva du vil kalle dem', { maxLength: 40 })),
      h('p', { className: 'quiet' }, 'Din egen ID er ', h('b', {}, showId(client.s.me.id)), '. Gi den til noen som skal nå deg.'))],
    chat: () => {
      const c = client.s.contacts[arg]; if (!c) return go('inbox');
      list = h('main', { className: 'msgs', ariaLive: 'polite' });
      const box = h('textarea', { id: p + 'text', rows: 1, maxLength: 4000, placeholder: 'Melding', ariaLabel: 'Melding', value: drafts[arg] || '',
        oninput: e => drafts[c.id] = e.target.value,
        onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } } });
      const send = () => { const text = box.value.trim(); if (!text) return; box.value = drafts[c.id] = ''; client.send(c.id, { text }); box.focus(); };
      return [top(nameOf(c), () => go('inbox'), h('button', { className: 'chip', onclick: () => go('contact', c.id) }, TTLS.find(t => t[0] === c.ttl)[1])), list,
        c.status === 'ok'
          ? h('form', { className: 'compose', onsubmit: e => { e.preventDefault(); send(); } }, ...photoButton('Bilde', img => client.send(c.id, { img })), box, h('button', { className: 'main' }, 'Send'))
          : h('div', { className: 'compose ask' }, h('p', {}, 'Ukjent ID ' + showId(c.id) + ' vil snakke med deg.'),
              h('button', { onclick: () => { client.setStatus(c.id, 'blocked'); go('inbox'); } }, 'Blokker'), h('button', { className: 'main', onclick: () => { client.setStatus(c.id, 'ok'); draw(); } }, 'Godta'))];
    },
    contact: () => {
      const c = client.s.contacts[arg], code = h('p', { className: 'code' });
      client.safety(arg).then(g => code.append(...g.map(x => h('span', {}, x))));
      return [top(nameOf(c), () => go('chat', c.id)), h('main', {},
        h('label', { htmlFor: p + 'ttl' }, 'Meldinger forsvinner etter', h('select', { id: p + 'ttl', onchange: e => { c.ttl = +e.target.value; client.save(); } }, ...TTLS.map(([s, t]) => h('option', { value: s, selected: s === c.ttl }, t)))),
        h('p', { className: 'quiet' }, 'Tiden går fra du sender hos deg, og fra meldingen leses hos mottakeren.'),
        h('h3', {}, 'Sikkerhetskode'), code, h('p', { className: 'quiet' }, 'Sammenlign denne ansikt til ansikt. Er den lik på begge telefonene, sitter ingen imellom dere.'),
        h('button', { onclick: () => { client.forget(c.id); go('inbox'); } }, 'Tøm samtalen hos meg'),
        h('button', { onclick: () => { client.setStatus(c.id, 'blocked'); go('inbox'); } }, 'Blokker'))];
    },
    album: () => {
      if (!album) return [top('Album'), h('main', {}, form(async () => {
        if (val('acode').length < 6) throw Error('Koden må ha minst 6 tegn.');
        try { album = await client.albumOpen(val('acode')); } catch { throw Error('Feil kode.'); }
        draw();
      }, client.s.album ? 'Åpne' : 'Lag album', h('p', {}, client.s.album ? 'Albumet har sin egen kode.' : 'Velg en egen kode for albumet. Den bør være en annen enn appkoden.'),
        field('acode', 'Albumkode', { type: 'password', autocomplete: 'off' }))), tabs()];
      const a = album, change = async pics => { a.pics = pics; await client.albumSave(a); if (album === a) draw(); };
      return [top('Album', null, ...photoButton('Legg til', img => change([img, ...a.pics]))), h('main', { className: 'grid' },
        a.pics.length ? a.pics.map(src => h('figure', {}, h('img', { src, alt: 'Privat bilde' }), h('button', { ariaLabel: 'Slett bildet', onclick: () => change(a.pics.filter(x => x !== src)) }, 'Slett'))) : h('p', { className: 'quiet' }, 'Ingen bilder ennå. Albumet låses når du går ut av det.')), tabs()];
    },
    me: () => {
      const s = client.s, copy = h('button', { onclick: () => navigator.clipboard.writeText(s.me.id).then(() => copy.textContent = 'Kopiert', () => copy.textContent = 'Merk og kopier tallet over') }, 'Kopier ID');
      let t; const stop = () => { clearTimeout(t); t = 0; kill.classList.remove('hold'); };
      const start = () => { if (t) return; kill.classList.add('hold'); t = setTimeout(() => { drafts = {}; album = null; view = 'inbox'; client.kill(); }, 2000); };
      const kill = h('button', { className: 'kill', onpointerdown: start, onpointerup: stop, onpointerleave: stop, onpointercancel: stop, onblur: stop, oncontextmenu: e => e.preventDefault(),
        onkeydown: e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); start(); } }, onkeyup: stop }, h('span', {}, 'Hold i to sekunder for å slette alt'));
      return [top('Meg', null, h('button', { className: 'chip', onclick: () => client.lock() }, 'Lås nå')), h('main', {},
        h('section', { className: 'id' }, h('span', {}, 'Din ID'), h('b', {}, showId(s.me.id)), copy),
        h('label', { htmlFor: p + 'dttl' }, 'Nye samtaler forsvinner etter', h('select', { id: p + 'dttl', onchange: e => { s.ttl = +e.target.value; client.save(); } }, ...TTLS.map(([v, l]) => h('option', { value: v, selected: v === s.ttl }, l)))),
        h('h3', {}, 'Nødbryter'), h('p', { className: 'quiet' }, 'Sletter nøkler, samtaler og album på denne enheten, og ID-en din fra reléet. Det kan ikke angres, og det sletter ikke noe hos dem du har skrevet med.'), kill), tabs()];
    },
  };

  function fill() { // oppdaterer bare listene, så det du skriver blir stående
    const s = client.s;
    if (view === 'inbox') {
      const rows = Object.values(s.contacts).filter(c => c.status !== 'blocked').map(c => { const ms = s.msgs.filter(m => m.peer === c.id); return { c, m: ms.at(-1), n: ms.filter(m => m.unread).length }; }).sort((a, b) => (b.m?.at || 0) - (a.m?.at || 0));
      list.replaceChildren(...(client.online ? [] : [h('p', { className: 'off' }, client.problem === 'clock' ? 'Klokken på enheten går feil. Still den og prøv igjen.' : 'Kobler til …')]),
        ...rows.map(({ c, m, n }) => h('button', { className: 'row' + (n ? ' new' : ''), onclick: () => go('chat', c.id) }, h('i', { ariaHidden: 'true' }, nameOf(c).slice(0, 1).toUpperCase()),
          h('span', {}, h('b', {}, nameOf(c)), h('small', {}, c.status === 'request' ? 'Ny forespørsel' : m ? m.img ? 'Bilde' : m.text : 'Ingen meldinger')), m && h('time', {}, time(m.at), n ? h('em', {}, n + ' ny' + (n > 1 ? 'e' : '')) : null))),
        ...(rows.length ? [] : [h('p', { className: 'quiet' }, 'Ingen samtaler ennå. Trykk Ny og skriv inn en ID.')]));
    } else if (view === 'chat') {
      if (!document.hidden) client.markRead(arg);
      const end = list.scrollHeight - list.scrollTop - list.clientHeight < 60 || !list.childElementCount;
      list.replaceChildren(...s.msgs.filter(m => m.peer === arg).map(m => h('div', { className: 'b' + (m.out ? ' out' : '') }, m.img && h('img', { src: m.img, alt: 'Bilde i samtalen' }), m.text && h('p', {}, m.text),
        h('small', {}, time(m.at), m.out ? ' · ' + STATUS[m.st] : '', m.exp ? [' · ', Object.assign(h('span', {}, left(m)), { m, className: 'left' })] : ''))));
      if (end) list.scrollTop = 1e9;
    }
  }
  async function draw() {
    let v = view;
    if (!client.s) { album = null; drafts = {}; v = await client.exists() ? 'lock' : 'setup'; if (client.s) return draw(); }
    const out = screens[v](); if (!out) return;
    shown = v; root.replaceChildren(...[out].flat());
    if (client.s) fill();
  }
  let shown;
  client.addEventListener('change', () => {
    if (!client.s || shown === 'lock' || shown === 'setup') { if (!client.s) view = 'inbox'; draw(); } else if (view === 'inbox' || view === 'chat') fill();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && client.s && view === 'chat') fill(); });
  setInterval(() => { client.tick(); for (const e of root.querySelectorAll('.left')) e.textContent = left(e.m); }, 1000);
  draw();
  return { go };
}
