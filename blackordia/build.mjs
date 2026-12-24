// Lager dist/Blackordia.exe: Node.js for Windows med hele programmet inni. Kjør: npm install, så npm run build
import { build } from 'esbuild';
import { inject } from 'postject';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const base = `https://nodejs.org/dist/${process.version}/`, get = async f => { const r = await fetch(base + f); if (!r.ok) throw Error(`${f}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
mkdirSync('dist', { recursive: true });
await build({ entryPoints: ['src/bot.js'], bundle: true, platform: 'node', target: 'node22', format: 'cjs', outfile: 'dist/blackordia.cjs' });
writeFileSync('dist/sea.json', JSON.stringify({ main: 'dist/blackordia.cjs', output: 'dist/blackordia.blob', disableExperimentalSEAWarning: true }));
execFileSync(process.execPath, ['--experimental-sea-config', 'dist/sea.json'], { stdio: 'inherit' });
// Samme Node-versjon som bygger, kontrollert mot sjekksummen fra nodejs.org
const exe = await get('win-x64/node.exe'), want = (await get('SHASUMS256.txt')).toString().match(/^(\w+)\s+win-x64\/node\.exe$/m)[1];
if (createHash('sha256').update(exe).digest('hex') !== want) throw Error('Sjekksummen til node.exe stemmer ikke.');
writeFileSync('dist/Blackordia.exe', exe);
await inject('dist/Blackordia.exe', 'NODE_SEA_BLOB', readFileSync('dist/blackordia.blob'), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });
console.log('Ferdig: dist/Blackordia.exe');
