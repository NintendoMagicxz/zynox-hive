// Skriver PNG. channels: 1 for gråtoner, 3 for farger
import { deflateSync, crc32 } from 'node:zlib';

export function png(w, h, channels, px) {
  const line = w * channels, raw = Buffer.alloc((line + 1) * h); // første byte i hver linje er filteret: ingen
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * line, (y + 1) * line), y * (line + 1) + 1);
  const part = (type, data) => {
    const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4, 'latin1'); data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = channels === 3 ? 2 : 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]);
}
