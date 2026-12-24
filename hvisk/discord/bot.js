// Starter Hvisk-boten for Discord: node discord/bot.js
import { createServer } from 'node:net';
import { existsSync, appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { httpRelay } from '../public/client.js';
import { discordApi, Gateway } from './gateway.js';
import { HviskBot, COMMANDS } from './hvisk-bot.js';
import { openStores } from './store.js';

const quit = msg => { console.error(msg); process.exit(1); };
if (!globalThis.WebSocket) quit('Boten trenger Node.js 22 eller nyere: https://nodejs.org');

const envFile = fileURLToPath(new URL('.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
let token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  if (!process.stdin.isTTY) quit('DISCORD_TOKEN mangler. Se discord/README.md.');
  console.log('Lag en bot på https://discord.com/developers/applications (New Application, så Bot, så Reset Token).');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  token = (await rl.question('Lim inn bot-tokenet her og trykk Enter: ')).trim(); rl.close();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) quit('Det ser ikke ut som et bot-token.');
}

// Bare én bot om gangen, ellers svarer begge på alt.
const guard = createServer().on('error', () => quit('Boten kjører allerede.'));
await new Promise(ok => guard.listen(Number(process.env.HVISK_DISCORD_PORT) || 8788, '127.0.0.1', ok));

const api = discordApi(token);
let app, gate;
try { app = await api('GET', '/applications/@me'); gate = await api('GET', '/gateway/bot'); } catch (e) {
  quit(e.status === 401 ? 'Discord godtok ikke bot-tokenet. Lag et nytt, og rett eller slett ' + envFile : 'Fikk ikke kontakt med Discord: ' + e.message);
}
if (!process.env.DISCORD_TOKEN) { appendFileSync(envFile, `DISCORD_TOKEN=${token}\n`, { mode: 0o600 }); console.log('Tokenet er lagret i ' + envFile + '. Del det aldri med noen.'); }

const dir = process.env.HVISK_DISCORD_DATA || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'hvisk-discord');
const url = (process.env.HVISK_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const bot = new HviskBot({ api, relay: httpRelay(url + '/api'), stores: await openStores(dir) });
bot.app = app.id;
await bot.load(); bot.startClock();
await api('PUT', `/applications/${app.id}/commands`, COMMANDS);

const gateway = new Gateway({
  token, url: gate.url, onFatal: quit,
  onEvent: (t, d) => {
    if (t === 'READY') console.log('Boten er på nett. Lukk vinduet for å stoppe den.');
    if (t === 'INTERACTION_CREATE') bot.handle(d);
  },
});
gateway.connect();
console.log(`Legg boten til i en Discord-server: https://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=0`);
await fetch(url).catch(() => console.log(`Hvisk svarer ikke på ${url} ennå. Start den, så kobler boten seg til selv.`));

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { gateway.stop(); await bot.stop(); process.exit(0); });
