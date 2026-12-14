import {
  ABILITIES, AURAS, BOT_ORDERS, INPUT_RATE, angleTo, dist, hasLineOfSight, inArea, isSolidAt, tileToWorld, type BotOrder,
} from '@dungeonbreak/shared';
import { hasAura, type EnemyUnit, type PlayerUnit } from './units.ts';
import type { World } from './world.ts';

/**
 * Server-side companion AI. Bots act through the same intent API as humans
 * (movement inputs + requestCast), so they obey every cooldown, cost and range rule.
 *
 * With humans in the party the bots play *with* them: they assist the human's target,
 * the tank peels enemies off humans, the healer favours humans, and humans can give orders
 * (focus my target, come to me, follow / wait / lead).
 */
export function tickBot(w: World, p: PlayerUnit, dt: number) {
  const s = p.s;
  const mem = p.bot!;
  if (!s.alive) {
    const humansAlive = [...w.players.values()].some((o) => !o.bot && o.s.alive);
    if (w.now - s.diedAt > (w.inCombat && humansAlive ? 25 : 6)) w.release(p.id);
    return;
  }
  if (w.now < mem.nextThink) return keepMoving(w, p);
  mem.nextThink = w.now + 0.1;

  const focus = w.state.botFocus ? w.enemies.get(w.state.botFocus) : undefined;
  if (w.state.botFocus && !focus?.s.alive) w.state.botFocus = '';

  const enemies = [...w.enemies.values()].filter((e) => e.s.alive && e.s.engaged);
  if (inDanger(w, p.s.x, p.s.z, p.radius + 0.3)) {
    say(w, p, 'danger', 'Fire — moving!', 25);
    moveToward(w, p, safeSpot(w, p, p.s), true);
    if (!p.cast) castOffensive(w, p, enemies);
    return;
  }
  if (w.now < w.regroupUntil) {
    const to = w.players.get(w.regroupTo);
    if (to?.s.alive && dist(s.x, s.z, to.s.x, to.s.z) > 4) return moveToward(w, p, safeSpot(w, p, to.s), true);
  }
  if (enemies.length) return combat(w, p, enemies);
  outOfCombat(w, p);
}

function keepMoving(w: World, p: PlayerUnit) {
  if (p.bot!.path.length && !p.cast) stepPath(w, p);
  else p.s.moving = false;
}

// ---------------------------------------------------------------- talking

/** A short speech bubble above the bot. `cooldown` is per line; bots never talk more than once every 3 s. */
function say(w: World, p: PlayerUnit, key: string, text: string, cooldown = 12) {
  const mem = p.bot!;
  if (w.now - mem.lastSay < 3 || w.now < (mem.said.get(key) ?? -1)) return;
  mem.lastSay = w.now;
  mem.said.set(key, w.now + cooldown);
  w.emit({ k: 'say', s: p.id, a: text });
}

// ---------------------------------------------------------------- orders

export function applyOrder(w: World, from: PlayerUnit, kind: string) {
  if (!(BOT_ORDERS as readonly string[]).includes(kind)) return;
  const bots = [...w.players.values()].filter((o) => o.bot && o.s.alive);
  if (!bots.length) return;
  const reply = (text: string, who = bots[0]) => { who.bot!.lastSay = -99; who.bot!.said.delete('order'); say(w, who, 'order', text, 1); };
  switch (kind as BotOrder) {
    case 'focus': {
      const t = w.enemies.get(from.s.targetId);
      w.state.botFocus = t?.s.alive ? t.id : '';
      reply(t?.s.alive ? `On ${t.def.name}!` : 'Target something first.', bots.find((b) => b.hero.role === 'dps') ?? bots[0]);
      break;
    }
    case 'regroup':
      w.regroupUntil = w.now + 4;
      w.regroupTo = from.id;
      if (w.state.botStance === 'wait') w.state.botStance = 'follow';
      reply('Coming!');
      break;
    case 'follow': w.state.botStance = 'follow'; reply('Right behind you.'); break;
    case 'wait': w.state.botStance = 'wait'; reply('Holding here.'); break;
    case 'lead': {
      w.state.botStance = 'lead';
      const guide = pathfinder(w);
      reply(guide ? 'Follow me — I’ll take the next pull.' : 'No one to lead the way.', guide ?? bots[0]);
      break;
    }
  }
}

