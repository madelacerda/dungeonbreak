import {
  ABILITIES, AURAS, DUNGEONS, ENEMIES, ZONES, AuraState, EnemyState, PlayerState, ZoneState,
  BASE_GCD, DEATH_PENALTY, INPUT_RATE, INTERACT_RANGE, OOC_REGEN_DELAY, PLAYER_SPEED, RELEASE_DELAY,
  angleTo, armorReduction, difficultyScaling, dist, findPath, hasLineOfSight, hitsInFront, inArea, makeRng, moveWithCollision,
  roomAt, tileToWorld,
  type AbilityDef, type Announce, type Area, type CastMsg, type CombatEvent, type DungeonDef, type Effect,
  type GameState, type HeroStats, type InputMsg, type Rng,
} from '@dungeonbreak/shared';
import {
  auraMult, dodgeChance, hasAura, hasteOf, isStunned, newBotMemory, newEnemy, newPlayer,
  type EnemyUnit, type PlayerUnit, type Unit,
} from './units.ts';
import { tickEnemy, onBossDamaged } from './ai.ts';
import { applyOrder, tickBot } from './bots.ts';

interface ZoneRT {
  s: ZoneState;
  team: 'party' | 'enemy';
  creatorId: string;
  effects: Effect[];
  interval: number;
  nextTick: number;
}

interface Ctx { caster: Unit; ability: AbilityDef; target?: Unit; point: { x: number; z: number }; facing: number }

export const COUNTDOWN = 5;
const WIPE_DELAY = 4;

export class World {
  readonly state: GameState;
  dungeon: DungeonDef;
  players = new Map<string, PlayerUnit>();
  enemies = new Map<string, EnemyUnit>();
  zones = new Map<string, ZoneRT>();
  timers: { at: number; fn: () => void }[] = [];
  events: CombatEvent[] = [];
  now = 0;
  rng: Rng;
  scaling = difficultyScaling(0);
  private ids = 0;
  /** companions run to `regroupTo` until this time ("come to me" order) */
  regroupUntil = 0;
  regroupTo = '';
  onAnnounce: (a: Announce) => void = () => {};
  onChestOpened: () => void = () => {};

  constructor(state: GameState, seed = Date.now()) {
    this.state = state;
    this.rng = makeRng(seed);
    this.dungeon = DUNGEONS[state.dungeon];
  }

  get map() { return this.dungeon.map; }
  nextId(p: string) { return `${p}${++this.ids}`; }
  emit(e: CombatEvent) { this.events.push(e); }
  flushEvents() { const e = this.events; this.events = []; return e; }
  announce(text: string, kind: Announce['kind'] = 'info') { this.onAnnounce({ text, kind }); }

  get inCombat(): boolean {
    for (const e of this.enemies.values()) if (e.s.alive && e.s.engaged) return true;
    return false;
  }

  // ------------------------------------------------------------------ roster
  addPlayer(id: string, name: string, hero: string, stats: HeroStats, profileId: string, isBot = false): PlayerUnit {
    const s = new PlayerState();
    s.id = id; s.name = name; s.hero = hero; s.isBot = isBot; s.ready = isBot;
    const p = newPlayer(s, hero, stats, profileId);
    if (isBot) p.bot = newBotMemory(this.players.size);
    this.players.set(id, p);
    this.state.players.set(id, s);
    this.applyStats(p, stats);
    this.placeAtCheckpoint(p, true);
    return p;
  }

  removePlayer(id: string) {
    this.players.delete(id);
    this.state.players.delete(id);
    for (const e of this.enemies.values()) e.threat.delete(id);
  }

  setHero(p: PlayerUnit, hero: string, stats: HeroStats) {
    p.s.hero = hero;
    p.hero = ({ ...newPlayer(p.s, hero, stats, p.profileId) }).hero;
    this.applyStats(p, stats);
  }

  applyStats(p: PlayerUnit, stats: HeroStats) {
    p.stats = stats;
    p.s.maxHp = stats.maxHp;
    p.s.hp = stats.maxHp;
    p.s.maxRes = p.hero.resource.max;
    p.s.res = p.hero.resource.start;
    p.s.ilvl = stats.ilvl;
    p.s.cds.clear();
  }

  placeAtCheckpoint(p: PlayerUnit, initial = false) {
    const cp = this.dungeon.checkpoints.find((c) => c.id === this.state.checkpoint) ?? this.dungeon.checkpoints[0];
    const c = tileToWorld(this.map, cp.tile[0], cp.tile[1]);
    const i = initial ? this.players.size - 1 : (p.bot?.slot ?? Math.floor(this.rng.next() * 4));
    const ang = (i / 4) * Math.PI * 2;
    p.s.x = c.x + Math.cos(ang) * 1.6;
    p.s.z = c.z + Math.sin(ang) * 1.6;
    p.s.rot = 0;
  }

  // ------------------------------------------------------------------ run lifecycle
  startRun(level: number) {
    this.state.level = level;
    this.scaling = difficultyScaling(level);
    this.state.modifiers = this.scaling.modifiers.join(',');
    this.state.timeLimit = this.dungeon.timeLimit;
    this.state.deaths = 0;
    this.state.bossesDown = '';
    this.state.checkpoint = 'start';
    this.state.chestReady = false;
    this.state.wipeUntil = 0;
    this.state.runEnd = 0;
    this.state.botStance = 'follow';
    this.state.botFocus = '';
    this.regroupUntil = 0;
    this.enemies.clear();
    this.state.enemies.clear();
    this.zones.clear();
    this.state.zones.clear();
    this.timers = [];
    this.spawnDungeon();
    for (const p of this.players.values()) {
      this.respawn(p, 1);
      p.s.dmg = p.s.heal = p.s.taken = p.s.interrupts = p.s.deaths = 0;
      p.s.cds.clear();
      p.s.res = p.hero.resource.start;
      p.s.targetId = '';
    }
    this.state.phase = 'countdown';
    this.state.countdownEnd = this.now + COUNTDOWN;
  }

