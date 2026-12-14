import { describe, expect, it } from 'vitest';
import { ABILITIES, GameState, computeStats, groundAim } from '@dungeonbreak/shared';
import { World } from '../../apps/server/src/sim/world.ts';

function setup(heroes = ['vanguard', 'emberweaver']) {
  const st = new GameState();
  const w = new World(st, 7);
  heroes.forEach((h, i) => w.addPlayer(`p${i}`, `P${i}`, h, computeStats(h, []), ''));
  w.startRun(0);
  for (let i = 0; i < 120; i++) w.tick(0.05); // through the countdown
  return { st, w };
}

function nearbyEnemy(w: World, p = 'p0') {
  const e = [...w.enemies.values()].find((x) => x.s.pack === 'p1')!;
  const pl = w.players.get(p)!;
  pl.s.x = e.s.x; pl.s.z = e.s.z - 2.5;
  return e;
}

describe('combat rules', () => {
  it('rejects abilities the hero does not have and respects cooldowns', () => {
    const { w } = setup();
    const e = nearbyEnemy(w);
    expect(w.requestCast('p0', { id: 'firebolt', target: e.id })).toBe('Unknown ability');
    expect(w.requestCast('p0', { id: 'challenge', target: e.id })).toBeNull();
    expect(w.requestCast('p0', { id: 'challenge', target: e.id })).toBe('Not ready yet');
  });

  it('damage creates threat and the tank holds aggro over a dps', () => {
    const { w } = setup();
    const e = nearbyEnemy(w);
    const dps = w.players.get('p1')!;
    dps.s.x = e.s.x + 12; dps.s.z = e.s.z;
    w.requestCast('p0', { id: 'shield_strike', target: e.id });
    for (let i = 0; i < 30; i++) w.tick(0.05);
    w.requestCast('p1', { id: 'flame_burst', target: e.id });
    for (let i = 0; i < 4; i++) w.tick(0.05);
    expect(e.s.engaged).toBe(true);
    expect(e.threat.get('p0')!).toBeGreaterThan(e.threat.get('p1')!);
    expect(e.s.targetId).toBe('p0');
  });

  it('interrupts cancel interruptible casts and lock the caster out', () => {
    const { w } = setup();
    const acolyte = [...w.enemies.values()].find((x) => x.def.id === 'acolyte')!;
    const tank = w.players.get('p0')!;
    tank.s.x = acolyte.s.x; tank.s.z = acolyte.s.z - 2;
    w.engage(acolyte, 'p0');
    let guard = 0;
    while (!acolyte.cast && guard++ < 200) w.tick(0.05);
    expect(acolyte.cast?.ability.interruptible).toBe(true);
    expect(w.requestCast('p0', { id: 'shield_bash', target: acolyte.id })).toBeNull();
    expect(acolyte.cast).toBeUndefined();
    expect(acolyte.lockoutUntil).toBeGreaterThan(w.now);
    expect(tank.s.interrupts).toBe(1);
  });

  it('casting is cancelled by movement', () => {
    const { w } = setup();
    const e = nearbyEnemy(w, 'p1');
    expect(w.requestCast('p1', { id: 'firebolt', target: e.id })).toBeNull();
    expect(w.players.get('p1')!.s.castId).toBe('firebolt');
    w.queueInput('p1', { seq: 1, dx: 1, dz: 0, rot: 0 });
    w.tick(0.05);
    expect(w.players.get('p1')!.s.castId).toBe('');
  });

  it('client movement is speed-capped by the server', () => {
    const { w } = setup();
    const p = w.players.get('p0')!;
    const x0 = p.s.x;
    w.queueInput('p0', { seq: 1, dx: 50, dz: 0, rot: 0 });
    w.tick(0.05);
    expect(p.s.x - x0).toBeLessThanOrEqual(6.5 / 20 + 1e-6);
  });

  it('frontal abilities turn the caster toward its target; a forward blink does not', () => {
    const { w } = setup();
    const e = nearbyEnemy(w);
    const tank = w.players.get('p0')!;
    tank.s.rot = Math.PI; // facing away from the enemy
    tank.s.res = 100;
    w.setTarget('p0', e.id);
    const hp0 = e.s.hp;
    expect(w.requestCast('p0', { id: 'cleave' })).toBeNull();
    expect(e.s.hp).toBeLessThan(hp0);

    const mage = w.players.get('p1')!;
    mage.s.x = e.s.x - 12; mage.s.z = e.s.z - 12; mage.s.rot = 0; // facing north, enemy to the north-east
    w.setTarget('p1', e.id);
    const x0 = mage.s.x, z0 = mage.s.z;
    expect(w.requestCast('p1', { id: 'blink' })).toBeNull();
    // straight ahead (walls may nudge it sideways a little), not toward the enemy to the east
    expect(Math.abs(mage.s.x - x0)).toBeLessThan(1);
    expect(mage.s.z - z0).toBeGreaterThan(3);
  });

  it('harmful ground spells land on the enemy target; without one, at the cursor', () => {
    const target = { x: 10, z: 20 }, cursor = { x: -5, z: 3 };
    expect(groundAim(ABILITIES.meteor, target, cursor)).toEqual(target);
    expect(groundAim(ABILITIES.burning_ground, target, cursor)).toEqual(target);
    expect(groundAim(ABILITIES.meteor, undefined, cursor)).toEqual(cursor);
    // a healing circle stays where the healer aims it
    expect(groundAim(ABILITIES.radiant_circle, target, cursor)).toEqual(cursor);
  });
});
