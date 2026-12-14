import { ABILITIES, angleTo, dist, hasLineOfSight, tileToWorld, type AbilityDef } from '@dungeonbreak/shared';
import { auraMult, hasAura, hasteOf, isStunned, type EnemyUnit, type PlayerUnit, type Unit } from './units.ts';
import type { World } from './world.ts';

const AGGRO_RANGE = 9;
const BOSS_AGGRO_RANGE = 13;

export function tickEnemy(w: World, e: EnemyUnit, dt: number) {
  const s = e.s;
  if (!s.alive) return;
  if (!s.engaged) return tryAggro(w, e);

  if (w.scaling.modifiers.includes('frenzied') && !e.def.boss && s.hp < s.maxHp * 0.3 && !hasAura(e, 'frenzied')) w.applyAura(e, e, 'frenzied');
  if (e.def.boss) bossTick(w, e);

  const tgt = pickTarget(w, e);
  if (!tgt) { s.targetId = ''; s.moving = false; return; }
  s.targetId = tgt.id;
  if (w.isSafeRoom(tgt.s.x, tgt.s.z) && !e.def.boss) return evadePack(w, e);
  if (isStunned(e)) { s.moving = false; return; }

  if (e.cast) {
    if (w.now >= s.castEnd) finishEnemyCast(w, e);
    else { s.moving = false; if (!e.cast.ability.telegraph) s.rot = angleTo(s.x, s.z, tgt.s.x, tgt.s.z); return; }
  }
  if (w.now >= e.lockoutUntil) {
    for (const a of e.def.abilities) {
      if (a.hpBelow && s.hp > s.maxHp * a.hpBelow) continue;
      if ((e.cds.get(a.id) ?? 0) > w.now) continue;
      if (startEnemyAbility(w, e, ABILITIES[a.id], tgt)) { s.moving = false; return; }
    }
  }

  const d = dist(s.x, s.z, tgt.s.x, tgt.s.z) - e.radius - tgt.radius;
  const los = hasLineOfSight(w.map, s.x, s.z, tgt.s.x, tgt.s.z);
  const desired = e.def.preferRange ? e.def.preferRange : Math.max(0.6, e.def.melee.range * 0.75);
  if (d > desired || !los) {
    if (w.now - e.pathAt > 0.4 || !e.path.length) { e.path = w.pathTo(e, { x: tgt.s.x, z: tgt.s.z }); e.pathAt = w.now; }
    s.moving = w.pathStep(e, e.path, e.def.speed * auraMult(e, 'speedMult'), dt);
  } else {
    s.moving = false;
    s.rot = angleTo(s.x, s.z, tgt.s.x, tgt.s.z);
  }
  separate(w, e, dt);

  if (d <= e.def.melee.range + 0.3 && los && w.now >= e.swingAt) {
    e.swingAt = w.now + e.def.melee.interval / hasteOf(e);
    w.emit({ k: 'fx', s: e.id, t: tgt.id, a: 'melee' });
    w.damage(e, tgt, e.def.melee.damage, 'melee:' + e.def.id);
  }
}

function tryAggro(w: World, e: EnemyUnit) {
  const range = e.def.boss ? BOSS_AGGRO_RANGE : AGGRO_RANGE;
  for (const p of w.players.values()) {
    if (!p.s.alive || w.isSafeRoom(p.s.x, p.s.z)) continue;
    if (dist(p.s.x, p.s.z, e.s.x, e.s.z) <= range && hasLineOfSight(w.map, p.s.x, p.s.z, e.s.x, e.s.z)) {
      w.engage(e, p.id);
      return;
    }
  }
}

function pickTarget(w: World, e: EnemyUnit): PlayerUnit | undefined {
  if (e.tauntUntil > w.now) {
    const t = w.players.get(e.tauntBy);
    if (t?.s.alive) return t;
  }
  let best: PlayerUnit | undefined, bt = -1;
  for (const [id, v] of e.threat) {
    const p = w.players.get(id);
    if (p?.s.alive && v > bt) { bt = v; best = p; }
  }
  if (!best) {
    let bd = Infinity;
    for (const p of w.players.values()) {
      if (!p.s.alive) continue;
      const d = dist(p.s.x, p.s.z, e.s.x, e.s.z);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) e.threat.set(best.id, 1);
  }
  return best;
}