  private spawnDungeon() {
    const d = this.dungeon;
    for (const pack of d.packs) {
      const c = tileToWorld(this.map, pack.tile[0], pack.tile[1]);
      pack.enemies.forEach((kind, i) => {
        const n = pack.enemies.length;
        const a = (i / n) * Math.PI * 2 + 0.4;
        const r = n === 1 ? 0 : 1.9;
        this.spawnEnemy(kind, c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, pack.id, Math.PI);
      });
    }
    for (const b of d.bosses) {
      const c = tileToWorld(this.map, b.tile[0], b.tile[1]);
      this.spawnEnemy(b.enemy, c.x, c.z, b.id, Math.PI);
    }
    this.state.packsLeft = d.packs.length;
  }

  spawnEnemy(kind: string, x: number, z: number, pack: string, rot: number, summoned = false): EnemyUnit {
    const def = ENEMIES[kind];
    const s = new EnemyState();
    s.id = this.nextId('e');
    s.kind = kind; s.pack = pack; s.x = x; s.z = z; s.rot = rot;
    s.maxHp = Math.round(def.hp * this.scaling.hp);
    s.hp = s.maxHp;
    const e = newEnemy(s, kind, summoned);
    for (const a of def.abilities) e.cds.set(a.id, this.now + (a.cdStart ?? 0));
    this.enemies.set(s.id, e);
    this.state.enemies.set(s.id, s);
    return e;
  }