// ---------------------------------------------------------------- ground safety

/** Does any hostile ground effect (fire, telegraph, cone) cover a circle at (x, z)? */
export function inDanger(w: World, x: number, z: number, r: number): boolean {
  for (const zn of w.state.zones.values()) {
    if (!zn.hostile) continue;
    const area = zn.shape === 'cone' ? { shape: 'cone' as const, radius: zn.radius, arc: zn.arc } : { shape: 'circle' as const, radius: zn.radius };
    if (inArea(area, zn.x, zn.z, zn.angle, x, z, r)) return true;
  }
  return false;
}

const walkable = (w: World, x: number, z: number) =>
  !isSolidAt(w.map, x, z) && !isSolidAt(w.map, x + 0.6, z) && !isSolidAt(w.map, x - 0.6, z) && !isSolidAt(w.map, x, z + 0.6) && !isSolidAt(w.map, x, z - 0.6);

/** The closest walkable point to `goal` (in sight of it) that no hostile ground effect covers. */
export function safeSpot(w: World, p: PlayerUnit, goal: { x: number; z: number }, margin = 0.7): { x: number; z: number } {
  const r = p.radius + margin;
  if (walkable(w, goal.x, goal.z) && !inDanger(w, goal.x, goal.z, r)) return { x: goal.x, z: goal.z };
  for (let ring = 1; ring <= 7; ring++) {
    const d = ring * 1.5;
    let best: { x: number; z: number } | null = null, bestScore = Infinity;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = goal.x + Math.sin(a) * d, z = goal.z + Math.cos(a) * d;
      if (!walkable(w, x, z) || inDanger(w, x, z, r) || !hasLineOfSight(w.map, goal.x, goal.z, x, z)) continue;
      const score = dist(p.s.x, p.s.z, x, z);
      if (score < bestScore) { bestScore = score; best = { x, z }; }
    }
    if (best) return best;
  }
  return { x: goal.x, z: goal.z };
}

// ---------------------------------------------------------------- movement

function stepPath(w: World, p: PlayerUnit) {
  const s = p.s, mem = p.bot!;
  while (mem.path.length && dist(s.x, s.z, mem.path[0].x, mem.path[0].z) < 0.6) mem.path.shift();
  if (!mem.path.length) { s.moving = false; return; }
  const n = mem.path[0];
  const d = dist(s.x, s.z, n.x, n.z);
  w.queueInput(p.id, { seq: s.ackSeq + 1 + p.inputs.length, dx: (n.x - s.x) / d, dz: (n.z - s.z) / d, rot: angleTo(s.x, s.z, n.x, n.z) });
  s.moving = true;
}

function moveToward(w: World, p: PlayerUnit, goal: { x: number; z: number }, urgent = false) {
  const mem = p.bot!;
  if (p.cast && urgent) w.cancelCast(p);
  if (!mem.pathGoal || dist(mem.pathGoal.x, mem.pathGoal.z, goal.x, goal.z) > 1.5 || w.now - mem.pathAt > 0.6) {
    mem.path = w.pathTo(p, goal);
    mem.pathGoal = { x: goal.x, z: goal.z };
    mem.pathAt = w.now;
  }
  stepPath(w, p);
}

function stop(p: PlayerUnit, face?: { x: number; z: number }) {
  p.bot!.path = [];
  p.s.moving = false;
  if (face) p.s.rot = angleTo(p.s.x, p.s.z, face.x, face.z);
}

/**
 * Walk to a safe version of `desired`, or stand still facing `face` once there.
 * Returns true while still moving (callers skip casting that think).
 */
function reposition(w: World, p: PlayerUnit, desired: { x: number; z: number }, face?: { x: number; z: number }, tolerance = 1): boolean {
  if (p.cast) return false; // being in danger is handled before we get here; let the cast finish
  const g = safeSpot(w, p, desired);
  if (dist(p.s.x, p.s.z, g.x, g.z) <= tolerance) { stop(p, face); return false; }
  moveToward(w, p, g);
  return true;
}

