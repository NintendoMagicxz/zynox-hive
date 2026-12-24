// QR-kode som PNG
import { deflateSync, crc32 } from 'node:zlib';
import qrcode from '../lib/qrcode.js';

export function qrPng(text, scale = 10, edge = 4) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), w = (n + 2 * edge) * scale, px = Buffer.alloc((w + 1) * w, 255);
  for (let y = 0; y < w; y++) {
    px[y * (w + 1)] = 0; // filter: ingen
    for (let x = 0; x < w; x++) {
      const r = Math.floor(y / scale) - edge, c = Math.floor(x / scale) - edge;
      if (r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c)) px[y * (w + 1) + 1 + x] = 0;
    }
  }
  const part = (type, data) => {
    const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(w, 4); head[8] = 8; // 8-bits gråtoner
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', deflateSync(px)), part('IEND', Buffer.alloc(0))]);
}
