// QR-kode som PNG
import qrcode from '../lib/qrcode.js';
import { png } from './png.js';

export function qrPng(text, scale = 10, edge = 4) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), w = (n + 2 * edge) * scale, px = new Uint8Array(w * w).fill(255);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const r = Math.floor(y / scale) - edge, c = Math.floor(x / scale) - edge;
    if (r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c)) px[y * w + x] = 0;
  }
  return png(w, w, 1, px);
}