function separate(w: World, e: EnemyUnit, dt: number) {
  for (const o of w.enemies.values()) {
    if (o === e || !o.s.alive) continue;
    const dx = e.s.x - o.s.x, dz = e.s.z - o.s.z;
    const d = Math.hypot(dx, dz), min = (e.radius + o.radius) * 0.95;
    if (d > 0.001 && d < min) {
      const push = Math.min(min - d, 2.5 * dt);
      const nx = e.s.x + (dx / d) * push, nz = e.s.z + (dz / d) * push;
      const np = { x: nx, z: nz };
      if (hasLineOfSight(w.map, e.s.x, e.s.z, np.x, np.z)) { e.s.x = np.x; e.s.z = np.z; }
    }
  }
}

function evadePack(w: World, e: EnemyUnit) {
  for (const o of w.enemies.values()) {
    if (o.s.pack !== e.s.pack || !o.s.alive) continue;
    w.cancelCast(o);
    o.s.engaged = false; o.threat.clear(); o.s.targetId = '';
    o.s.hp = o.s.maxHp; o.s.x = o.spawnX; o.s.z = o.spawnZ; o.s.rot = o.spawnRot; o.s.moving = false;
  }
}

function startEnemyAbility(w: World, e: EnemyUnit, ab: AbilityDef, tgt: PlayerUnit): boolean {
  if (!ab) return false;
  const s = e.s;
  let target: Unit | undefined;
  if (ab.target === 'enemy') {
    target = tgt;
    // bosses aim interruptible bolts at someone other than the tank to spread pressure
    if (e.def.boss && ab.interruptible) {
      const others = [...w.players.values()].filter((p) => p.s.alive && p !== tgt);
      if (others.length) target = others[Math.floor(w.rng.next() * others.length)];
    }
    const d = dist(s.x, s.z, target.s.x, target.s.z) - e.radius - target.radius;
    if (d > ab.range || !hasLineOfSight(w.map, s.x, s.z, target.s.x, target.s.z)) return false;
  } else if (ab.target === 'ally') {
    const allies = [...w.enemies.values()].filter((o) => o.s.alive && o.s.engaged && dist(s.x, s.z, o.s.x, o.s.z) <= ab.range);
    const isHeal = ab.effects.some((f) => f.type === 'heal');
    if (isHeal) {
      target = allies.filter((o) => o.s.hp < o.s.maxHp * 0.75).sort((a, b) => a.s.hp / a.s.maxHp - b.s.hp / b.s.maxHp)[0];
    } else {
      const aura = ab.effects.find((f) => f.type === 'aura');
      const auraId = aura && aura.type === 'aura' ? aura.aura : '';
      const cands = allies.filter((o) => !hasAura(o, auraId));
      target = cands.find((o) => o !== e) ?? cands[0];
    }
    if (!target) return false;
  }
  e.cds.set(ab.id, w.now + ab.cooldown * e.cdScale);
  const facing = target ? angleTo(s.x, s.z, target.s.x, target.s.z) : s.rot;
  s.rot = facing;
  const point = { x: target?.s.x ?? s.x, z: target?.s.z ?? s.z };
  if (ab.castTime <= 0) {
    w.resolve({ caster: e, ability: ab, target, point, facing });
    return true;
  }
  const ct = ab.castTime / hasteOf(e);
  e.cast = { ability: ab, targetId: target?.id ?? '', x: point.x, z: point.z, facing };
  if (ab.telegraph) {
    const a = ab.telegraph.area;
    const at = ab.telegraph.at === 'self' ? { x: s.x, z: s.z } : point;
    if (ab.telegraph.at === 'self') { e.cast.x = s.x; e.cast.z = s.z; }
    const zs = w.addZoneState('telegraph', 'danger', true, at.x, at.z, a.radius, ct, a.shape, a.shape === 'cone' ? a.arc : 0, facing);
    e.cast.zoneId = zs.id;
  }
  s.castId = ab.id;
  s.castStart = w.now;
  s.castEnd = w.now + ct;
  w.emit({ k: 'cast', s: e.id, a: ab.id, t: target?.id });
  return true;
}

