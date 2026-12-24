// Små byggeklosser for svar til Discord.
import { TTLS } from '../lib/client.js';
import { showId, unb64 } from '../lib/crypto.js';
import { locTitle, mapFile, mapLink } from './location.js';

export const PRIVATE = 64;
export const none = { parse: [] };
export const userError = msg => Object.assign(Error(msg), { user: true }); // vises til brukeren
export const linkBtn = (label, url) => ({ type: 2, style: 5, label, url });
export const btn = (label, custom_id, style = 2) => ({ type: 2, style, label: String(label).slice(0, 80), custom_id });
export const row = (...components) => ({ type: 1, components });
export const say = (content, ...components) => ({ content, components, embeds: [], allowed_mentions: none });
export const input = (label, custom_id, more = {}, description) => ({ type: 18, label, ...(description && { description }), component: { type: 4, custom_id, style: 1, required: true, ...more } });
export const nameOf = c => c.nick || c.claimed || showId(c.id);
export const ttlName = s => TTLS.find(t => t[0] === s)[1];
export const THEMES = { gull: ['Svart og gull', 0xd9a441], lime: ['Svart og lime', 0xb6f23c], bla: ['Blå og hvit', 0x2f80ed], rosa: ['Rosa og hvit', 0xff6fae] };
export const colorOf = s => (THEMES[s.discord.theme] || THEMES.gull)[1];
export const photoFile = (img, name = 'bilde.jpg') => ({ name, data: unb64(img.split(',')[1]), type: 'image/jpeg' });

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
export function batches(msgs, from, color) {
  const out = [];
  let size = 0;
  for (const m of msgs) {
    // Teksten i en posisjon er bare til klienter uten kart.
    const parts = m.loc ? [{ title: 'Posisjon', url: mapLink(m.loc), description: plain(locTitle(m.loc)), image: { url: 'attachment://kart.png' }, file: mapFile(m.loc) }] : chunks(m.text).map(description => ({ description }));
    if (m.img) parts.push({ image: { url: 'attachment://bilde.jpg' }, file: photoFile(m.img) });
    if (!parts.length) parts.push({ description: '(tom melding)' });
    for (const { file, ...embed } of parts) {
      let b = out.at(-1); const n = (embed.description?.length || 0) + from.length;
      if (!b || b.files.length || file || b.ttl !== m.ttl || b.embeds.length === 10 || size + n > 5500) { out.push(b = { embeds: [], ttl: m.ttl, mids: [], files: file ? [file] : [], link: m.loc && mapLink(m.loc) }); size = 0; }
      size += n;
      b.embeds.push({ ...embed, author: { name: from }, color, timestamp: new Date(m.at).toISOString() });
    }
    out.at(-1).mids.push(m.mid); // regnes som vist når den siste delen er sendt
  }
  return out;
}