// ---------------------------------------------------------------- helpers

const ready = (w: World, p: PlayerUnit, id: string) =>
  (p.s.cds.get(id) ?? 0) <= w.now && (ABILITIES[id].cost ?? 0) <= p.s.res && (ABILITIES[id].gcd === false || p.s.gcdEnd <= w.now);

function tryCast(w: World, p: PlayerUnit, id: string, target?: string, point?: { x: number; z: number }): boolean {
  if (!ready(w, p, id)) return false;
  const err = w.requestCast(p.id, { id, target, x: point?.x, z: point?.z });
  return err === null && (p.cast?.ability.id === id || (p.s.cds.get(id) ?? 0) > w.now || ABILITIES[id].cooldown === 0);
}

const humans = (w: World) => [...w.players.values()].filter((o) => !o.bot);

function tank(w: World): PlayerUnit | undefined {
  return [...w.players.values()].find((o) => o.hero.role === 'tank' && o.s.alive);
}

/** The bot that walks the route when told to lead: the tank if it is a bot, otherwise the first living bot. */
function pathfinder(w: World): PlayerUnit | undefined {
  const t = tank(w);
  if (t?.bot) return t;
  return [...w.players.values()].find((o) => o.bot && o.s.alive);
}

function leader(w: World, p: PlayerUnit): PlayerUnit | undefined {
  const alive = humans(w).filter((o) => o.s.alive);
  if (alive.length && w.state.botStance !== 'lead') return alive[0];
  const guide = alive.length ? pathfinder(w) : tank(w);
  return guide && guide !== p ? guide : undefined;
}

const usable = (e: EnemyUnit | undefined): e is EnemyUnit => !!e && e.s.alive && e.s.engaged && !hasAura(e, 'ember_shield');

/** What the humans want dead: an explicit focus order, else the first human's current target. */
function humanTarget(w: World): EnemyUnit | undefined {
  const focus = w.enemies.get(w.state.botFocus);
  if (usable(focus)) return focus;
  for (const h of humans(w)) { const t = w.enemies.get(h.s.targetId); if (usable(t)) return t; }
  return undefined;
}

function interruptTarget(w: World, p: PlayerUnit, enemies: EnemyUnit[], range: number) {
  return enemies.find((e) => e.cast?.ability.interruptible && w.now < e.s.castEnd - 0.2 && w.now > e.s.castStart + 0.35
    && dist(p.s.x, p.s.z, e.s.x, e.s.z) - e.radius <= range && hasLineOfSight(w.map, p.s.x, p.s.z, e.s.x, e.s.z));
}

function mainTarget(w: World, p: PlayerUnit, enemies: EnemyUnit[]): EnemyUnit {
  const ht = humanTarget(w);
  if (ht) return ht;
  const t = tank(w);
  const tt = t && t !== p ? w.enemies.get(t.s.targetId) : undefined;
  if (usable(tt)) return tt;
  const vulnerable = enemies.filter((e) => !hasAura(e, 'ember_shield'));
  const pool = vulnerable.length ? vulnerable : enemies;
  // casters and healers first, then lowest health
  const prio = (e: EnemyUnit) => (e.def.role === 'support' ? 0 : e.def.id === 'ember_acolyte' ? 0 : e.def.role === 'caster' ? 1 : 2);
  return pool.sort((a, b) => prio(a) - prio(b) || a.s.hp - b.s.hp)[0];
}

function castOffensive(w: World, p: PlayerUnit, enemies: EnemyUnit[]) {
  if (!enemies.length) return;
  const t = mainTarget(w, p, enemies);
  const instants: Record<string, string[]> = {
    vanguard: ['shield_bash', 'ground_slam'], shadowblade: ['kick', 'blade_flurry'], emberweaver: ['counterspell', 'flame_burst'], dawnkeeper: ['divine_barrier'],
  };
  for (const id of instants[p.hero.id] ?? []) if (tryCast(w, p, id, t.id)) return;
}

