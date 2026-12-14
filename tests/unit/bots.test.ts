import { describe, expect, it } from 'vitest';
import { GameState, ZoneState, computeStats, dist } from '@dungeonbreak/shared';
import { World } from '../../apps/server/src/sim/world.ts';
import { inDanger, safeSpot } from '../../apps/server/src/sim/bots.ts';

/** One human emberweaver plus three companion bots, past the countdown. */
function solo() {
  const st = new GameState();
  const w = new World(st, 3);
  w.addPlayer('me', 'Me', 'emberweaver', computeStats('emberweaver', []), '');
  ['vanguard', 'dawnkeeper', 'shadowblade'].forEach((h, i) => w.addPlayer(`bot${i}`, `Bot${i}`, h, computeStats(h, []), '', true));
  w.startRun(0);
  for (let i = 0; i < 120; i++) w.tick(0.05);
  const says: string[] = [];
  const run = (secs: number) => { for (let t = 0; t < secs; t += 0.05) { w.tick(0.05); for (const e of w.flushEvents()) if (e.k === 'say') says.push(e.a!); } };
  return { st, w, run, says, me: w.players.get('me')! };
}

function fire(st: GameState, x: number, z: number, radius = 3) {
  const zs = new ZoneState();
  Object.assign(zs, { id: 'fire', kind: 'zone', look: 'fire', hostile: true, shape: 'circle', x, z, radius, start: 0, end: 1e6 });
  st.zones.set('fire', zs);
}

describe('companion bots', () => {
  it('pick a standing spot outside hostile ground effects', () => {
    const { st, w } = solo();
    const bot = w.players.get('bot2')!;
    fire(st, bot.s.x, bot.s.z, 3);
    const spot = safeSpot(w, bot, bot.s);
    expect(inDanger(w, spot.x, spot.z, bot.radius)).toBe(false);
    expect(dist(spot.x, spot.z, bot.s.x, bot.s.z)).toBeLessThan(8);
  });

  it('walk out of fire they are standing in', () => {
    const { st, w, run } = solo();
    const bot = w.players.get('bot1')!;
    fire(st, bot.s.x, bot.s.z, 3);
    run(2);
    expect(inDanger(w, bot.s.x, bot.s.z, bot.radius)).toBe(false);
  });

  it('follow the human, and hold still when told to wait', () => {
    const { w, run, me } = solo();
    me.s.z += 14; // the human walks north through the gate hall corridor
    run(5);
    for (const id of ['bot0', 'bot1', 'bot2']) expect(dist(w.players.get(id)!.s.x, w.players.get(id)!.s.z, me.s.x, me.s.z)).toBeLessThan(7);
    w.order('me', 'wait');
    const before = w.players.get('bot1')!.s.z;
    me.s.z -= 10;
    run(4);
    expect(w.players.get('bot1')!.s.z).toBeCloseTo(before, 0);
  });

  it('lead order: the tank companion walks to the next pack while the human stays close', () => {
    const { w, st, run, me, says } = solo();
    w.order('me', 'lead');
    expect(st.botStance).toBe('lead');
    const tank = w.players.get('bot0')!;
    const z0 = tank.s.z;
    for (let t = 0; t < 6; t += 0.5) { run(0.5); me.s.x = tank.s.x; me.s.z = tank.s.z - 3; }
    expect(tank.s.z).toBeGreaterThan(z0 + 8);
    expect(says.some((s) => /Follow me/.test(s))).toBe(true);
  });

  it('focus order: damage companions attack the human’s target', () => {
    const { w, st, run, me, says } = solo();
    const pack = [...w.enemies.values()].filter((e) => e.s.pack === 'p1');
    const target = pack[pack.length - 1];
    me.s.x = target.s.x; me.s.z = target.s.z - 14;
    for (const id of ['bot0', 'bot1', 'bot2']) { const b = w.players.get(id)!; b.s.x = me.s.x + 1; b.s.z = me.s.z; }
    w.setTarget('me', target.id);
    w.requestCast('me', { id: 'flame_burst', target: target.id });
    w.order('me', 'focus');
    expect(st.botFocus).toBe(target.id);
    run(1);
    expect(w.players.get('bot2')!.s.targetId).toBe(target.id);
    expect(says.some((s) => s.startsWith('On '))).toBe(true);
  });
});
