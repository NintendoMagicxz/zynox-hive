#!/usr/bin/env node
/* TotA – hodeløs treningsmodus (ingen grafikk, maks fart).
 *
 *   node train.js                     500 kamper, alle CPU-kjerner
 *   node train.js --matches 10000     10 000 kamper
 *   node train.js --forever           kjør til du trykker Ctrl+C (x999999)
 *   node train.js --threads 4 --evolve 20 --seed 7
 *
 * Fortsetter automatisk fra results/league.json hvis den finnes (bruk --fresh for å starte på nytt).
 * Skriver: results/league.json (alle 10 AI-er + genomer + Elo), results/matches.csv, results/leaderboard.txt
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');
const T = require(path.join(__dirname, 'engine.js'));

if (!isMainThread) {
  // Arbeider-tråd: spiller kamper den får tilsendt
  parentPort.on('message', jobs => {
    const out = jobs.map(j => {
      const m = new T.Match({ seed: j.seed, roster: j.roster });
      const s = m.runToEnd();
      return { id: j.id, winner: s.winner, time: s.time, timedOut: s.timedOut, stats: s.stats, heroes: s.heroes };
    });
    parentPort.postMessage(out);
  });
  return;
}

// ---------- argumenter ----------
const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : def; };
const FOREVER = !!arg('forever', false);
const TOTAL = FOREVER ? Infinity : parseInt(arg('matches', 500), 10);
const THREADS = Math.max(1, parseInt(arg('threads', Math.max(1, os.cpus().length - 1)), 10));
const EVOLVE = parseInt(arg('evolve', 20), 10);
const SEED = parseInt(arg('seed', 7), 10);
const OUT = path.join(__dirname, 'results');
fs.mkdirSync(OUT, { recursive: true });
const LEAGUE_FILE = path.join(OUT, 'league.json');
const CSV = path.join(OUT, 'matches.csv');

// ---------- liga ----------
let L = T.createLeague(SEED);
if (!arg('fresh', false) && fs.existsSync(LEAGUE_FILE)) {
  const saved = JSON.parse(fs.readFileSync(LEAGUE_FILE, 'utf8'));
  L.agents = saved.agents; L.matches = saved.matches; L.round = saved.round; L.history = saved.history || [];
  L.rng = T.mulberry32(SEED + L.matches);
  console.log(`Fortsetter liga: ${L.matches} kamper spilt fra før.`);
}
if (!fs.existsSync(CSV) || arg('fresh', false)) fs.writeFileSync(CSV, 'match,seed,winner,time_s,timed_out,solari_team,lumen_team,solari_kills,lumen_kills,solari_towers,lumen_towers\n');

function save() {
  const data = { matches: L.matches, round: L.round, agents: L.agents.map(a => ({ ...a, genome: T.roundG(a.genome), elo: +a.elo.toFixed(1) })), history: L.history.slice(-500) };
  fs.writeFileSync(LEAGUE_FILE, JSON.stringify(data, null, 2));
  // samme data som JS, så index.html (åpnet fra disk) kan laste de trente AI-ene
  fs.writeFileSync(path.join(OUT, 'league.js'), 'window.TOTA_LEAGUE = ' + JSON.stringify(data) + ';\n');
  const rows = L.agents.slice().sort((a, b) => b.elo - a.elo).map((a, i) =>
    `${String(i + 1).padStart(2)}. ${a.name.padEnd(18)} Elo ${a.elo.toFixed(0).padStart(5)}   seire ${String(a.wins).padStart(6)}/${String(a.games).padEnd(6)} (${a.games ? (100 * a.wins / a.games).toFixed(1) : '0.0'}%)  gen ${a.gen}`);
  fs.writeFileSync(path.join(OUT, 'leaderboard.txt'), `TotA – AI-liga etter ${L.matches} kamper\n\n` + rows.join('\n') + '\n');
}

// ---------- kjør ----------
const workers = Array.from({ length: THREADS }, () => new Worker(__filename));
let stop = false;
process.on('SIGINT', () => { if (stop) process.exit(1); stop = true; console.log('\nStopper etter denne runden og lagrer …'); });

function makeJob(id) {
  const idx = L.agents.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(L.rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const teams = [idx.slice(0, 5), idx.slice(5, 10)];
  return { id, seed: Math.floor(L.rng() * 1e9), teams, roster: teams.map(t => t.map(i => ({ agent: L.agents[i].name, genome: L.agents[i].genome }))) };
}
function runBatch(jobs) {
  const per = Math.ceil(jobs.length / workers.length);
  return Promise.all(workers.map((w, k) => new Promise(res => {
    const mine = jobs.slice(k * per, (k + 1) * per);
    if (!mine.length) return res([]);
    w.once('message', res); w.postMessage(mine);
  }))).then(parts => parts.flat());
}

(async () => {
  console.log(`TotA AI-trening · ${THREADS} tråder · ${FOREVER ? 'uendelig (Ctrl+C for å stoppe)' : TOTAL + ' kamper'} · evolusjon hver ${EVOLVE}. kamp`);
  const t0 = Date.now(); let played = 0;
  while (!stop && played < TOTAL) {
    // én batch = EVOLVE kamper (samme genomer), så evolusjon
    const n = Math.min(EVOLVE, TOTAL - played);
    const jobs = Array.from({ length: n }, (_, i) => makeJob(L.matches + i + 1));
    const results = await runBatch(jobs);
    results.sort((a, b) => a.id - b.id);
    let csv = '';
    for (const r of results) {
      const j = jobs.find(x => x.id === r.id);
      T.leagueRecord(L, j.teams, r.winner);
      csv += [L.matches, j.seed, T.TEAM_NAMES[r.winner], r.time, r.timedOut ? 1 : 0,
        j.teams[0].map(i => L.agents[i].name).join('|'), j.teams[1].map(i => L.agents[i].name).join('|'),
        r.stats[0].kills, r.stats[1].kills, r.stats[0].towers, r.stats[1].towers].join(',') + '\n';
    }
    fs.appendFileSync(CSV, csv);
    played += n;
    if (n === EVOLVE) T.leagueEvolve(L);
    save();
    const rate = played / ((Date.now() - t0) / 1000);
    const top = L.agents.slice().sort((a, b) => b.elo - a.elo).slice(0, 3).map(a => `${a.name} ${a.elo.toFixed(0)}`).join('  ');
    process.stdout.write(`\r${L.matches} kamper · ${rate.toFixed(1)} kamper/s · topp: ${top}      `);
  }
  console.log('\n\n' + fs.readFileSync(path.join(OUT, 'leaderboard.txt'), 'utf8'));
  console.log(`Lagret i ${OUT}`);
  workers.forEach(w => w.terminate());
})();
