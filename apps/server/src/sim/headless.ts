import { GameState, HERO_ORDER, companionGear, computeStats } from '@dungeonbreak/shared';
import { World } from './world.ts';
import { BOT_NAMES } from './bots.ts';

export interface HeadlessResult {
  completed: boolean;
  time: number;
  deaths: number;
  wipes: number;
  packsLeft: number;
  bossesDown: string;
  log: string[];
  taken: Record<string, number>;
  casts: Record<string, number>;
  players: { hero: string; dmg: number; heal: number; taken: number; interrupts: number; deaths: number }[];
}

/** Runs a full dungeon with four companion bots and no network. */
/** `ilvl` gives every bot a full set of companion gear at that item level (0 = no gear). */
export function runHeadless(level = 0, seed = 1, maxSeconds = 40 * 60, heroes: string[] = [...HERO_ORDER], ilvl = 0): HeadlessResult {
  const state = new GameState();
  const w = new World(state, seed);
  const log: string[] = [];
  let wipes = 0;
  let done = false;
  const taken: Record<string, number> = {};
  const casts: Record<string, number> = {};
  w.onAnnounce = (a) => {
    log.push(`[${w.elapsed().toFixed(0).padStart(4)}s] ${a.text}`);
    if (a.text.includes('party has fallen')) wipes++;
  };
  w.onChestOpened = () => { done = true; state.runEnd = w.now; state.phase = 'complete'; };
  heroes.forEach((h, i) => w.addPlayer(`bot${i}`, BOT_NAMES[i], h, computeStats(h, companionGear(h, ilvl)), '', true));
  w.startRun(level);
  const dt = 1 / 20;
  for (let t = 0; t < maxSeconds && !done; t += dt) {
    w.tick(dt);
    for (const e of w.flushEvents()) {
      if (e.k === 'dmg' && e.t?.startsWith('bot')) taken[e.a!] = (taken[e.a!] ?? 0) + (e.v ?? 0);
      if (e.k === 'cast' && e.s?.startsWith('e')) casts[e.a!] = (casts[e.a!] ?? 0) + 1;
      if (e.k === 'interrupt') casts['INT:' + e.a] = (casts['INT:' + e.a] ?? 0) + 1;
    }
  }
  return {
    completed: done,
    time: Math.round(w.elapsed()),
    deaths: state.deaths,
    wipes,
    packsLeft: state.packsLeft,
    bossesDown: state.bossesDown,
    log,
    taken, casts,
    players: [...w.players.values()].map((p) => ({ hero: p.hero.id, dmg: p.s.dmg, heal: p.s.heal, taken: p.s.taken, interrupts: p.s.interrupts, deaths: p.s.deaths })),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const level = Number(process.argv[2] ?? 0);
  const seed = Number(process.argv[3] ?? 1);
  const t0 = performance.now();
  const r = runHeadless(level, seed);
  console.log(r.log.join('\n'));
  console.log(JSON.stringify({ ...r, log: undefined }, null, 1));
  console.log(`simulated in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}
