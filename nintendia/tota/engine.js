/* TotA – Towers of the Akkani
 * Original MOBA-simulering i Nintendia/Akkani-universet.
 * Deterministisk motor (seedet RNG) som kjører både i nettleser og Node.
 * Ingen grafikk her: bare regler, enheter, bot-AI og kamp-loop.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TotA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- RNG ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- Kart ----------
  // Verden 1000x1000. Lag 0 = SOLARI (gull, nede til venstre). Lag 1 = LUMEN (cyan, oppe til høyre).
  const SIZE = 1000;
  const BASE = [{ x: 90, y: 910 }, { x: 910, y: 90 }];
  // Lanes fra lag 0 sin base til lag 1 sin base.
  const LANES = {
    nord: [{ x: 90, y: 910 }, { x: 110, y: 200 }, { x: 200, y: 110 }, { x: 910, y: 90 }],
    midt: [{ x: 90, y: 910 }, { x: 500, y: 500 }, { x: 910, y: 90 }],
    sor:  [{ x: 90, y: 910 }, { x: 800, y: 890 }, { x: 890, y: 800 }, { x: 910, y: 90 }],
  };
  const LANE_NAMES = ['nord', 'midt', 'sor'];
  const TEAM_SIZE = 5;
  const SLOT_LANES = ['midt', 'nord', 'sor', 'nord', 'sor']; // 1-2-2
  const TEAM_NAMES = ['SOLARI', 'LUMEN'];
  const TEAM_COLORS = ['#E8B84A', '#7FD3FF'];

  function lanePath(lane, team) {
    const p = LANES[lane];
    return team === 0 ? p : p.slice().reverse();
  }
  function pointAlong(path, t) { // t i [0,1] etter lengde
    let total = 0; const seg = [];
    for (let i = 1; i < path.length; i++) { const d = dist(path[i - 1], path[i]); seg.push(d); total += d; }
    let want = t * total;
    for (let i = 0; i < seg.length; i++) {
      if (want <= seg[i]) { const f = want / seg[i]; return { x: path[i].x + (path[i + 1].x - path[i].x) * f, y: path[i].y + (path[i + 1].y - path[i].y) * f }; }
      want -= seg[i];
    }
    return { x: path[path.length - 1].x, y: path[path.length - 1].y };
  }
  function dist(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }

  // ---------- Helter (originale) ----------
  const HEROES = {
    vokter:   { name: 'Akkani-Vokteren', role: 'Tank',      hp: 720, dmg: 38, range: 28,  speed: 30, as: 1.1, ability: { kind: 'stun',   cd: 12, radius: 70,  dmg: 90,  dur: 1.6 } },
    timemage: { name: 'Timeglass-Magiker', role: 'Magiker', hp: 460, dmg: 30, range: 120, speed: 31, as: 1.3, ability: { kind: 'nuke',   cd: 8,  range: 170, dmg: 210 } },
    zynox:    { name: 'Zynox-Jeger',     role: 'Snikmorder', hp: 520, dmg: 52, range: 26,  speed: 36, as: 0.9, ability: { kind: 'dash',   cd: 10, range: 160, dmg: 170 } },
    lume:     { name: 'Lumé-Healer',     role: 'Støtte',    hp: 480, dmg: 26, range: 110, speed: 31, as: 1.3, ability: { kind: 'heal',   cd: 11, radius: 140, amount: 180 } },
    gullsmed: { name: 'Gullsmeden',      role: 'Bråkmaker', hp: 640, dmg: 44, range: 30,  speed: 32, as: 1.0, ability: { kind: 'shield', cd: 14, amount: 220, dur: 4 } },
    stjerne:  { name: 'Stjerneskytteren', role: 'Skytter',  hp: 440, dmg: 46, range: 150, speed: 31, as: 1.0, ability: { kind: 'volley', cd: 9,  range: 180, dmg: 110, targets: 3 } },
  };
  const HERO_IDS = Object.keys(HEROES);

  // ---------- Bot-genom (det AI-en trener) ----------
  const GENOME_KEYS = ['aggression', 'retreatHp', 'heroFocus', 'lastHitBias', 'towerCaution', 'pushBias', 'abilityEager', 'groupUp'];
  function defaultGenome() {
    return { aggression: 0.5, retreatHp: 0.3, heroFocus: 0.5, lastHitBias: 0.5, towerCaution: 0.5, pushBias: 0.5, abilityEager: 0.5, groupUp: 0.3 };
  }
  function randomGenome(rng) { const g = {}; for (const k of GENOME_KEYS) g[k] = rng(); return g; }
  function mutateGenome(g, rng, sigma) {
    const n = {};
    for (const k of GENOME_KEYS) {
      // Box-Muller
      const u = Math.max(1e-9, rng()), v = rng();
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      n[k] = Math.min(1, Math.max(0, g[k] + z * sigma));
    }
    return n;
  }

  // ---------- Konstanter ----------
  const DT = 0.2;                 // sekunder per tick
  const WAVE_EVERY = 30;          // sek
  const MAX_TIME = 30 * 60;       // 30 min spilltid
  const RESPAWN_BASE = 6;
  const TOWER = { hp: 1200, dmg: 90, range: 120, as: 1.0 };
  const NEXUS = { hp: 2400, dmg: 80, range: 130, as: 1.0 };
  const CREEP_MELEE = { hp: 260, dmg: 18, range: 24, speed: 26, as: 1.0, gold: 22, xp: 40 };
  const CREEP_RANGED = { hp: 180, dmg: 24, range: 100, speed: 26, as: 1.2, gold: 30, xp: 50 };

  class Match {
    constructor(opts) {
      opts = opts || {};
      this.seed = opts.seed >>> 0 || 1;
      this.rng = mulberry32(this.seed);
      this.t = 0; this.tick = 0; this.nextWave = 0;
      this.ents = []; this.nextId = 1;
      this.winner = -1; this.over = false;
      this.events = []; this.keepEvents = !!opts.keepEvents;
      this.stats = [{ kills: 0, towers: 0, gold: 0, lastHits: 0 }, { kills: 0, towers: 0, gold: 0, lastHits: 0 }];
      this.controlled = opts.controlled || null; // {team, slot} for menneskelig spiller
      // opts.roster = [[{agent, genome, hid?}, ...5], [...5]] – én AI-agent per helt (5 mot 5)
      const roster = opts.roster || [0, 1].map(t => Array.from({ length: TEAM_SIZE }, (_, i) => ({ agent: `${TEAM_NAMES[t]}-bot${i + 1}`, genome: (t ? opts.genomeB : opts.genomeA) || defaultGenome() })));
      this._buildStructures();
      for (let team = 0; team < 2; team++) {
        const picks = this._pick(roster[team].length);
        roster[team].forEach((r, i) => this._spawnHero(team, r.hid || picks[i], SLOT_LANES[i % SLOT_LANES.length], i, r));
      }
    }
    _pick(n) { const pool = HERO_IDS.slice(); const out = []; for (let i = 0; i < n; i++) out.push(pool.splice(Math.floor(this.rng() * pool.length), 1)[0]); return out; }
    _add(e) { e.id = this.nextId++; e.alive = true; e.cd = 0; e.atkCd = 0; e.stun = 0; e.shield = 0; e.shieldT = 0; this.ents.push(e); return e; }
    _log(msg) { if (this.keepEvents) { this.events.push({ t: this.t, msg }); if (this.events.length > 60) this.events.shift(); } }

    _buildStructures() {
      for (let team = 0; team < 2; team++) {
        for (const lane of LANE_NAMES) {
          const path = lanePath(lane, team);
          for (const [tier, frac] of [[2, 0.12], [1, 0.32]]) {
            const p = pointAlong(path, frac);
            this._add({ type: 'tower', team, lane, tier, x: p.x, y: p.y, hp: TOWER.hp, maxHp: TOWER.hp, dmg: TOWER.dmg, range: TOWER.range, as: TOWER.as, r: 14 });
          }
        }
        const b = BASE[team];
        this._add({ type: 'nexus', team, x: b.x + (team ? -55 : 55), y: b.y + (team ? 55 : -55), hp: NEXUS.hp, maxHp: NEXUS.hp, dmg: NEXUS.dmg, range: NEXUS.range, as: NEXUS.as, r: 24 });
      }
    }
    _spawnHero(team, hid, lane, slot, r) {
      const d = HEROES[hid]; const b = BASE[team];
      return this._add({ type: 'hero', hid, team, lane, slot, name: d.name, agent: r.agent, genome: r.genome || defaultGenome(), x: b.x, y: b.y, hp: d.hp, maxHp: d.hp, baseHp: d.hp, dmg: d.dmg, baseDmg: d.dmg, range: d.range, speed: d.speed, as: d.as, r: 9,
        level: 1, xp: 0, gold: 0, kills: 0, deaths: 0, lastHits: 0, respawn: 0, ability: d.ability, cmd: null });
    }
    _spawnWave() {
      for (let team = 0; team < 2; team++) for (const lane of LANE_NAMES) {
        const path = lanePath(lane, team);
        const kinds = [CREEP_MELEE, CREEP_MELEE, CREEP_MELEE, CREEP_RANGED];
        // creeps blir litt sterkere over tid
        const scale = 1 + this.t / 420;
        kinds.forEach((k, i) => {
          const p = pointAlong(path, 0.02);
          this._add({ type: 'creep', ranged: k === CREEP_RANGED, team, lane, path, wp: 1, x: p.x + (i - 1.5) * 6, y: p.y + (i % 2) * 6,
            hp: k.hp * scale, maxHp: k.hp * scale, dmg: k.dmg * scale, range: k.range, speed: k.speed, as: k.as, gold: k.gold, xp: k.xp, r: 5 });
        });
      }
      this._log('Ny creep-bølge');
    }

    // ---------- Hjelpere ----------
    _teamList(team) {
      if (this._tlTick !== this.tick) { this._tl = [[], []]; for (const o of this.ents) if (o.alive) this._tl[o.team].push(o); this._tlTick = this.tick; this._protCache = new Map(); }
      return this._tl[team];
    }
    enemiesNear(e, radius, filter) {
      const out = [], r2 = radius * radius, ex = e.x, ey = e.y;
      for (const o of this._teamList(1 - e.team)) { const dx = o.x - ex, dy = o.y - ey; if (dx * dx + dy * dy <= r2 && o.alive && (!filter || filter(o))) out.push(o); }
      return out;
    }
    alliesNear(e, radius, filter) {
      const out = [], r2 = radius * radius, ex = e.x, ey = e.y;
      for (const o of this._teamList(e.team)) { if (o === e) continue; const dx = o.x - ex, dy = o.y - ey; if (dx * dx + dy * dy <= r2 && o.alive && (!filter || filter(o))) out.push(o); }
      return out;
    }
    nearest(e, list) { let best = null, bd = 1e9; for (const o of list) { const d = dist(e, o); if (d < bd) { bd = d; best = o; } } return best; }
    moveToward(e, p, speed) {
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.sqrt(dx * dx + dy * dy);
      const step = speed * DT * 2.2; // 2.2 = kartskala
      if (d <= step) { e.x = p.x; e.y = p.y; return true; }
      e.x += dx / d * step; e.y += dy / d * step; return false;
    }
    damage(src, tgt, amount) {
      if (!tgt.alive) return;
      if (tgt.shield > 0) { const a = Math.min(tgt.shield, amount); tgt.shield -= a; amount -= a; }
      // tårn tar mindre fra creeps og helter uten creep-dekning (backdoor-beskyttelse)
      if ((tgt.type === 'tower' || tgt.type === 'nexus') && src.type === 'hero') {
        // ingen creeps fra angriperens lag i nærheten → halv skade (backdoor-beskyttelse)
        if (this.enemiesNear(tgt, 160, o => o.type === 'creep').length === 0) amount *= 0.5;
      }
      tgt.hp -= amount;
      if (tgt.hp <= 0) this._kill(src, tgt);
    }
    _kill(src, tgt) {
      tgt.alive = false; tgt.hp = 0;
      const killerHero = src.type === 'hero' ? src : null;
      if (tgt.type === 'creep') {
        if (killerHero) { killerHero.gold += tgt.gold; killerHero.lastHits++; this.stats[killerHero.team].lastHits++; this.stats[killerHero.team].gold += tgt.gold; }
        for (const h of this.enemiesNear(tgt, 200, o => o.type === 'hero')) this._xp(h, tgt.xp / 2);
      } else if (tgt.type === 'hero') {
        tgt.deaths++; tgt.respawn = RESPAWN_BASE + tgt.level * 1.5 + this.t / 60; tgt.alive = false;
        const bounty = 120 + tgt.level * 15;
        this.stats[1 - tgt.team].kills++;
        if (killerHero) { killerHero.kills++; killerHero.gold += bounty; this.stats[killerHero.team].gold += bounty; }
        for (const h of this.enemiesNear(tgt, 250, o => o.type === 'hero')) this._xp(h, 100 + tgt.level * 20);
        this._log(`${killerHero ? killerHero.agent + ' (' + killerHero.name + ')' : 'Tårn/creep'} tok ut ${tgt.agent} (${tgt.name})`);
      } else if (tgt.type === 'tower') {
        this.stats[1 - tgt.team].towers++;
        for (const h of this.ents) if (h.type === 'hero' && h.team !== tgt.team) { h.gold += 150; this.stats[h.team].gold += 150; }
        this._log(`${TEAM_NAMES[1 - tgt.team]} knuste et tårn i ${tgt.lane}`);
      } else if (tgt.type === 'nexus') {
        this.winner = 1 - tgt.team; this.over = true;
        this._log(`${TEAM_NAMES[this.winner]} knuste Timeglass-kjernen og VANT!`);
      }
    }
    _xp(h, amount) {
      h.xp += amount;
      while (h.level < 18 && h.xp >= h.level * 200) {
        h.xp -= h.level * 200; h.level++;
        const frac = h.hp / h.maxHp;
        this._recalc(h); h.hp = h.maxHp * frac;
      }
    }
    _recalc(h) {
      const items = Math.floor(h.gold / 600); // gull blir "utstyr" automatisk
      h.maxHp = h.baseHp * (1 + 0.09 * (h.level - 1)) + items * 60;
      h.dmg = h.baseDmg * (1 + 0.07 * (h.level - 1)) + items * 6;
    }
    _protected(tgt) {
      if (tgt.type !== 'tower' && tgt.type !== 'nexus') return false;
      this._teamList(0);
      let v = this._protCache.get(tgt.id); if (v === undefined) { v = this._protectedRaw(tgt); this._protCache.set(tgt.id, v); }
      return v;
    }
    _protectedRaw(tgt) {
      // et tårn med tier 1 i samme lane må falle før tier 2; alle tier 2 i minst én lane før nexus
      if (tgt.type === 'tower' && tgt.tier === 2) return this.ents.some(o => o.alive && o.type === 'tower' && o.team === tgt.team && o.lane === tgt.lane && o.tier === 1);
      if (tgt.type === 'nexus') return !LANE_NAMES.some(l => !this.ents.some(o => o.alive && o.type === 'tower' && o.team === tgt.team && o.lane === l));
      return false;
    }
    tryAttack(e, tgt) {
      if (!tgt || !tgt.alive || this._protected(tgt)) return false;
      if (dist(e, tgt) > e.range + tgt.r) return false;
      if (e.atkCd <= 0) { this.damage(e, tgt, e.dmg); e.atkCd = e.as; e.lastTarget = tgt.id; e.flash = 0.15; }
      return true;
    }

    // ---------- Evner ----------
    castAbility(h, target) {
      const a = h.ability; if (h.cd > 0 || !a) return false;
      const pw = 1 + 0.08 * (h.level - 1);
      if (a.kind === 'stun') {
        const hit = this.enemiesNear(h, a.radius, o => o.type === 'hero' || o.type === 'creep');
        if (!hit.length) return false;
        for (const o of hit) { this.damage(h, o, a.dmg * pw); o.stun = a.dur; }
      } else if (a.kind === 'nuke') {
        if (!target || dist(h, target) > a.range) return false; this.damage(h, target, a.dmg * pw);
      } else if (a.kind === 'dash') {
        if (!target || dist(h, target) > a.range) return false;
        const d = dist(h, target); h.x += (target.x - h.x) * (1 - 20 / d); h.y += (target.y - h.y) * (1 - 20 / d);
        this.damage(h, target, a.dmg * pw);
      } else if (a.kind === 'heal') {
        const al = this.alliesNear(h, a.radius, o => o.type === 'hero').concat([h]);
        if (!al.some(o => o.hp < o.maxHp * 0.75)) return false;
        for (const o of al) o.hp = Math.min(o.maxHp, o.hp + a.amount * pw);
      } else if (a.kind === 'shield') {
        h.shield = a.amount * pw; h.shieldT = a.dur;
      } else if (a.kind === 'volley') {
        const tg = this.enemiesNear(h, a.range, o => o.type === 'hero' || o.type === 'creep').sort((x, y) => x.hp - y.hp).slice(0, a.targets);
        if (!tg.length) return false;
        for (const o of tg) this.damage(h, o, a.dmg * pw);
      }
      h.cd = a.cd; h.castFx = { kind: a.kind, t: 0.4 }; return true;
    }

    // ---------- Bot-hjerne for helter ----------
    heroBrain(h) {
      const g = h.genome;
      const base = BASE[h.team];
      const hpFrac = h.hp / h.maxHp;
      // 1) Retrett
      if (h.retreating) { if (hpFrac > 0.95) h.retreating = false; else { this.moveToward(h, base, h.speed); return; } }
      if (hpFrac < 0.1 + g.retreatHp * 0.45) { h.retreating = true; this.moveToward(h, base, h.speed); return; }

      const sight = 200;
      const enemies = this.enemiesNear(h, sight);
      const eHeroes = enemies.filter(o => o.type === 'hero');
      const eCreeps = enemies.filter(o => o.type === 'creep');
      const eTowers = enemies.filter(o => (o.type === 'tower' || o.type === 'nexus') && !this._protected(o));
      const myCreepsNear = this.alliesNear(h, 180, o => o.type === 'creep');
      const allyHeroes = this.alliesNear(h, 220, o => o.type === 'hero');

      // trussel fra tårn: står vi innenfor fiendtlig tårn uten creep-dekning?
      const dangerTower = this._teamList(1 - h.team).find(o => o.alive && (o.type === 'tower' || o.type === 'nexus') && dist(h, o) < o.range + 20);
      const towerTanked = dangerTower && this.alliesNear(dangerTower, dangerTower.range, o => o.type === 'creep' && o.team === h.team).length > 0;

      // 2) Evner
      if (h.cd <= 0) {
        const eager = g.abilityEager;
        const tgtHero = this.nearest(h, eHeroes);
        if (h.ability.kind === 'heal') { if (allyHeroes.concat([h]).some(o => o.hp < o.maxHp * (0.4 + eager * 0.4))) this.castAbility(h); }
        else if (h.ability.kind === 'shield') { if (eHeroes.length && (hpFrac < 0.4 + eager * 0.5)) this.castAbility(h); }
        else if (h.ability.kind === 'stun') { if (this.enemiesNear(h, h.ability.radius, o => o.type === 'hero').length || (eager > 0.7 && this.enemiesNear(h, h.ability.radius, o => o.type === 'creep').length >= 3)) this.castAbility(h); }
        else if (tgtHero && (eager > 0.25 || tgtHero.hp < tgtHero.maxHp * 0.5)) this.castAbility(h, tgtHero);
        else if (eager > 0.8 && eCreeps.length) this.castAbility(h, eCreeps[0]);
      }

      // 3) Velg mål
      let target = null;
      // kill-sjanse på helt
      const weakHero = eHeroes.filter(o => o.hp < h.dmg * (2 + g.aggression * 6)).sort((a, b) => a.hp - b.hp)[0];
      const fightScore = g.aggression * (h.hp / Math.max(1, eHeroes.reduce((s, o) => s + o.hp, 0))) * (1 + allyHeroes.length * g.groupUp * 2);
      if (weakHero && (!dangerTower || towerTanked || g.towerCaution < 0.3)) target = weakHero;
      else if (eHeroes.length && fightScore > 0.35 && g.heroFocus > 0.35) target = this.nearest(h, eHeroes);
      if (!target && eCreeps.length) {
        // last-hit: creeps med lav hp
        const lh = eCreeps.filter(o => o.hp <= h.dmg * (1 + g.lastHitBias)).sort((a, b) => a.hp - b.hp)[0];
        target = lh || (g.pushBias > 0.3 || myCreepsNear.length === 0 ? this.nearest(h, eCreeps) : null);
      }
      if (!target && eTowers.length && (myCreepsNear.length > 0 || g.towerCaution < 0.25 + g.pushBias * 0.2)) target = this.nearest(h, eTowers);

      // tårnfare: trekk tilbake hvis ikke tanka
      if (dangerTower && !towerTanked && g.towerCaution > 0.2 && !(target && target.type === 'hero' && target.hp < h.dmg * 2)) {
        this.moveToward(h, base, h.speed); return;
      }
      if (target) {
        if (!this.tryAttack(h, target)) this.moveToward(h, target, h.speed);
        return;
      }
      // 4) Gå langs lane til fronten (følg egne creeps)
      const front = this._laneFront(h.team, h.lane);
      const behind = 30 + (1 - g.pushBias) * 60;
      const path = lanePath(h.lane, h.team);
      let goal = pointAlong(path, Math.max(0.05, front - behind / 1500));
      // sen fase: når fiendens kjerne er åpen, samles alle og presser mot den
      const eNexus = this.ents.find(o => o.alive && o.type === 'nexus' && o.team !== h.team);
      if (eNexus && !this._protected(eNexus) && (this.t > 900 || g.pushBias > 0.5)) goal = eNexus;
      if (dist(h, goal) > 8) this.moveToward(h, goal, h.speed);
    }
    _laneFront(team, lane) {
      // hvor langt (0..1) egne creeps har kommet i lanen
      let best = 0.15; const path = lanePath(lane, team);
      for (const o of this.ents) if (o.alive && o.type === 'creep' && o.team === team && o.lane === lane) {
        const f = (o.wp - 1 + 0.5) / (path.length - 1); if (f > best) best = Math.min(0.95, f);
      }
      return best;
    }

    // ---------- Menneskestyrt helt ----------
    playerBrain(h) {
      const c = h.cmd; if (!c) return;
      if (c.kind === 'move') { if (this.moveToward(h, c, h.speed)) h.cmd = null; }
      else if (c.kind === 'attack') {
        const t = this.ents.find(o => o.id === c.id);
        if (!t || !t.alive) { h.cmd = null; return; }
        if (!this.tryAttack(h, t)) this.moveToward(h, t, h.speed);
      }
      // auto-angrep om stillestående
      if (!h.cmd) { const n = this.nearest(h, this.enemiesNear(h, h.range + 10)); if (n) this.tryAttack(h, n); }
    }
    playerCast(h) {
      const tg = this.nearest(h, this.enemiesNear(h, 200, o => o.type === 'hero')) || this.nearest(h, this.enemiesNear(h, 200, o => o.type === 'creep'));
      return this.castAbility(h, tg);
    }

    // ---------- Creeps/tårn ----------
    creepBrain(c) {
      const near = this.enemiesNear(c, 110);
      if (near.length) {
        const pr = near.filter(o => !this._protected(o));
        // creeps prioriterer creeps, så helter, så bygninger
        const t = this.nearest(c, pr.filter(o => o.type === 'creep')) || this.nearest(c, pr.filter(o => o.type === 'hero')) || this.nearest(c, pr);
        if (t) { if (!this.tryAttack(c, t)) this.moveToward(c, t, c.speed); return; }
      }
      const wp = c.path[c.wp];
      if (wp && this.moveToward(c, wp, c.speed)) c.wp = Math.min(c.path.length - 1, c.wp + 1);
    }
    towerBrain(t) {
      const near = this.enemiesNear(t, t.range);
      if (!near.length) return;
      // tårn: angrip helt som angriper en alliert helt, ellers nærmeste creep, ellers helt
      const aggro = near.find(o => o.type === 'hero' && o.lastTarget && this.ents.some(a => a.id === o.lastTarget && a.type === 'hero' && a.team === t.team));
      const tgt = aggro || this.nearest(t, near.filter(o => o.type === 'creep')) || this.nearest(t, near);
      if (tgt && t.atkCd <= 0) { this.damage(t, tgt, t.dmg); t.atkCd = t.as; t.shotAt = { x: tgt.x, y: tgt.y, t: 0.15 }; }
    }

    // ---------- Tick ----------
    step() {
      if (this.over) return;
      this.t += DT; this.tick++;
      if (this.t >= this.nextWave) { this._spawnWave(); this.nextWave += WAVE_EVERY; }
      for (const e of this.ents) {
        if (e.type === 'hero' && !e.alive) {
          e.respawn -= DT;
          if (e.respawn <= 0) { e.alive = true; this._recalc(e); e.hp = e.maxHp; e.x = BASE[e.team].x; e.y = BASE[e.team].y; e.retreating = false; e.cmd = null; }
          continue;
        }
        if (!e.alive) continue;
        e.atkCd -= DT; if (e.cd > 0) e.cd -= DT;
        if (e.flash) e.flash = Math.max(0, e.flash - DT);
        if (e.shotAt) { e.shotAt.t -= DT; if (e.shotAt.t <= 0) e.shotAt = null; }
        if (e.castFx) { e.castFx.t -= DT; if (e.castFx.t <= 0) e.castFx = null; }
        if (e.shieldT > 0) { e.shieldT -= DT; if (e.shieldT <= 0) e.shield = 0; }
        if (e.stun > 0) { e.stun -= DT; continue; }
        if (e.type === 'hero') {
          // fontene-regen
          if (dist(e, BASE[e.team]) < 40) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.12 * DT);
          else e.hp = Math.min(e.maxHp, e.hp + 1.5 * DT);
          if (this.tick % 25 === 0) { const f = e.hp / e.maxHp; this._recalc(e); e.hp = Math.min(e.maxHp, e.maxHp * f); }
          const human = this.controlled && this.controlled.team === e.team && this.controlled.slot === e.slot;
          if (human) this.playerBrain(e); else this.heroBrain(e);
        } else if (e.type === 'creep') this.creepBrain(e);
        else this.towerBrain(e);
        if (this.over) break;
      }
      if (this.tick % 50 === 0) this.ents = this.ents.filter(e => e.alive || e.type === 'hero');
      if (!this.over && this.t >= MAX_TIME) this._timeout();
    }
    _timeout() {
      // tidsavbrudd: lag med mest bygnings-hp + kills vinner
      const score = [0, 1].map(team => this.ents.filter(o => o.alive && o.team === team && (o.type === 'tower' || o.type === 'nexus')).reduce((s, o) => s + o.hp, 0) + this.stats[team].kills * 50);
      this.winner = score[0] === score[1] ? (this.rng() < 0.5 ? 0 : 1) : (score[0] > score[1] ? 0 : 1);
      this.over = true; this.timedOut = true;
      this._log(`Tiden er ute – ${TEAM_NAMES[this.winner]} vinner på poeng`);
    }
    runToEnd() { while (!this.over) this.step(); return this.summary(); }
    summary() {
      return { seed: this.seed, winner: this.winner, winnerName: TEAM_NAMES[this.winner], time: Math.round(this.t), timedOut: !!this.timedOut,
        stats: this.stats.map(s => ({ ...s })),
        heroes: this.ents.filter(e => e.type === 'hero').map(h => ({ agent: h.agent, team: h.team, hid: h.hid, name: h.name, lane: h.lane, level: h.level, kills: h.kills, deaths: h.deaths, lastHits: h.lastHits, gold: Math.round(h.gold) })) };
    }
  }

  // ---------- Trening: evolusjonær strategi ----------
  // Champion-genomet utfordres av mutanter. En mutant som slår championen i
  // de fleste kampene (begge sider, ulike seeds) blir ny champion.
  function evaluate(gA, gB, games, seed0) {
    let winsA = 0;
    for (let i = 0; i < games; i++) {
      const side = i % 2; // bytt side annenhver kamp
      const m = new Match({ seed: seed0 + i * 7919, genomeA: side ? gB : gA, genomeB: side ? gA : gB });
      m.runToEnd();
      if ((m.winner === 0) !== !!side) winsA++;
    }
    return winsA / games;
  }
  function trainGenerations(opts) {
    const rng = mulberry32(opts.seed || 42);
    let champ = opts.start || defaultGenome();
    const baseline = defaultGenome();
    const log = [];
    let seedCursor = (opts.seed || 42) * 1000;
    for (let gen = 1; gen <= opts.generations; gen++) {
      let best = null, bestScore = 0;
      for (let c = 0; c < opts.population; c++) {
        const cand = mutateGenome(champ, rng, opts.sigma || 0.15);
        const s = evaluate(cand, champ, opts.gamesPerEval, seedCursor); seedCursor += 100003;
        if (s > bestScore) { bestScore = s; best = cand; }
      }
      let promoted = false;
      if (best && bestScore > 0.55) { champ = best; promoted = true; }
      const vsBaseline = evaluate(champ, baseline, opts.baselineGames || 10, 777777 + gen);
      const entry = { gen, bestChallengerWinrate: +bestScore.toFixed(3), promoted, winrateVsBaseline: +vsBaseline.toFixed(3), champion: roundG(champ) };
      log.push(entry);
      if (opts.onGeneration) opts.onGeneration(entry);
    }
    return { champion: champ, log };
  }
  // ---------- Liga: 10 AI-agenter, tilfeldige 5v5-lag, Elo + evolusjon ----------
  const AGENT_NAMES = ['ZynoXiouS.ai', 'TENNETH.ai', 'Akkanio.ai', 'Nintendia.ai', 'Timerinjiouia.ai', 'Synergio.ai', 'Zendinjo.ai', 'Elohimio.ai', 'Frederinjuo.ai', 'Balansio.ai'];
  function createLeague(seed) {
    const rng = mulberry32(seed || 7);
    return { rng, round: 0, matches: 0, agents: AGENT_NAMES.map((name, i) => ({ name, genome: i === 0 ? defaultGenome() : randomGenome(rng), elo: 1000, wins: 0, games: 0, gen: 0 })), history: [] };
  }
  function leagueMatch(L, opts) {
    const idx = L.agents.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(L.rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const teams = [idx.slice(0, 5), idx.slice(5, 10)];
    const seed = Math.floor(L.rng() * 1e9);
    const m = new Match(Object.assign({ seed, roster: teams.map(t => t.map(i => ({ agent: L.agents[i].name, genome: L.agents[i].genome }))) }, opts || {}));
    return { m, teams };
  }
  function leagueRecord(L, teams, winner) {
    const avg = teams.map(t => t.reduce((s, i) => s + L.agents[i].elo, 0) / t.length);
    const exp0 = 1 / (1 + Math.pow(10, (avg[1] - avg[0]) / 400));
    const K = 24;
    for (let team = 0; team < 2; team++) {
      const won = winner === team ? 1 : 0;
      const exp = team === 0 ? exp0 : 1 - exp0;
      for (const i of teams[team]) { const a = L.agents[i]; a.elo += K * (won - exp); a.games++; a.wins += won; }
    }
    L.matches++;
  }
  function leagueEvolve(L) {
    // svakeste agent lærer av den sterkeste: arver mutert genom
    L.round++;
    const sorted = L.agents.slice().sort((a, b) => b.elo - a.elo);
    const best = sorted[0], worst = sorted[sorted.length - 1];
    worst.genome = mutateGenome(best.genome, L.rng, 0.12); worst.gen++; // Elo beholdes – den nye versjonen må klatre selv
    const entry = { round: L.round, matches: L.matches, leader: best.name, leaderElo: Math.round(best.elo), reborn: worst.name };
    L.history.push(entry); return entry;
  }
  function runLeague(L, matches, evolveEvery, onMatch) {
    for (let k = 0; k < matches; k++) {
      const { m, teams } = leagueMatch(L); m.runToEnd(); leagueRecord(L, teams, m.winner);
      if (onMatch) onMatch(m, teams);
      if (L.matches % (evolveEvery || 20) === 0) leagueEvolve(L);
    }
    return L;
  }

  function roundG(g) { const o = {}; for (const k of GENOME_KEYS) o[k] = +g[k].toFixed(3); return o; }

  return { AGENT_NAMES, createLeague, leagueMatch, leagueRecord, leagueEvolve, runLeague, TEAM_SIZE, Match, HEROES, HERO_IDS, LANES, LANE_NAMES, TEAM_NAMES, TEAM_COLORS, BASE, SIZE, DT, GENOME_KEYS,
    defaultGenome, randomGenome, mutateGenome, evaluate, trainGenerations, mulberry32, lanePath, pointAlong, dist, roundG };
});
