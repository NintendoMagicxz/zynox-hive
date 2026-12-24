// Lagring på PC-en: én mappe per Discord-bruker, kryptert med en nøkkel som ligger i samme datamappe.
import { mkdir, readFile, writeFile, rename, rm, readdir } from 'node:fs/promises';
import { createHmac, randomBytes } from 'node:crypto';
import { join } from 'node:path';

export async function openStores(dir) {
  const users = join(dir, 'brukere'), keyFile = join(dir, 'nokkel');
  await mkdir(users, { recursive: true, mode: 0o700 });
  let key;
  try { key = await readFile(keyFile); } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    await writeFile(keyFile, key = randomBytes(32), { mode: 0o600, flag: 'wx' });
  }
  if (key.length !== 32) throw Error('Nøkkelfilen i datamappen er skadet: ' + keyFile);
  return {
    list: async () => (await readdir(users)).filter(n => /^\d+$/.test(n)),
    code: uid => createHmac('sha256', key).update(uid).digest('base64'),
    open: uid => {
      if (!/^\d+$/.test(uid)) throw Error('Ugyldig bruker-ID');
      const home = join(users, uid), file = k => join(home, k + '.json');
      return {
        get: async k => { try { return JSON.parse(await readFile(file(k), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; } },
        // Skriver til en ny fil og bytter, så et strømbrudd ikke ødelegger den gamle.
        set: async (k, v) => { await mkdir(home, { recursive: true, mode: 0o700 }); await writeFile(file(k) + '.ny', JSON.stringify(v), { mode: 0o600 }); await rename(file(k) + '.ny', file(k)); },
        clear: () => rm(home, { recursive: true, force: true }),
      };
    },
  };
}
