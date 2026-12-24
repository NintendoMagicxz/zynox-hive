// Hvisk-server uten avhengigheter: node server.js
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { Relay } from './public/relay.js';

const PORT = process.env.PORT || 8787, HOST = process.env.HOST || '127.0.0.1', MAX = 3e6;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const files = Object.fromEntries(['index.html', 'main.js', 'client.js', 'crypto.js', 'ui.js', 'style.css', 'page.css']
  .map(f => ['/' + f, { type: TYPES[f.split('.').pop()], data: readFileSync(new URL('public/' + f, import.meta.url)) }]));
files['/'] = files['/index.html'];
const HEAD = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'strict-transport-security': 'max-age=31536000',
};
const relay = new Relay();
setInterval(() => relay.sweep(), 60e3).unref();

const server = http.createServer(async (req, res) => {
  const reply = (code, type, data) => { res.writeHead(code, { ...HEAD, 'content-type': type }); res.end(data); };
  const json = (code, o) => reply(code, 'application/json', JSON.stringify(o));
  const path = req.url.split('?')[0];
  if (req.method === 'GET') { const f = files[path]; return f ? reply(200, f.type, f.data) : reply(404, 'text/plain', 'Ikke funnet'); }
  if (req.method !== 'POST' || path !== '/api') return json(405, { error: 'bad-request' });
  try {
    let n = 0; const parts = [];
    for await (const c of req) { if ((n += c.length) > MAX) { json(413, { error: 'too-big' }); return req.destroy(); } parts.push(c); }
    json(200, await relay.handle(JSON.parse(Buffer.concat(parts))));
  } catch (e) { if (!res.headersSent) json(400, { error: e.code && relayCode(e.code) || 'bad-request' }); }
});
const relayCode = c => /^[a-z-]+$/.test(c) && c;
server.listen(PORT, HOST, () => console.log(`Hvisk kjører på http://localhost:${PORT}`));
