// Posisjon som brukeren selv oppgir. Discord gir verken posisjon eller IP-adresse til programmet.
import { okLoc } from '../lib/client.js';
import { drawMap } from './map.js';
import { userError } from './ui.js';

// Leser koordinater, eller en lenke fra Google Maps, Apple Kart eller OpenStreetMap.
export function readPoint(s) {
  s = s.trim();
  const n = '(-?\\d{1,3}(?:\\.\\d+)?)', make = m => okLoc({ lat: Number(m[1]), lon: Number(m[2]), name: '', exact: true });
  let m = null;
  if (/^https?:\/\//i.test(s)) {
    try { s = decodeURIComponent(s); } catch { /* leses som den er */ }
    for (const p of [`!3d${n}!4d${n}`, `[?&]mlat=${n}&mlon=${n}`, `[?&](?:q|query|ll|coordinate|destination)=(?:loc:)?${n},\\s*${n}`, `@${n},${n}`, `#map=[\\d.]+/${n}/${n}`]) if ((m = s.match(p))) break;
    if (!m) throw userError('Fant ingen posisjon i lenken. Korte lenker kan ikke leses. Hold fingeren på kartet i Google Maps, og kopier tallene i stedet.');
  } else {
    m = s.match(new RegExp(`^${n}[,;\\s]+${n}$`)) || s.replace(/(\d),(\d)/g, '$1.$2').match(new RegExp(`^${n}[,;\\s]+${n}$`));
    if (!m) throw userError('Skriv to tall, for eksempel 59.9139, 10.7522, eller lim inn en kartlenke.');
  }
  const loc = make(m); if (!loc) throw userError('Tallene er ikke en gyldig posisjon.');
  return loc;
}
export const mapLink = l => `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lon}#map=${l.exact ? 16 : 11}/${l.lat}/${l.lon}`;
export const locTitle = l => l.exact ? `${l.lat.toFixed(5)}, ${l.lon.toFixed(5)}` : `Ved ${l.name}`;
export const mapFile = l => ({ name: 'kart.png', data: drawMap(l), type: 'image/png' });