// ---------------------------------------------------------------- combat

function combat(w: World, p: PlayerUnit, enemies: EnemyUnit[]) {
  const s = p.s;
  const role = p.hero.id;
  // universal: interrupt anything castable in reach
  const intId = { vanguard: 'shield_bash', shadowblade: 'kick', emberweaver: 'counterspell' }[role as 'vanguard'];
  if (intId && ready(w, p, intId)) {
    const it = interruptTarget(w, p, enemies, ABILITIES[intId].range);
    const spell = it?.cast?.ability.name;
    if (it && tryCast(w, p, intId, it.id)) { say(w, p, 'interrupt', `Interrupted ${spell}!`, 10); return; }
  }
  if (role === 'vanguard') return tankLogic(w, p, enemies);
  if (role === 'dawnkeeper') return healerLogic(w, p, enemies);
  const t = mainTarget(w, p, enemies);
  s.targetId = t.id;
  if (role === 'emberweaver') {
    if (s.hp < s.maxHp * 0.35 && tryCast(w, p, 'blink')) return;
    const d = dist(s.x, s.z, t.s.x, t.s.z);
    const desired = d > 30 || !hasLineOfSight(w.map, s.x, s.z, t.s.x, t.s.z) ? t.s : d < 6 ? awayFrom(t, p, 17) : s;
    if (reposition(w, p, desired, t.s, desired === s ? 1 : 3)) return;
    if (p.cast) return;
    const cluster = enemies.filter((e) => dist(e.s.x, e.s.z, t.s.x, t.s.z) < 5).length;
    if (cluster >= 3 && tryCast(w, p, 'meteor', t.id, { x: t.s.x, z: t.s.z })) return;
    if (cluster >= 2 && !t.s.moving && tryCast(w, p, 'burning_ground', t.id, { x: t.s.x, z: t.s.z })) return;
    if (tryCast(w, p, 'flame_burst', t.id)) return;
    tryCast(w, p, 'firebolt', t.id);
    return;
  }
  // shadowblade
  if (s.hp < s.maxHp * 0.4 && tryCast(w, p, 'evasion')) say(w, p, 'evasion', 'Evading!', 30);
  const d = dist(s.x, s.z, t.s.x, t.s.z) - t.radius;
  if (d > 9 && !inDanger(w, t.s.x, t.s.z, 2) && tryCast(w, p, 'shadowstep', t.id)) return;
  if (reposition(w, p, d > 2.2 ? behind(t, 1.6) : s, t.s)) return;
  const near = enemies.filter((e) => dist(s.x, s.z, e.s.x, e.s.z) < 5).length;
  if (near >= 3 && tryCast(w, p, 'blade_flurry')) return;
  if (!hasAura(t, 'deadly_poison') && t.s.hp > 2500 && tryCast(w, p, 'poisoned_blade', t.id)) return;
  tryCast(w, p, 'quick_strike', t.id);
}

