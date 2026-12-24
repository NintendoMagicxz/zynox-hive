// Kartet tegnes her, så posisjonen ikke sendes til en karttjeneste.
import world from '../lib/world.json' with { type: 'json' };
import font from '../lib/font.json' with { type: 'json' };
import places from '../lib/places.json' with { type: 'json' };
import { png } from './png.js';

const W = 800, H = 500, Z = 2; // tegnes dobbelt så stort og krympes, for jevne kanter
const COLORS = [[190, 216, 230], [246, 242, 231], [168, 158, 140], [60, 56, 50], [217, 72, 52], [255, 255, 255]];
const [SEA, LAND, BORDER, INK, PIN, WHITE] = COLORS.keys();

let data;
function load() {
  if (data) return data;
  const { scale: [sx, sy], translate: [tx, ty] } = world.transform;
  const arcs = world.arcs.map(a => { let x = 0, y = 0; const o = new Float64Array(a.length * 2); a.forEach(([dx, dy], i) => { o[i * 2] = (x += dx) * sx + tx; o[i * 2 + 1] = (y += dy) * sy + ty; }); return o; });
  const rings = g => g.type === 'Polygon' ? g.arcs : g.type === 'MultiPolygon' ? g.arcs.flat() : g.type === 'GeometryCollection' ? g.geometries.flatMap(rings) : [];
  const uses = new Map();
  for (const c of world.objects.countries.geometries) for (const r of rings(c)) for (const a of r) { const n = a < 0 ? ~a : a; uses.set(n, (uses.get(n) || 0) + 1); }
  return data = { arcs, land: rings(world.objects.land).flat().map(a => a < 0 ? ~a : a), borders: [...uses].filter(x => x[1] > 1).map(x => x[0]) };
}

// width: hvor mange km kartet viser i bredden. exact: et punkt, ellers en ring på rundt 10 km
export function drawMap({ lat, lon, exact }, width = exact ? 150 : 400) {
  const w = W * Z, h = H * Z, px = new Uint8Array(w * h), { arcs, land, borders } = load();
  const ky = w / width * 111.2, kx = ky * Math.max(0.05, Math.cos(lat * Math.PI / 180)); // piksler per grad
  const X = l => (l - lon) * kx + w / 2, Y = l => (lat - l) * ky + h / 2;
  const dot = (x, y, r, c, hole = 0) => {
    for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(w - 1, x + r); i++) { const d = (i - x) ** 2 + (j - y) ** 2; if (d <= r * r && d >= hole * hole) px[j * w + i] = c; }
  };
  // Land: for hver linje finner vi hvor kysten krysser, og fyller annenhvert stykke.
  const cross = Array.from({ length: h }, () => []);
  for (const n of land) {
    const a = arcs[n];
    for (let i = 2; i < a.length; i += 2) {
      let x0 = X(a[i - 2]), y0 = Y(a[i - 1]), x1 = X(a[i]), y1 = Y(a[i + 1]);
      if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
      for (let y = Math.max(0, Math.ceil(y0)); y < Math.min(h, Math.ceil(y1)); y++) cross[y].push(x0 + (x1 - x0) * (y - y0) / (y1 - y0));
    }
  }
  cross.forEach((c, y) => {
    c.sort((a, b) => a - b);
    for (let i = 0; i + 1 < c.length; i += 2) { const from = Math.max(0, Math.ceil(c[i])), to = Math.min(w, Math.ceil(c[i + 1])); if (from < to) px.fill(LAND, y * w + from, y * w + to); }
  });
  for (const n of borders) {
    const a = arcs[n];
    for (let i = 2; i < a.length; i += 2) {
      const x0 = X(a[i - 2]), y0 = Y(a[i - 1]), x1 = X(a[i]), y1 = Y(a[i + 1]);
      if (Math.max(x0, x1) < 0 || Math.min(x0, x1) > w || Math.max(y0, y1) < 0 || Math.min(y0, y1) > h) continue;
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6) || 1;
      if (steps < 5000) for (let k = 0; k <= steps; k++) dot(x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps, 1.5, BORDER);
    }
  }
  // Stedsnavn, de største først, uten at de dekker hverandre eller punktet
  const cx = w / 2, cy = h / 2, taken = [[cx - 34, cy - 34, cx + 34, cy + 34]];
  const write = (s, x, y, c) => { for (const ch of s) { const g = font.glyphs[ch]; if (!g) continue; const bits = Buffer.from(g[1], 'base64'), row = g[0] + 7 >> 3; for (let j = 0; j < font.height; j++) for (let i = 0; i < g[0]; i++) if (bits[j * row + (i >> 3)] & 0x80 >> (i & 7)) { const u = Math.round(x + i), v = Math.round(y + j); if (u >= 0 && v >= 0 && u < w && v < h) px[v * w + u] = c; } x += g[0]; } };
  for (const [name, , la, lo] of places) {
    const x = X(lo), y = Y(la); if (x < 10 || y < 20 || x > w - 10 || y > h - 20) continue;
    const box = [x - 8, y - 20, x + 14 + [...name].reduce((n, c) => n + (font.glyphs[c]?.[0] || 0), 0), y + 20];
    if (box[2] > w || taken.some(t => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1])) continue;
    taken.push(box); dot(x, y, 5, INK);
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) write(name, x + 12 + dx, y - 19 + dy, WHITE);
    write(name, x + 12, y - 19, INK);
    if (taken.length > 14) break;
  }
  if (!exact) { const r = 10 / width * w; dot(cx, cy, r + 3, PIN, r - 3); }
  dot(cx, cy, 16, WHITE); dot(cx, cy, 12, PIN);
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) {
    let v = 0; for (let j = 0; j < Z; j++) for (let i = 0; i < Z; i++) v += COLORS[px[(y * Z + j) * w + x * Z + i]][k];
    out[(y * W + x) * 3 + k] = v / (Z * Z);
  }
  return png(W, H, 3, out);
}
