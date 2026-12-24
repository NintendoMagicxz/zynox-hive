// Lastes inn før Blackordia.exe i røyktesten: later som om Discord svarer, og at en bruker lager en ID og ber om å få se den.
const real = fetch, json = x => new Response(JSON.stringify(x));
globalThis.fetch = async (u, o) => {
  u = String(u); if (!u.startsWith('https://discord.com/')) return real(u, o);
  if (u.endsWith('/@me')) return json({ id: '1', name: 'Test', owner: { id: '42' } });
  if (u.endsWith('/gateway/bot')) return json({ url: 'wss://gateway' });
  if (o.method === 'PATCH') { const m = JSON.parse(o.body).content.match(/ID er \*\*([\d ]{15})\*\*/); if (m) { console.log('LAGET ' + m[1].length); ws.ask({ type: 2, data: { name: 'blackordia', options: [{ name: 'id' }] } }); } }
  if (o.body instanceof FormData) { console.log('QR ' + (o.body.get('files[0]').size > 200)); console.log('RØYKTEST OK'); setTimeout(() => process.exit(0), 200); }
  return json({ id: '5' });
};
let ws;
globalThis.WebSocket = class extends EventTarget {
  readyState = 1;
  constructor() { super(); ws = this; setTimeout(() => this.in({ op: 10, d: { heartbeat_interval: 4e4 } }), 50); }
  in(o) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(o) })); }
  ask(d) { this.in({ op: 0, s: 2, t: 'INTERACTION_CREATE', d: { id: '7', token: 'z', user: { id: '42' }, ...d } }); }
  send(x) { if (JSON.parse(x).op === 2) { this.in({ op: 0, s: 1, t: 'READY', d: { session_id: 's', resume_gateway_url: 'wss://r' } }); this.ask({ type: 3, data: { custom_id: 'lag' } }); } }
  close() {}
};
