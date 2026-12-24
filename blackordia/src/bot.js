// Starter Blackordia: node src/bot.js, eller Blackordia.exe
import { createServer } from 'node:net';
import { existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { httpRelay } from '../lib/client.js';
import { Relay } from '../lib/relay.js';
import { discordApi, Gateway } from './gateway.js';
import { Blackordia } from './blackordia.js';
import { COMMANDS } from './commands.js';
import { openStores } from './store.js';

const ask = async q => { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
// Vinduet lukker seg når programmet slutter, så feilen må kunne leses først.
const quit = async msg => { console.error('\n' + msg); if (process.stdin.isTTY && process.platform === 'win32') await ask('\nTrykk Enter for å lukke.'); process.exit(1); };

async function main() {
  process.title = 'Blackordia';
  if (!globalThis.WebSocket) return quit('Blackordia trenger Node.js 22 eller nyere: https://nodejs.org');
  const dir = process.env.BLACKORDIA_DATA || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'blackordia');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const envFile = join(dir, 'innstillinger.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  // Bare ett program om gangen, ellers svarer begge på alt.
  await new Promise(ok => createServer().on('error', () => quit('Blackordia kjører allerede.')).listen(Number(process.env.BLACKORDIA_PORT) || 8788, '127.0.0.1', ok));

  let token = process.env.DISCORD_TOKEN?.trim(), isNew = false;
  if (!token) {
    if (!process.stdin.isTTY) return quit('DISCORD_TOKEN mangler. Se README.md.');
    console.log('Velkommen til Blackordia.\n\n1. Åpne https://discord.com/developers/applications\n2. Trykk New Application og kall det Blackordia\n3. Gå til Bot, trykk Reset Token og kopier tokenet\n');
    token = await ask('Lim inn tokenet her og trykk Enter: '); isNew = true;
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return quit('Det ser ikke ut som et bot-token.');
  }
  const api = discordApi(token);
  let app, gate;
  try { app = await api('GET', '/applications/@me'); gate = await api('GET', '/gateway/bot'); } catch (e) {
    return quit(e.status === 401 ? 'Discord godtok ikke tokenet. Lag et nytt' + (isNew ? ' og prøv igjen.' : ', og slett ' + envFile) : 'Fikk ikke kontakt med Discord: ' + e.message);
  }
  if (isNew) {
    // Vi erstatter alle kommandoene til programmet vi logger inn som. Tokenet til en annen bot ville ødelagt den.
    const old = await api('GET', `/applications/${app.id}/commands`);
    if (old.some(c => !COMMANDS.some(x => x.name === c.name))) return quit(`Dette er tokenet til «${app.name}», som allerede har egne kommandoer. Lag et eget program for Blackordia.`);
    appendFileSync(envFile, `DISCORD_TOKEN=${token}\n`, { mode: 0o600 });
    console.log('\nTokenet er lagret i ' + envFile + '. Del det aldri med noen.');
  }

  // Meldingstjeneren kjører inne i programmet. Med HVISK_URL brukes en Hvisk-server i stedet, så folk i nettutgaven også kan nås.
  let relay;
  if (process.env.HVISK_URL) relay = httpRelay(process.env.HVISK_URL.replace(/\/+$/, '') + '/api');
  else { const own = new Relay(); setInterval(() => own.sweep(), 60e3); relay = req => own.handle(req); }
  const owners = [app.team?.owner_user_id || app.owner?.id].filter(Boolean);
  const bot = new Blackordia({ api, relay, stores: await openStores(dir), owners });
  bot.app = app.id;
  await bot.load(); bot.startClock();
  await api('PUT', `/applications/${app.id}/commands`, COMMANDS);

  const gateway = new Gateway({
    token, url: gate.url, onFatal: quit,
    onEvent: (t, d) => {
      if (t === 'READY') console.log('\nBlackordia er på nett. Lukk vinduet for å stoppe.');
      if (t === 'INTERACTION_CREATE') bot.handle(d);
    },
  });
  gateway.connect();
  console.log(`\nLegg Blackordia til i en Discord-server:\nhttps://discord.com/oauth2/authorize?client_id=${app.id}&scope=bot+applications.commands&permissions=0`);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { gateway.stop(); await bot.stop(); process.exit(0); });
}
main().catch(e => quit('Blackordia stoppet: ' + e.message));
