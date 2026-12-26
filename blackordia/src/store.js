// Lagring på PC-en: én mappe per Discord-bruker, kryptert med en nøkkel som ligger i samme datamappe.
import { mkdir, readFile, writeFile, rename, rm, readdir } from 'node:fs/promises';
import { createHmac, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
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
  // Innlegg i nærheten: én kryptert fil per innlegg.
  const feedDir = join(dir, 'naer'), feedKey = createHmac('sha256', key).update('naer').digest();
  const feedFile = id => { if (!/^[\w-]+$/.test(id)) throw Error('Ugyldig innlegg'); return join(feedDir, id + '.bin'); };
  const feed = {
    all: async () => {
      await mkdir(feedDir, { recursive: true, mode: 0o700 });
      return (await readdir(feedDir)).filter(n => n.endsWith('.bin')).map(n => n.slice(0, -4));
    },
    get: async id => {
      const b = await readFile(feedFile(id)), d = createDecipheriv('aes-256-gcm', feedKey, b.subarray(0, 12)).setAAD(Buffer.from(id)).setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString());
    },
    set: async (id, obj) => {
      const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', feedKey, iv).setAAD(Buffer.from(id));
      const ct = Buffer.concat([c.update(JSON.stringify(obj)), c.final()]), f = feedFile(id);
      await mkdir(feedDir, { recursive: true, mode: 0o700 });
      await writeFile(f + '.ny', Buffer.concat([iv, c.getAuthTag(), ct]), { mode: 0o600 }); await rename(f + '.ny', f);
    },
    del: id => rm(feedFile(id), { force: true }),
  };
  return {
    feed,
    list: async () => (await readdir(users)).filter(n => /^\d+$/.test(n)),
    code: uid => createHmac('sha256', key).update(uid).digest('base64'),
    open: uid => {
      if (!/^\d+$/.test(uid)) throw Error('Ugyldig bruker-ID');
      const home = join(users, uid), old = home + '.skadet', file = k => join(home, k + '.json');
      return {
        get: async k => { try { return JSON.parse(await readFile(file(k), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return undefined; throw e; } },
        // Skriver til en ny fil og bytter, så et strømbrudd ikke ødelegger den gamle.
        set: async (k, v) => { await mkdir(home, { recursive: true, mode: 0o700 }); await writeFile(file(k) + '.ny', JSON.stringify(v), { mode: 0o600, flush: true }); await rename(file(k) + '.ny', file(k)); },
        aside: async () => { await rm(old, { recursive: true, force: true }); await rename(home, old); },
        clear: async () => { for (const d of [home, old]) await rm(d, { recursive: true, force: true }); },
      };
    },
  };
}