function tankLogic(w: World, p: PlayerUnit, enemies: EnemyUnit[]) {
  const s = p.s;
  if (s.hp < s.maxHp * 0.45 && tryCast(w, p, 'shield_wall')) say(w, p, 'wall', 'Shield Wall!', 30);
  const boss = enemies.find((e) => e.def.boss);
  if (boss?.cast?.ability.id === 'sundering_blow' && tryCast(w, p, 'shield_wall')) say(w, p, 'wall', 'Shield Wall!', 30);
  // enemies hitting someone else → taunt, humans first
  const isHuman = (id: string) => !w.players.get(id)?.bot;
  const loose = enemies.filter((e) => e.s.targetId && e.s.targetId !== p.id && !e.def.preferRange)
    .sort((a, b) => Number(isHuman(b.s.targetId)) - Number(isHuman(a.s.targetId)))[0];
  if (loose && tryCast(w, p, 'challenge', loose.id)) {
    const victim = w.players.get(loose.s.targetId);
    say(w, p, 'taunt', victim && !victim.bot ? `I've got it, ${victim.s.name}!` : 'I’ve got it!', 15);
    return;
  }
  const near0 = [...enemies].sort((a, b) => dist(s.x, s.z, a.s.x, a.s.z) - dist(s.x, s.z, b.s.x, b.s.z))[0];
  const t = usable(boss) ? boss : loose ?? humanTarget(w) ?? near0;
  s.targetId = t.id;
  // drag the enemy out of anything burning: walk to clear ground, it follows
  if (inDanger(w, t.s.x, t.s.z, t.radius)) {
    const clear = safeSpot(w, p, s, 3.5);
    if (dist(s.x, s.z, clear.x, clear.z) > 1.5) { moveToward(w, p, clear); return; }
  }
  const d = dist(s.x, s.z, t.s.x, t.s.z) - t.radius;
  if (reposition(w, p, d > 2.4 ? t.s : s, t.s)) return;
  const near = enemies.filter((e) => dist(s.x, s.z, e.s.x, e.s.z) - e.radius < 6).length;
  if (near >= 2 && tryCast(w, p, 'ground_slam')) return;
  if (near >= 2 && tryCast(w, p, 'cleave')) return;
  tryCast(w, p, 'shield_strike', t.id);
}

function healerLogic(w: World, p: PlayerUnit, enemies: EnemyUnit[]) {
  const s = p.s;
  const party = [...w.players.values()];
  const alive = party.filter((o) => o.s.alive);
  const dead = party.filter((o) => !o.s.alive).sort((a, b) => Number(!!a.bot) - Number(!!b.bot)); // humans first
  if (dead.length && ready(w, p, 'dawns_return') && !p.cast) {
    const d = dead[0];
    if (dist(s.x, s.z, d.s.x, d.s.z) > 28) return moveToward(w, p, safeSpot(w, p, d.s));
    if (tryCast(w, p, 'dawns_return', d.id)) { say(w, p, 'bres', `Rise, ${d.s.name}!`, 5); return stop(p); }
  }
  const t = tank(w);
  const anchor = t ?? alive.find((o) => !o.bot) ?? alive[0];
  // stay near the tank, in sight, out of whatever is burning
  if (anchor && anchor !== p) {
    const d = dist(s.x, s.z, anchor.s.x, anchor.s.z);
    const los = hasLineOfSight(w.map, s.x, s.z, anchor.s.x, anchor.s.z);
    if (reposition(w, p, d > 22 || !los ? anchor.s : s, undefined, d > 22 || !los ? 6 : 1)) return;
  } else stop(p);
  if (p.cast) return;
  if (s.res < s.maxRes * 0.2) say(w, p, 'oom', 'Low on mana!', 40);
  // humans count as a little more hurt than they are: they are who the player cares about
  const hurt = alive.map((o) => ({ o, pct: o.s.hp / o.s.maxHp, prio: o.s.hp / o.s.maxHp - (o.bot ? 0 : 0.1) })).sort((a, b) => a.prio - b.prio);
  const low = hurt[0];
  const dispel = alive.find((o) => o.s.auras.some((a) => AURAS[a.id]?.dispellable));
  if (t && t.s.hp < t.s.maxHp * 0.8 && !hasAura(t, 'divine_barrier') && tryCast(w, p, 'divine_barrier', t.id)) return;
  if (low && low.pct < 0.55 && low.o !== t && !hasAura(low.o, 'divine_barrier') && tryCast(w, p, 'divine_barrier', low.o.id)) return;
  const injured = hurt.filter((h) => h.pct < 0.8);
  if (injured.length >= 3) {
    const cx = injured.reduce((a, h) => a + h.o.s.x, 0) / injured.length;
    const cz = injured.reduce((a, h) => a + h.o.s.z, 0) / injured.length;
    if (tryCast(w, p, 'radiant_circle', undefined, { x: cx, z: cz })) return;
  }
  if (dispel && tryCast(w, p, 'purify', dispel.id)) { say(w, p, 'dispel', `Cleansing ${dispel.s.name}.`, 20); return; }
  if (low && low.pct < 0.45 && s.res > s.maxRes * 0.15 && tryCast(w, p, 'greater_mend', low.o.id)) return;
  if (low && low.pct < 0.85 && tryCast(w, p, 'mend', low.o.id)) return;
  if (s.res > s.maxRes * 0.5) {
    const target = mainTarget(w, p, enemies);
    s.targetId = target.id;
    tryCast(w, p, 'smite', target.id);
  }
}