function finishEnemyCast(w: World, e: EnemyUnit) {
  const c = e.cast!;
  const ab = c.ability;
  if (c.zoneId) w.removeZone(c.zoneId);
  e.cast = undefined;
  e.s.castId = '';
  if (ab.id === 'feed_the_flame') {
    const sorc = [...w.enemies.values()].find((o) => o.def.id === 'sorcerer' && o.s.alive);
    if (sorc) { w.applyAura(sorc, sorc, 'kindled'); w.announce('The Ashbound Sorcerer grows Kindled!', 'warn'); }
    return;
  }
  const target = c.targetId ? w.unit(c.targetId) : undefined;
  if (c.targetId && (!target || !target.s.alive)) return;
  if (target && !ab.telegraph) {
    if (!hasLineOfSight(w.map, e.s.x, e.s.z, target.s.x, target.s.z)) { w.emit({ k: 'fx', s: e.id, a: 'fizzle' }); return; }
    if (dist(e.s.x, e.s.z, target.s.x, target.s.z) > ab.range + e.radius + 8) return;
  }
  w.resolve({ caster: e, ability: ab, target, point: { x: c.x, z: c.z }, facing: c.facing });
}

// ---------------------------------------------------------------- bosses
export function onBossDamaged(w: World, e: EnemyUnit) {
  const pct = e.s.hp / e.s.maxHp;
  if (e.def.id === 'sorcerer') {
    if (e.bossPhase === 0 && pct <= 0.6) {
      e.bossPhase = 1;
      w.cancelCast(e);
      w.applyAura(e, e, 'ember_shield');
      w.announce('The Sorcerer wraps himself in an Ember Shield! Slay the Ember Acolytes — interrupt Feed the Flame!', 'boss');
      const room = w.dungeon.bosses.find((b) => b.id === 'sorcerer')!;
      const c = tileToWorld(w.map, room.tile[0], room.tile[1]);
      const spots = [[-7, 5], [7, 5], [0, -8]];
      const ids = [...w.players.keys()];
      spots.forEach(([dx, dz], i) => {
        const add = w.spawnEnemy('ember_acolyte', c.x + dx, c.z + dz, 'sorcerer-phase', 0, true);
        w.engage(add, ids[i % Math.max(1, ids.length)] ?? '');
        w.emit({ k: 'fx', s: add.id, a: 'spawn', x: add.s.x, z: add.s.z });
      });
    } else if (e.bossPhase === 2 && pct <= 0.3) {
      e.bossPhase = 3;
      e.cdScale = 0.6;
      e.nextScript = w.now + 8;
      w.announce('Rising Inferno! The Sorcerer’s fire grows stronger every few seconds — finish him!', 'boss');
    }
  } else if (e.def.id === 'warden') {
    if (e.bossPhase === 0 && pct <= 0.4) {
      e.bossPhase = 1;
      e.cdScale = 0.75;
      e.cds.set('call_the_fallen', w.now);
      w.announce('The Hollow Warden bellows — the dead answer his call!', 'boss');
    }
  }
}

function bossTick(w: World, e: EnemyUnit) {
  if (e.def.id !== 'sorcerer') return;
  if (e.bossPhase === 1) {
    const acolytes = [...w.enemies.values()].some((o) => o.def.id === 'ember_acolyte' && o.s.alive);
    if (!acolytes) {
      e.bossPhase = 2;
      const i = e.s.auras.findIndex((a) => a.id === 'ember_shield');
      if (i >= 0) w.removeAuraAt(e, i);
      w.announce('The Ember Shield shatters!', 'success');
    }
  } else if (e.bossPhase === 3 && w.now >= e.nextScript) {
    e.nextScript = w.now + 10;
    w.applyAura(e, e, 'inferno');
  }
}
