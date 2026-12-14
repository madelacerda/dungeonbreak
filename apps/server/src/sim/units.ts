import {
  AURAS, ENEMIES, HEROES, PLAYER_RADIUS,
  type AbilityDef, type EnemyDef, type EnemyState, type HeroDef, type HeroStats, type InputMsg, type PlayerState,
} from '@dungeonbreak/shared';

export type Team = 'party' | 'enemy';

export interface CastRT {
  ability: AbilityDef;
  targetId: string;
  x: number;
  z: number;
  facing: number;
  zoneId?: string;
}

interface BaseUnit {
  readonly team: Team;
  readonly id: string;
  readonly s: PlayerState | EnemyState;
  radius: number;
  cast?: CastRT;
  /** remaining absorb per aura id */
  absorbs: Map<string, number>;
  /** last time each periodic aura ticked */
  auraTicks: Map<string, number>;
}

export interface PlayerUnit extends BaseUnit {
  readonly team: 'party';
  readonly s: PlayerState;
  hero: HeroDef;
  stats: HeroStats;
  profileId: string;
  inputs: InputMsg[];
  /** movement steps this client may still use: earns INPUT_RATE per second, banks up to half a second */
  moveCredit: number;
  lastHurt: number;
  bot?: BotMemory;
}

export interface BotMemory {
  path: { x: number; z: number }[];
  pathAt: number;
  pathGoal: { x: number; z: number } | null;
  slot: number;
  nextThink: number;
  /** last time this bot said anything, and per-line cooldowns */
  lastSay: number;
  said: Map<string, number>;
}

export const newBotMemory = (slot: number): BotMemory => ({ path: [], pathAt: 0, pathGoal: null, slot, nextThink: 0, lastSay: -99, said: new Map() });

export interface EnemyUnit extends BaseUnit {
  readonly team: 'enemy';
  readonly s: EnemyState;
  def: EnemyDef;
  spawnX: number;
  spawnZ: number;
  spawnRot: number;
  threat: Map<string, number>;
  swingAt: number;
  cds: Map<string, number>;
  lockoutUntil: number;
  tauntBy: string;
  tauntUntil: number;
  path: { x: number; z: number }[];
  pathAt: number;
  summoned: boolean;
  bossPhase: number;
  nextScript: number;
  cdScale: number;
}

export type Unit = PlayerUnit | EnemyUnit;

export function newPlayer(s: PlayerState, heroId: string, stats: HeroStats, profileId: string): PlayerUnit {
  return {
    team: 'party', id: s.id, s, hero: HEROES[heroId], stats, profileId, radius: PLAYER_RADIUS,
    inputs: [], moveCredit: 0, lastHurt: -99, absorbs: new Map(), auraTicks: new Map(),
  };
}

export function newEnemy(s: EnemyState, kind: string, summoned = false): EnemyUnit {
  const def = ENEMIES[kind];
  return {
    team: 'enemy', id: s.id, s, def, radius: def.radius, spawnX: s.x, spawnZ: s.z, spawnRot: s.rot,
    threat: new Map(), swingAt: 0, cds: new Map(), lockoutUntil: 0, tauntBy: '', tauntUntil: 0,
    path: [], pathAt: 0, summoned, bossPhase: 0, nextScript: 0, cdScale: 1, absorbs: new Map(), auraTicks: new Map(),
  };
}

export function auraMult(u: Unit, key: 'dmgTakenMult' | 'dmgDoneMult' | 'hasteMult' | 'speedMult'): number {
  let m = 1;
  for (const a of u.s.auras) {
    const v = AURAS[a.id]?.[key];
    if (v !== undefined) m *= Math.pow(v, a.stacks || 1);
  }
  return m;
}

export function hasAura(u: Unit, id: string) {
  for (const a of u.s.auras) if (a.id === id) return true;
  return false;
}

export function isStunned(u: Unit) {
  for (const a of u.s.auras) if (AURAS[a.id]?.stun) return true;
  return false;
}

export function dodgeChance(u: Unit) {
  let d = 0;
  for (const a of u.s.auras) d = Math.max(d, AURAS[a.id]?.dodge ?? 0);
  return d;
}

export function hasteOf(u: Unit): number {
  const gear = u.team === 'party' ? 1 + u.stats.haste / 100 : 1;
  return gear * auraMult(u, 'hasteMult');
}