function behind(t: EnemyUnit, d: number) {
  return { x: t.s.x - Math.sin(t.s.rot) * (t.radius + d), z: t.s.z - Math.cos(t.s.rot) * (t.radius + d) };
}

function awayFrom(t: EnemyUnit, p: PlayerUnit, d: number) {
  const dx = p.s.x - t.s.x, dz = p.s.z - t.s.z;
  const m = Math.hypot(dx, dz) || 1;
  return { x: t.s.x + (dx / m) * d, z: t.s.z + (dz / m) * d };
}

// ---------------------------------------------------------------- out of combat

function outOfCombat(w: World, p: PlayerUnit) {
  const s = p.s;
  const waiting = w.state.botStance === 'wait';
  if (p.hero.id === 'dawnkeeper' && !p.cast) {
    const low = [...w.players.values()].filter((o) => o.s.alive && o.s.hp < o.s.maxHp * 0.7)[0];
    if (low && tryCast(w, p, 'mend', low.id)) return stop(p);
  }
  if (p.cast) return;
  const dead = [...w.players.values()].filter((o) => !o.s.alive && (!waiting || dist(s.x, s.z, o.s.x, o.s.z) < 12))
    .sort((a, b) => Number(!!a.bot) - Number(!!b.bot))[0];
  if (dead) {
    if (dist(s.x, s.z, dead.s.x, dead.s.z) > 3.5) return moveToward(w, p, dead.s);
    stop(p);
    if (w.interact(p.id) === null) say(w, p, 'revive-' + dead.id, dead.bot ? `Up you get, ${dead.s.name}.` : `Hold on, ${dead.s.name} — reviving you.`, 20);
    return;
  }
  if (waiting) return stop(p);
  const lead = leader(w, p);
  if (lead) {
    const slot = p.bot!.slot;
    const ang = lead.s.rot + Math.PI + (slot - 1.5) * 0.7;
    const goal = safeSpot(w, p, { x: lead.s.x + Math.sin(ang) * 3.5, z: lead.s.z + Math.cos(ang) * 3.5 });
    if (dist(s.x, s.z, goal.x, goal.z) > 2.5) return moveToward(w, p, goal);
    return stop(p);
  }
  // I lead (no humans, or told to lead): walk the route, waiting for the party to be healthy and together
  const injured = [...w.players.values()].some((o) => o.s.alive && o.s.hp < o.s.maxHp * 0.75);
  const allHere = [...w.players.values()].every((o) => !o.s.alive || dist(o.s.x, o.s.z, s.x, s.z) < 12);
  if (injured || !allHere) return stop(p);
  if (w.state.chestReady) {
    const c = tileToWorld(w.map, w.dungeon.chest[0], w.dungeon.chest[1]);
    if (dist(s.x, s.z, c.x, c.z) > 3) return moveToward(w, p, c);
    if (!humans(w).length) w.interact(p.id); // leave the chest to the humans
    else { say(w, p, 'chest', 'The treasure is yours — open it!', 30); stop(p); }
    return;
  }
  const next = nextObjective(w);
  if (next) { say(w, p, 'pull', 'Pulling the next pack!', 40); moveToward(w, p, next); }
  else stop(p);
}

function nextObjective(w: World): { x: number; z: number } | null {
  for (const id of w.dungeon.route) {
    const alive = [...w.enemies.values()].filter((e) => e.s.pack === id && e.s.alive);
    if (alive.length) return { x: alive[0].s.x, z: alive[0].s.z };
  }
  return null;
}

export const BOT_NAMES = ['Brannoc', 'Sella', 'Ivar', 'Mirelle', 'Tobin', 'Quill'];
export { INPUT_RATE };