  // ------------------------------------------------------------------ main loop
  tick(dt: number) {
    this.now += dt;
    this.state.time = this.now;
    const ph = this.state.phase;
    if (ph === 'countdown' && this.now >= this.state.countdownEnd) {
      this.state.phase = 'running';
      this.state.runStart = this.now;
      this.announce('The Hollow Keep awakens. Go!', 'boss');
    }
    if (ph !== 'running' && ph !== 'countdown') return;

    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.now >= this.timers[i].at) {
        const t = this.timers[i];
        this.timers.splice(i, 1);
        t.fn();
      }
    }
    for (const p of this.players.values()) {
      if (p.bot && ph === 'running') tickBot(this, p, dt);
      this.tickPlayer(p, dt);
    }
    if (ph === 'running') for (const e of this.enemies.values()) tickEnemy(this, e, dt);
    this.tickZones();
    this.tickAuras();
    if (ph === 'running') this.checkWipe();
  }

  private tickPlayer(p: PlayerUnit, dt: number) {
    const s = p.s;
    // movement from queued inputs (one input = 1/INPUT_RATE seconds of movement). A client may catch up
    // after a network stall (several per tick), but never move more than real time allows on average.
    p.moveCredit = Math.min(INPUT_RATE * 0.5, p.moveCredit + dt * INPUT_RATE);
    let budget = p.inputs.length > 6 ? 3 : 2;
    let moved = false;
    while (p.inputs.length && budget-- > 0 && p.moveCredit >= 1) {
      p.moveCredit -= 1;
      const inp = p.inputs.shift()!;
      s.ackSeq = inp.seq;
      if (!s.alive) continue;
      s.rot = inp.rot;
      const mag = Math.hypot(inp.dx, inp.dz);
      if (mag < 0.05 || isStunned(p)) continue;
      const speed = PLAYER_SPEED * auraMult(p, 'speedMult') / INPUT_RATE;
      const np = moveWithCollision(this.map, s.x, s.z, (inp.dx / mag) * speed, (inp.dz / mag) * speed, p.radius);
      s.x = np.x; s.z = np.z;
      moved = true;
      if (p.cast && !p.cast.ability.moveCast) this.cancelCast(p);
    }
    if (!p.bot) s.moving = moved;
    if (!s.alive) return;

    // cast completion
    if (p.cast && this.now >= s.castEnd) this.finishPlayerCast(p);

    // resource regen
    const r = p.hero.resource;
    const ooc = !this.inCombat && this.now - p.lastHurt > OOC_REGEN_DELAY;
    if (r.regen > 0) s.res = Math.min(s.maxRes, s.res + r.regen * dt * (ooc ? 3 : 1));
    if (ooc && this.state.phase === 'running') {
      s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.1 * dt);
      if (r.regen > 0) s.res = Math.min(s.maxRes, s.res + s.maxRes * 0.04 * dt);
    }
  }

  private tickZones() {
    for (const [id, z] of this.zones) {
      if (z.s.kind === 'zone') {
        if (this.now >= z.nextTick) {
          z.nextTick += z.interval;
          const creator = this.unit(z.creatorId);
          for (const eff of z.effects) {
            const hostileEff = eff.type === 'damage' || (eff.type === 'aura' && AURAS[eff.aura]?.kind === 'debuff');
            const targets = this.unitsOf(hostileEff ? (z.team === 'party' ? 'enemy' : 'party') : z.team)
              .filter((u) => dist(u.s.x, u.s.z, z.s.x, z.s.z) <= z.s.radius + u.radius * 0.5);
            for (const u of targets) {
              if (eff.type === 'damage') this.damage(creator ?? null, u, eff.base, 'zone:' + z.s.look, { periodic: true, scaleFrom: creator });
              else if (eff.type === 'heal') this.heal(creator ?? null, u, eff.base, 'zone:' + z.s.look, creator);
            }
          }
        }
      }
      if (this.now >= z.s.end && z.s.kind === 'zone') this.removeZone(id);
    }
  }

  private tickAuras() {
    for (const u of this.allUnits()) {
      const auras = u.s.auras;
      for (let i = auras.length - 1; i >= 0; i--) {
        const a = auras[i];
        if (!a) continue;
        const def = AURAS[a.id];
        if (def?.periodic && u.s.alive) {
          const last = u.auraTicks.get(a.id) ?? this.now;
          if (this.now - last >= def.periodic.interval) {
            u.auraTicks.set(a.id, last + def.periodic.interval);
            const src = this.unit(a.source) ?? null;
            if (def.periodic.damage) this.damage(src, u, def.periodic.damage * (a.stacks || 1), a.id, { periodic: true });
            if (def.periodic.heal) this.heal(src, u, def.periodic.heal, a.id);
          }
        }
        if (this.now >= a.end || !u.s.alive) this.removeAuraAt(u, i);
      }
    }
  }

  private checkWipe() {
    const ps = [...this.players.values()];
    if (!ps.length) return;
    const allDead = ps.every((p) => !p.s.alive);
    if (allDead && !this.state.wipeUntil) {
      this.state.wipeUntil = this.now + WIPE_DELAY;
      this.announce('The party has fallen…', 'warn');
    }
    if (this.state.wipeUntil && this.now >= this.state.wipeUntil) {
      this.state.wipeUntil = 0;
      this.resetEncounters();
      for (const p of ps) this.respawn(p, 1);
      this.announce('You rise again at the last checkpoint.', 'info');
    }
  }

  /** Disengage every living enemy and send it home at full health. */
  resetEncounters() {
    for (const [id, e] of this.enemies) {
      if (e.summoned) { this.enemies.delete(id); this.state.enemies.delete(id); continue; }
      if (!e.s.alive) continue;
      this.cancelCast(e);
      e.s.engaged = false;
      e.s.targetId = '';
      e.threat.clear();
      e.s.hp = e.s.maxHp;
      e.s.x = e.spawnX; e.s.z = e.spawnZ; e.s.rot = e.spawnRot;
      e.s.moving = false;
      e.bossPhase = 0;
      e.s.auras.clear();
      e.absorbs.clear();
      for (const a of e.def.abilities) e.cds.set(a.id, this.now + (a.cdStart ?? 0));
    }
    for (const [id, z] of this.zones) if (z.team === 'enemy') this.removeZone(id);
    this.timers = [];
  }

  respawn(p: PlayerUnit, hpPct: number) {
    const s = p.s;
    s.alive = true;
    s.hp = Math.round(s.maxHp * hpPct);
    s.revive = 0;
    if (p.hero.resource.regen > 0) s.res = s.maxRes;
    s.castId = '';
    p.cast = undefined;
    this.placeAtCheckpoint(p);
    p.inputs = [];
  }

  // ------------------------------------------------------------------ helpers
  unit(id: string): Unit | undefined { return this.players.get(id) ?? this.enemies.get(id); }
  *allUnits(): Iterable<Unit> { yield* this.players.values(); yield* this.enemies.values(); }
  unitsOf(team: 'party' | 'enemy'): Unit[] {
    const out: Unit[] = [];
    const src = team === 'party' ? this.players : this.enemies;
    for (const u of src.values()) if (u.s.alive) out.push(u);
    return out;
  }

  // ------------------------------------------------------------------ client intents
  queueInput(id: string, m: InputMsg) {
    const p = this.players.get(id);
    if (!p || !Number.isFinite(m.seq) || !Number.isFinite(m.dx) || !Number.isFinite(m.dz) || !Number.isFinite(m.rot)) return;
    const mag = Math.hypot(m.dx, m.dz);
    const k = mag > 1 ? 1 / mag : 1;
    p.inputs.push({ seq: m.seq >>> 0, dx: m.dx * k, dz: m.dz * k, rot: m.rot });
    if (p.inputs.length > 20) p.inputs.splice(0, p.inputs.length - 20);
  }

  setTarget(id: string, targetId: string) {
    const p = this.players.get(id);
    if (!p) return;
    p.s.targetId = targetId && this.unit(targetId) ? targetId : '';
  }

  /** A human's order to the companion bots (see bots.ts). */
  order(id: string, kind: string) {
    const p = this.players.get(id);
    if (p && !p.bot) applyOrder(this, p, kind);
  }

  release(id: string) {
    const p = this.players.get(id);
    if (!p || p.s.alive || this.now - p.s.diedAt < RELEASE_DELAY || this.state.phase !== 'running') return;
    this.respawn(p, 1);
  }

  interact(id: string): string | null {
    const p = this.players.get(id);
    if (!p || !p.s.alive || this.state.phase !== 'running') return null;
    if (this.state.chestReady) {
      const c = tileToWorld(this.map, this.dungeon.chest[0], this.dungeon.chest[1]);
      if (dist(p.s.x, p.s.z, c.x, c.z) <= INTERACT_RANGE + 1.5) {
        this.state.chestReady = false;
        this.emit({ k: 'fx', a: 'chest', x: c.x, z: c.z });
        this.onChestOpened();
        return null;
      }
    }
    let best: PlayerUnit | undefined;
    for (const o of this.players.values()) {
      if (o.s.alive || o === p) continue;
      if (dist(p.s.x, p.s.z, o.s.x, o.s.z) <= INTERACT_RANGE + 1 && (!best || dist(p.s.x, p.s.z, o.s.x, o.s.z) < dist(p.s.x, p.s.z, best.s.x, best.s.z))) best = o;
    }
    if (best) return this.requestCast(id, { id: 'revive', target: best.id });
    return null;
  }

  /** Validates and starts (or instantly resolves) an ability. Returns an error message for the client, or null. */
  requestCast(id: string, m: CastMsg): string | null {
    const p = this.players.get(id);
    const ab = ABILITIES[m?.id];
    if (!p || !ab || this.state.phase !== 'running') return null;
    const s = p.s;
    if (!s.alive) return 'You are dead';
    if (ab.id !== 'revive' && !p.hero.abilities.some((a) => a.id === ab.id)) return 'Unknown ability';
    if (isStunned(p)) return 'You are stunned';
    const offGcdInstant = ab.gcd === false && ab.castTime === 0;
    if (p.cast && !offGcdInstant) return 'Already casting';
    if ((s.cds.get(ab.id) ?? 0) > this.now + 0.05) return 'Not ready yet';
    if (ab.gcd !== false && s.gcdEnd > this.now + 0.08) return null; // silently ignore GCD spam
    if ((ab.cost ?? 0) > s.res + 0.01) return `Not enough ${p.hero.resource.name}`;
    if (ab.id === 'revive' && this.inCombat) return 'Cannot revive in combat';
    const t = this.resolvePlayerTarget(p, ab, m);
    if (typeof t === 'string') return t;
    // auto-face what the ability acts on (WoW-style): its target, its ground point, or the current enemy target
    const enemyTarget = this.enemies.get(s.targetId);
    if (t.target && t.target !== p) s.rot = angleTo(s.x, s.z, t.target.s.x, t.target.s.z);
    else if (ab.target === 'point' && dist(s.x, s.z, t.point.x, t.point.z) > 0.5) s.rot = angleTo(s.x, s.z, t.point.x, t.point.z);
    else if (hitsInFront(ab) && enemyTarget?.s.alive) s.rot = angleTo(s.x, s.z, enemyTarget.s.x, enemyTarget.s.z);
    if (ab.gcd !== false) s.gcdEnd = this.now + Math.max(0.75, BASE_GCD / hasteOf(p));
    if (ab.castTime > 0) {
      const ct = ab.castTime / hasteOf(p);
      p.cast = { ability: ab, targetId: t.target?.id ?? '', x: t.point.x, z: t.point.z, facing: s.rot };
      s.castId = ab.id;
      s.castStart = this.now;
      s.castEnd = this.now + ct;
      this.emit({ k: 'cast', s: p.id, a: ab.id, t: t.target?.id });
      return null;
    }
    this.payAndCooldown(p, ab);
    this.resolve({ caster: p, ability: ab, target: t.target, point: t.point, facing: s.rot });
    return null;
  }

  private payAndCooldown(p: PlayerUnit, ab: AbilityDef) {
    p.s.res = Math.max(0, p.s.res - (ab.cost ?? 0));
    if (ab.cooldown > 0) p.s.cds.set(ab.id, this.now + ab.cooldown);
  }

  private finishPlayerCast(p: PlayerUnit) {
    const c = p.cast!;
    const ab = c.ability;
    p.cast = undefined;
    p.s.castId = '';
    let target = c.targetId ? this.unit(c.targetId) : undefined;
    if (ab.target === 'deadAlly') {
      if (!target || target.s.alive) return;
    } else if (target && !target.s.alive) return this.emit({ k: 'fx', s: p.id, a: 'fizzle' });
    if (target && dist(p.s.x, p.s.z, target.s.x, target.s.z) - target.radius > ab.range + 3) return;
    if ((ab.cost ?? 0) > p.s.res + 0.01) return;
    if (target && target !== p) p.s.rot = angleTo(p.s.x, p.s.z, target.s.x, target.s.z);
    this.payAndCooldown(p, ab);
    this.resolve({ caster: p, ability: ab, target, point: { x: c.x, z: c.z }, facing: p.s.rot });
  }

  cancelCast(u: Unit) {
    if (!u.cast) return;
    if (u.cast.zoneId) this.removeZone(u.cast.zoneId);
    u.cast = undefined;
    u.s.castId = '';
  }

  private resolvePlayerTarget(p: PlayerUnit, ab: AbilityDef, m: CastMsg): { target?: Unit; point: { x: number; z: number } } | string {
    const s = p.s;
    const inRange = (u: Unit) => dist(s.x, s.z, u.s.x, u.s.z) - u.radius <= ab.range + 0.6;
    const los = (u: Unit) => ab.los === false || hasLineOfSight(this.map, s.x, s.z, u.s.x, u.s.z);
    switch (ab.target) {
      case 'enemy': {
        let t = this.enemies.get(m.target ?? s.targetId) ?? this.enemies.get(s.targetId);
        if (!t || !t.s.alive) {
          t = this.nearestEnemy(p, ab.range + 0.6);
          if (!t) return 'No target';
          s.targetId = t.id;
        }
        if (!inRange(t)) return 'Out of range';
        if (!los(t)) return 'Target not in line of sight';
        return { target: t, point: { x: t.s.x, z: t.s.z } };
      }
      case 'ally': {
        let t: Unit | undefined = this.players.get(m.target ?? '') ?? this.players.get(s.targetId);
        if (!t || !t.s.alive) t = p;
        if (!inRange(t)) return 'Out of range';
        if (!los(t)) return 'Target not in line of sight';
        return { target: t, point: { x: t.s.x, z: t.s.z } };
      }
      case 'deadAlly': {
        let t = this.players.get(m.target ?? '') ?? this.players.get(s.targetId);
        if (!t || t.s.alive) {
          t = [...this.players.values()].filter((o) => !o.s.alive && inRange(o))
            .sort((a, b) => dist(s.x, s.z, a.s.x, a.s.z) - dist(s.x, s.z, b.s.x, b.s.z))[0];
        }
        if (!t || t.s.alive) return 'No fallen ally nearby';
        if (!inRange(t)) return 'Out of range';
        return { target: t, point: { x: t.s.x, z: t.s.z } };
      }
      case 'point': {
        let x = m.x, z = m.z;
        if (!Number.isFinite(x) || !Number.isFinite(z)) {
          const t = this.unit(s.targetId);
          x = t?.s.x ?? s.x; z = t?.s.z ?? s.z;
        }
        const d = dist(s.x, s.z, x!, z!);
        if (d > ab.range) { x = s.x + ((x! - s.x) / d) * ab.range; z = s.z + ((z! - s.z) / d) * ab.range; }
        return { point: { x: x!, z: z! } };
      }
      default:
        return { point: { x: s.x, z: s.z } };
    }
  }

  nearestEnemy(p: PlayerUnit, range: number): EnemyUnit | undefined {
    let best: EnemyUnit | undefined, bd = Infinity;
    for (const e of this.enemies.values()) {
      if (!e.s.alive) continue;
      const d = dist(p.s.x, p.s.z, e.s.x, e.s.z) - e.radius;
      const score = d - (e.s.engaged ? 6 : 0);
      if (d <= range && score < bd && hasLineOfSight(this.map, p.s.x, p.s.z, e.s.x, e.s.z)) { bd = score; best = e; }
    }
    return best;
  }

  // ------------------------------------------------------------------ effects
  resolve(ctx: Ctx) {
    const { caster, ability } = ctx;
    this.emit({ k: 'fx', s: caster.id, t: ctx.target?.id, a: ability.id, x: ctx.point.x, z: ctx.point.z });
    for (const eff of ability.effects) this.applyEffect(ctx, eff);
  }

  private anchor(ctx: Ctx, around: 'target' | 'self' | 'point' | undefined) {
    if (around === 'self') return { x: ctx.caster.s.x, z: ctx.caster.s.z };
    if (around === 'target' && ctx.target) return { x: ctx.target.s.x, z: ctx.target.s.z };
    return ctx.point;
  }

  collect(caster: Unit, hostile: boolean, area: Area, cx: number, cz: number, facing: number, max = 99): Unit[] {
    const team = hostile ? (caster.team === 'party' ? 'enemy' : 'party') : caster.team;
    return this.unitsOf(team)
      .filter((u) => inArea(area, cx, cz, facing, u.s.x, u.s.z, u.radius))
      .sort((a, b) => dist(cx, cz, a.s.x, a.s.z) - dist(cx, cz, b.s.x, b.s.z))
      .slice(0, max);
  }

  private applyEffect(ctx: Ctx, eff: Effect) {
    const { caster, ability } = ctx;
    switch (eff.type) {
      case 'damage': {
        const targets = eff.area
          ? (() => { const a = this.anchor(ctx, eff.around); return this.collect(caster, true, eff.area, a.x, a.z, ctx.facing, eff.maxTargets); })()
          : ctx.target ? [ctx.target] : [];
        for (const t of targets) this.damage(caster, t, eff.base, ability.id, { threat: eff.threat });
        break;
      }
      case 'heal': {
        const targets = eff.area
          ? (() => { const a = this.anchor(ctx, eff.around); return this.collect(caster, false, eff.area, a.x, a.z, ctx.facing, eff.maxTargets); })()
          : ctx.target ? [ctx.target] : [];
        for (const t of targets) this.heal(caster, t, eff.base, ability.id);
        break;
      }
      case 'aura': {
        const def = AURAS[eff.aura];
        let targets: Unit[];
        if (eff.to === 'self') targets = [caster];
        else if (eff.area) { const a = this.anchor(ctx, eff.around); targets = this.collect(caster, def.kind === 'debuff', eff.area, a.x, a.z, ctx.facing); }
        else targets = ctx.target ? [ctx.target] : [];
        for (const t of targets) this.applyAura(caster, t, eff.aura);
        break;
      }
      case 'taunt': {
        const t = ctx.target;
        if (t?.team !== 'enemy') break;
        let top = 0;
        for (const v of t.threat.values()) top = Math.max(top, v);
        t.threat.set(caster.id, top * 1.1 + 100);
        t.tauntBy = caster.id;
        t.tauntUntil = this.now + eff.duration;
        if (!t.s.engaged) this.engage(t, caster.id);
        this.emit({ k: 'taunt', s: caster.id, t: t.id });
        break;
      }
      case 'interrupt': {
        const t = ctx.target;
        if (t?.team === 'enemy' && t.cast && t.cast.ability.interruptible) {
          const what = t.cast.ability.id;
          this.cancelCast(t);
          t.lockoutUntil = this.now + eff.lockout;
          if (caster.team === 'party') caster.s.interrupts++;
          this.emit({ k: 'interrupt', s: caster.id, t: t.id, a: what });
        }
        break;
      }
      case 'dash': {
        const s = caster.s;
        if (eff.mode === 'forward') {
          let dx = Math.sin(s.rot), dz = Math.cos(s.rot);
          const last = caster.team === 'party' ? caster.inputs[caster.inputs.length - 1] : undefined;
          if (caster.team === 'party' && s.moving && last && Math.hypot(last.dx, last.dz) > 0.1) {
            const m = Math.hypot(last.dx, last.dz); dx = last.dx / m; dz = last.dz / m;
          }
          const np = moveWithCollision(this.map, s.x, s.z, dx * eff.distance, dz * eff.distance, caster.radius);
          s.x = np.x; s.z = np.z;
        } else if (ctx.target) {
          const t = ctx.target;
          const back = eff.mode === 'behindTarget' ? -(t.radius + 1.2) : (t.radius + 1.2);
          const tx = t.s.x + Math.sin(t.s.rot) * back, tz = t.s.z + Math.cos(t.s.rot) * back;
          const np = moveWithCollision(this.map, t.s.x, t.s.z, tx - t.s.x, tz - t.s.z, caster.radius);
          s.x = np.x; s.z = np.z;
          s.rot = angleTo(s.x, s.z, t.s.x, t.s.z);
        }
        break;
      }
      case 'zone': {
        const a = this.anchor(ctx, eff.around);
        this.createZone(caster, eff.zone, a.x, a.z);
        break;
      }
      case 'cleanse': {
        const t = ctx.target;
        if (!t) break;
        let removed = 0;
        for (let i = t.s.auras.length - 1; i >= 0; i--) {
          if (AURAS[t.s.auras[i].id]?.dispellable) { this.removeAuraAt(t, i); removed++; }
        }
        if (removed) this.emit({ k: 'cleanse', s: caster.id, t: t.id, v: removed });
        break;
      }
      case 'resource':
        if (caster.team === 'party') caster.s.res = Math.min(caster.s.maxRes, caster.s.res + eff.amount);
        break;
      case 'resurrect': {
        const t = ctx.target;
        if (t?.team === 'party' && !t.s.alive) {
          t.s.alive = true;
          t.s.hp = Math.round(t.s.maxHp * eff.hpPct);
          t.inputs = [];
          this.emit({ k: 'res', s: caster.id, t: t.id });
          this.announce(`${t.s.name} has been revived by ${(caster.s as { name?: string }).name ?? 'an ally'}.`, 'success');
        }
        break;
      }
      case 'telegraphs': {
        const pool = this.unitsOf(caster.team === 'party' ? 'enemy' : 'party');
        for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(this.rng.next() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
        const picks = pool.slice(0, eff.count);
        // extra quakes on random spots near picked players when the party is small
        while (picks.length && picks.length < eff.count && caster.team === 'enemy') picks.push(picks[0]);
        picks.forEach((u, i) => {
          const off = i >= pool.length ? 4 : 0;
          const px = u.s.x + (off ? (this.rng.next() - 0.5) * off * 2 : 0), pz = u.s.z + (off ? (this.rng.next() - 0.5) * off * 2 : 0);
          this.delayedArea(caster, ability, px, pz, eff.radius, eff.delay, eff.effects);
        });
        break;
      }
      case 'delayed': {
        const a = this.anchor(ctx, eff.around);
        this.delayedArea(caster, ability, a.x, a.z, eff.radius, eff.delay, eff.effects);
        break;
      }
      case 'summon': {
        for (let i = 0; i < eff.count; i++) {
          const ang = this.rng.next() * Math.PI * 2;
          const np = moveWithCollision(this.map, caster.s.x, caster.s.z, Math.cos(ang) * 4, Math.sin(ang) * 4, 0.6);
          const add = this.spawnEnemy(eff.enemy, np.x, np.z, (caster as EnemyUnit).s.pack + '-adds', 0, true);
          const tgt = (caster as EnemyUnit).s.targetId || [...this.players.keys()][0];
          this.engage(add, tgt);
          this.emit({ k: 'fx', s: add.id, a: 'spawn', x: np.x, z: np.z });
        }
        break;
      }
    }
  }

  /** Telegraphed circle that resolves `effects` (damage hits units inside) after `delay`. */
  delayedArea(caster: Unit, ability: AbilityDef, x: number, z: number, radius: number, delay: number, effects: Effect[]) {
    const zs = this.addZoneState('telegraph', caster.team === 'enemy' ? 'danger' : 'ally', caster.team === 'enemy', x, z, radius, delay);
    this.zones.set(zs.id, { s: zs, team: caster.team, creatorId: caster.id, effects: [], interval: 0, nextTick: Infinity });
    this.timers.push({
      at: this.now + delay,
      fn: () => {
        this.removeZone(zs.id);
        if (!caster.s.alive && caster.team === 'enemy') return;
        this.emit({ k: 'fx', s: caster.id, a: ability.id + ':impact', x, z });
        const ctx: Ctx = { caster, ability, point: { x, z }, facing: 0 };
        for (const e of effects) {
          if (e.type === 'damage' && !e.area) {
            for (const t of this.collect(caster, true, { shape: 'circle', radius }, x, z, 0)) this.damage(caster, t, e.base, ability.id);
          } else this.applyEffect(ctx, e);
        }
      },
    });
  }

  createZone(caster: Unit, zoneId: string, x: number, z: number) {
    const def = ZONES[zoneId];
    const zs = this.addZoneState('zone', def.look, caster.team === 'enemy', x, z, def.radius, def.duration);
    this.zones.set(zs.id, { s: zs, team: caster.team, creatorId: caster.id, effects: def.effects, interval: def.interval, nextTick: this.now + 0.25 });
  }

  addZoneState(kind: string, look: string, hostile: boolean, x: number, z: number, radius: number, duration: number, shape = 'circle', arc = 0, angle = 0) {
    const zs = new ZoneState();
    zs.id = this.nextId('z');
    zs.kind = kind; zs.look = look; zs.hostile = hostile; zs.shape = shape;
    zs.x = x; zs.z = z; zs.radius = radius; zs.arc = arc; zs.angle = angle;
    zs.start = this.now; zs.end = this.now + duration;
    this.state.zones.set(zs.id, zs);
    return zs;
  }

  removeZone(id: string) {
    this.zones.delete(id);
    this.state.zones.delete(id);
  }

  // ------------------------------------------------------------------ damage / heal / auras
  scaleOut(src: Unit, base: number, heal = false): number {
    if (src.team === 'party') return base * (src.stats.power / 100) * (heal ? 1 : auraMult(src, 'dmgDoneMult'));
    return base * (heal ? this.scaling.hp : this.scaling.dmg * auraMult(src, 'dmgDoneMult'));
  }

  damage(src: Unit | null, tgt: Unit, base: number, abilityId: string, o: { threat?: number; periodic?: boolean; scaleFrom?: Unit } = {}): number {
    if (!tgt.s.alive) return 0;
    if (src && src.team === tgt.team) return 0;
    let amt = base;
    const scaler = src ?? o.scaleFrom;
    if (scaler) amt = this.scaleOut(scaler, amt);
    else amt *= this.scaling.dmg;
    let crit = false;
    if (src?.team === 'party' && this.rng.next() * 100 < src.stats.crit) { amt *= 1.75; crit = true; }
    amt *= auraMult(tgt, 'dmgTakenMult');
    if (tgt.team === 'party') amt *= 1 - armorReduction(tgt.stats.armor) * (o.periodic ? 0.5 : 1);
    else if (src?.team === 'party' && src.hero.power === 'ap') amt *= 1 - armorReduction(tgt.def.armor) * 0.5;
    if (!o.periodic && tgt.team === 'party' && this.rng.next() < dodgeChance(tgt)) {
      this.emit({ k: 'dodge', s: src?.id, t: tgt.id, a: abilityId });
      return 0;
    }
    amt = Math.max(0, Math.round(amt));
    if (tgt.absorbs.size) {
      for (const [aid, left] of tgt.absorbs) {
        const take = Math.min(left, amt);
        amt -= take;
        if (take) this.emit({ k: 'absorb', s: src?.id, t: tgt.id, a: abilityId, v: take });
        if (left - take <= 0) {
          tgt.absorbs.delete(aid);
          const i = tgt.s.auras.findIndex((a) => a.id === aid);
          if (i >= 0) this.removeAuraAt(tgt, i);
        } else tgt.absorbs.set(aid, left - take);
        if (!amt) break;
      }
      if (tgt.team === 'party') tgt.s.absorb = [...tgt.absorbs.values()].reduce((a, b) => a + b, 0);
    }
    if (amt <= 0) return 0;
    const dealt = Math.min(amt, tgt.s.hp);
    tgt.s.hp -= amt;
    this.emit({ k: 'dmg', s: src?.id, t: tgt.id, a: abilityId, v: amt, c: crit || undefined });
    if (src?.team === 'party') src.s.dmg += dealt;
    if (tgt.team === 'party') {
      tgt.s.taken += dealt;
      tgt.lastHurt = this.now;
      if (tgt.hero.resourceOnDamageTaken) tgt.s.res = Math.min(tgt.s.maxRes, tgt.s.res + amt * tgt.hero.resourceOnDamageTaken);
    } else {
      if (src?.team === 'party') {
        tgt.threat.set(src.id, (tgt.threat.get(src.id) ?? 0) + amt * src.hero.threatMult * (o.threat ?? 1));
        if (!tgt.s.engaged) this.engage(tgt, src.id);
      }
      if (tgt.def.boss) onBossDamaged(this, tgt);
    }
    if (tgt.s.hp <= 0) this.kill(tgt, src);
    return amt;
  }

  heal(src: Unit | null, tgt: Unit, base: number, abilityId: string, scaleFrom?: Unit | null) {
    if (!tgt.s.alive) return;
    let amt = base;
    const scaler = src ?? scaleFrom;
    if (scaler) amt = this.scaleOut(scaler, amt, true);
    let crit = false;
    if (src?.team === 'party' && this.rng.next() * 100 < src.stats.crit) { amt *= 1.75; crit = true; }
    amt = Math.round(amt);
    const eff = Math.min(amt, tgt.s.maxHp - tgt.s.hp);
    tgt.s.hp += eff;
    this.emit({ k: 'heal', s: src?.id, t: tgt.id, a: abilityId, v: amt, c: crit || undefined });
    if (src?.team === 'party') {
      src.s.heal += eff;
      if (eff > 0) {
        const engaged = [...this.enemies.values()].filter((e) => e.s.alive && e.s.engaged);
        for (const e of engaged) e.threat.set(src.id, (e.threat.get(src.id) ?? 0) + (eff * 0.5) / engaged.length);
      }
    }
  }

  applyAura(src: Unit, tgt: Unit, auraId: string) {
    const def = AURAS[auraId];
    if (!def || !tgt.s.alive) return;
    const existing = tgt.s.auras.find((a) => a.id === auraId);
    const dur = def.duration;
    if (existing) {
      existing.end = this.now + dur;
      existing.dur = dur;
      if (def.maxStacks) existing.stacks = Math.min(def.maxStacks, (existing.stacks || 1) + 1);
    } else {
      const a = new AuraState();
      a.id = auraId; a.end = this.now + dur; a.dur = dur; a.stacks = 1; a.source = src.id;
      tgt.s.auras.push(a);
      tgt.auraTicks.set(auraId, this.now);
    }
    if (def.absorb) {
      tgt.absorbs.set(auraId, Math.round(this.scaleOut(src, def.absorb, true)));
      if (tgt.team === 'party') tgt.s.absorb = [...tgt.absorbs.values()].reduce((x, y) => x + y, 0);
    }
    if (def.stun) this.cancelCast(tgt);
    if (def.kind === 'debuff' && tgt.team === 'enemy' && src.team === 'party' && !tgt.s.engaged) this.engage(tgt, src.id);
  }

  removeAuraAt(u: Unit, i: number) {
    const a = u.s.auras[i];
    if (!a) return;
    u.s.auras.splice(i, 1);
    u.auraTicks.delete(a.id);
    if (u.absorbs.delete(a.id) && u.team === 'party') u.s.absorb = [...u.absorbs.values()].reduce((x, y) => x + y, 0);
  }

  // ------------------------------------------------------------------ engagement & death
  engage(e: EnemyUnit, byId: string) {
    const packId = e.s.pack;
    const group = [...this.enemies.values()].filter((o) => o.s.alive && !o.s.engaged && (o === e || (o.s.pack === packId && !packId.endsWith('-adds'))));
    for (const o of group) {
      o.s.engaged = true;
      if (byId && !o.threat.has(byId)) o.threat.set(byId, 1);
      o.swingAt = this.now + 0.6;
    }
    if (e.def.boss && group.includes(e)) {
      this.announce(`${e.def.name} engages!`, 'boss');
      for (const p of this.players.values()) if (p.s.alive && !e.threat.has(p.id)) e.threat.set(p.id, 1);
    }
  }

  kill(u: Unit, src: Unit | null) {
    u.s.hp = 0;
    u.s.alive = false;
    this.cancelCast(u);
    u.s.auras.clear();
    u.absorbs.clear();
    this.emit({ k: 'death', s: src?.id, t: u.id });
    if (u.team === 'party') {
      u.s.diedAt = this.now;
      u.s.absorb = 0;
      u.s.moving = false;
      if (this.state.phase === 'running') { u.s.deaths++; this.state.deaths++; }
      for (const e of this.enemies.values()) e.threat.delete(u.id);
      this.announce(`${u.s.name} has fallen! (+${DEATH_PENALTY}s)`, 'warn');
      return;
    }
    const e = u;
    e.s.engaged = false;
    e.s.moving = false;
    const mods = this.scaling.modifiers;
    if (!e.def.boss) {
      if (mods.includes('smoldering')) this.createZone(e, 'smolder', e.s.x, e.s.z);
      if (mods.includes('rallying')) {
        for (const o of this.enemies.values()) if (o.s.alive && o.s.engaged && !o.def.boss && dist(o.s.x, o.s.z, e.s.x, e.s.z) < 10) this.applyAura(o, o, 'rallied');
      }
    }
    // pack bookkeeping
    const pack = this.dungeon.packs.find((p) => p.id === e.s.pack);
    if (pack && ![...this.enemies.values()].some((o) => o.s.pack === pack.id && o.s.alive)) {
      this.state.packsLeft = Math.max(0, this.state.packsLeft - 1);
    }
    const boss = this.dungeon.bosses.find((b) => b.id === e.s.pack && e.def.boss);
    if (boss) {
      this.state.bossesDown = this.state.bossesDown ? `${this.state.bossesDown},${boss.id}` : boss.id;
      for (const [id, o] of this.enemies) if (o.s.pack === `${boss.id}-adds` || o.s.pack === `${boss.id}-phase`) { if (o.s.alive) this.kill(o, null); this.enemies.delete(id); this.state.enemies.delete(id); }
      for (const [id, z] of this.zones) if (z.team === 'enemy') this.removeZone(id);
      this.announce(`${e.def.name} has been defeated!`, 'success');
      const cp = this.dungeon.checkpoints.find((c) => c.unlockedBy === boss.id);
      if (cp) this.state.checkpoint = cp.id;
      if (boss.id === this.dungeon.bosses[this.dungeon.bosses.length - 1].id) {
        this.state.chestReady = true;
        this.announce('The Keep’s treasure lies open. Claim it!', 'success');
      }
      for (const p of this.players.values()) if (!p.s.alive) this.respawnInPlace(p);
    }
  }

  private respawnInPlace(p: PlayerUnit) {
    p.s.alive = true;
    p.s.hp = Math.round(p.s.maxHp * 0.6);
    this.emit({ k: 'res', t: p.id });
  }

  // ------------------------------------------------------------------ path helpers used by AI
  pathStep(u: Unit, path: { x: number; z: number }[], speed: number, dt: number) {
    const s = u.s;
    while (path.length && dist(s.x, s.z, path[0].x, path[0].z) < 0.4) path.shift();
    if (!path.length) return false;
    const p = path[0];
    const d = dist(s.x, s.z, p.x, p.z);
    const step = Math.min(d, speed * dt);
    const np = moveWithCollision(this.map, s.x, s.z, ((p.x - s.x) / d) * step, ((p.z - s.z) / d) * step, u.radius);
    s.rot = angleTo(s.x, s.z, p.x, p.z);
    s.x = np.x; s.z = np.z;
    return true;
  }

  pathTo(u: Unit, goal: { x: number; z: number }) {
    if (hasLineOfSight(this.map, u.s.x, u.s.z, goal.x, goal.z)) return [goal];
    return findPath(this.map, { x: u.s.x, z: u.s.z }, goal) ?? [];
  }

  isSafeRoom(x: number, z: number) { return roomAt(this.map, x, z)?.id === this.dungeon.safeRoom; }

  elapsed(): number {
    const end = this.state.runEnd || this.now;
    return this.state.runStart ? end - this.state.runStart + this.state.deaths * DEATH_PENALTY : 0;
  }

  hasAura = hasAura;
}
