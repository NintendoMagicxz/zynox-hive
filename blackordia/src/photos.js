// Bilder: hentes fra Discord, krympes og renses for posisjon, kameramodell og andre metadata.
import { b64 } from '../lib/crypto.js';
import { userError } from './ui.js';

const MAX = 1.2e6, SIDE = 1280;

// Minste EXIF som bare sier hvilken vei bildet skal stå.
const turned = o => Uint8Array.from([0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);
function orientation(seg) { // seg: innholdet i et EXIF-segment
  if (String.fromCharCode(...seg.subarray(0, 4)) !== 'Exif' || seg.length < 16) return 1;
  const v = new DataView(seg.buffer, seg.byteOffset + 6, seg.length - 6), le = v.getUint16(0) === 0x4949;
  try {
    const at = v.getUint32(4, le);
    for (let n = 0; n < v.getUint16(at, le); n++) if (v.getUint16(at + 2 + n * 12, le) === 0x112) { const o = v.getUint16(at + 10 + n * 12, le); return o >= 1 && o <= 8 ? o : 1; }
  } catch { /* ødelagt EXIF */ }
  return 1;
}
export function cleanJpeg(u) {
  const bad = () => { throw userError('Kunne ikke lese bildet.'); };
  if (u[0] !== 0xff || u[1] !== 0xd8) bad();
  const keep = [u.subarray(0, 2)]; let i = 2, turn = 1;
  for (;;) {
    while (u[i] === 0xff && u[i + 1] === 0xff) i++;
    if (i + 1 >= u.length || u[i] !== 0xff) bad();
    const m = u[i + 1];
    if (m === 0xd9) { keep.push(u.subarray(i, i + 2)); break; } // alt etter bildets slutt kastes
    let end = i + 2 + (u[i + 2] << 8 | u[i + 3]);
    if (i + 3 >= u.length || end > u.length) bad();
    const seg = u.subarray(i + 4, end), icc = m === 0xe2 && String.fromCharCode(...seg.subarray(0, 11)) === 'ICC_PROFILE';
    if (m === 0xe1) { const o = orientation(seg); if (o !== 1) turn = o; }
    if (m === 0xda) while (end < u.length && !(u[end] === 0xff && u[end + 1] !== 0 && !(u[end + 1] >= 0xd0 && u[end + 1] <= 0xd7))) end++;
    // Beholder bare det som trengs for å tegne bildet: ikke APP-segmenter (unntatt JFIF, fargeprofil og Adobe) eller kommentarer.
    if (!(m >= 0xe1 && m <= 0xef || m === 0xfe) || icc || m === 0xee) keep.push(u.subarray(i, end));
    i = end;
  }
  if (turn !== 1) keep.splice(1, 0, turned(turn));
  return new Uint8Array(Buffer.concat(keep));
}

export const isPhoto = a => /^image\//.test(a?.content_type || '');
export async function fetchPhoto(a, get = fetch) {
  if (!isPhoto(a)) throw userError('Filen må være et bilde.');
  const load = async url => { try { const r = await get(url, { signal: AbortSignal.timeout(20000) }); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; } };
  const jpeg = u => u?.[0] === 0xff && u[1] === 0xd8 && u.length <= MAX;
  let u = null;
  if (a.proxy_url && a.width && a.height) { // Discords bildetjener krymper og gjør om til JPEG
    const k = Math.min(1, SIDE / Math.max(a.width, a.height)), url = new URL(a.proxy_url);
    for (const [n, v] of [['format', 'jpeg'], ['width', Math.max(1, Math.round(a.width * k))], ['height', Math.max(1, Math.round(a.height * k))]]) url.searchParams.set(n, v);
    u = await load(url.href);
  }
  if (!jpeg(u) && a.size <= MAX) u = await load(a.url);
  if (!jpeg(u)) throw userError('Kunne ikke gjøre klar bildet. Prøv et JPEG-bilde under 1 MB.');
  return 'data:image/jpeg;base64,' + b64(cleanJpeg(u));
}
