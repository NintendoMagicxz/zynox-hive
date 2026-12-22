import { Client, browserStore, httpRelay } from './client.js';
import { mount } from './ui.js';

const root = document.getElementById('app'), say = t => document.getElementById('start').textContent = t;
if (!window.isSecureContext) say('Kryptering krever HTTPS. Åpne siden med https:// eller på localhost.');
else navigator.locks.request('hvisk', { ifAvailable: true }, async lock => {
  if (!lock) return say('Hvisk er allerede åpen i en annen fane.');
  navigator.storage?.persist?.();
  const client = new Client(httpRelay(), browserStore());
  mount(root, client);
  // Skjul innholdet når vinduet mister fokus, og lås etter tre minutter uten bruk.
  let last = Date.now();
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => last = Date.now(), true);
  addEventListener('blur', () => root.classList.add('cover'));
  addEventListener('focus', () => root.classList.remove('cover'));
  setInterval(() => { if (client.s && Date.now() - last > 180e3) client.lock(); }, 5000);
  return new Promise(() => {}); // hold låsen så lenge fanen er åpen
}).catch(() => say('Nettleseren lar ikke Hvisk lagre data. Slå av privat modus eller prøv en annen nettleser.'));
