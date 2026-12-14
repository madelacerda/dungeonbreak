import { schema, t, type SchemaType } from '@colyseus/schema';

export const AuraState = schema({
  id: t.string().default(''),
  end: t.float32().default(0),
  dur: t.float32().default(0),
  stacks: t.uint8().default(1),
  source: t.string().default(''),
}, 'AuraState');
export type AuraState = SchemaType<typeof AuraState>;

export const PlayerState = schema({
  id: t.string().default(''),
  name: t.string().default(''),
  hero: t.string().default(''),
  isBot: t.boolean().default(false),
  ready: t.boolean().default(false),
  connected: t.boolean().default(true),
  x: t.float32().default(0),
  z: t.float32().default(0),
  rot: t.float32().default(0),
  moving: t.boolean().default(false),
  hp: t.int32().default(0),
  maxHp: t.int32().default(0),
  absorb: t.int32().default(0),
  res: t.float32().default(0),
  maxRes: t.float32().default(0),
  alive: t.boolean().default(true),
  diedAt: t.float32().default(0),
  revive: t.float32().default(0),
  targetId: t.string().default(''),
  castId: t.string().default(''),
  castStart: t.float32().default(0),
  castEnd: t.float32().default(0),
  gcdEnd: t.float32().default(0),
  cds: t.map('float32'),
  auras: t.array(AuraState),
  ackSeq: t.uint32().default(0),
  ilvl: t.uint16().default(0),
  dmg: t.uint32().default(0),
  heal: t.uint32().default(0),
  taken: t.uint32().default(0),
  interrupts: t.uint16().default(0),
  deaths: t.uint16().default(0),
}, 'PlayerState');
export type PlayerState = SchemaType<typeof PlayerState>;

export const EnemyState = schema({
  id: t.string().default(''),
  kind: t.string().default(''),
  pack: t.string().default(''),
  x: t.float32().default(0),
  z: t.float32().default(0),
  rot: t.float32().default(0),
  moving: t.boolean().default(false),
  hp: t.int32().default(0),
  maxHp: t.int32().default(0),
  alive: t.boolean().default(true),
  engaged: t.boolean().default(false),
  targetId: t.string().default(''),
  castId: t.string().default(''),
  castStart: t.float32().default(0),
  castEnd: t.float32().default(0),
  auras: t.array(AuraState),
}, 'EnemyState');
export type EnemyState = SchemaType<typeof EnemyState>;

export const ZoneState = schema({
  id: t.string().default(''),
  /** telegraph = warning that resolves at `end`; zone = persistent area. */
  kind: t.string().default(''),
  look: t.string().default(''),
  hostile: t.boolean(),
  shape: t.string().default(''),
  x: t.float32().default(0),
  z: t.float32().default(0),
  radius: t.float32().default(0),
  arc: t.float32().default(0),
  angle: t.float32().default(0),
  start: t.float32().default(0),
  end: t.float32().default(0),
}, 'ZoneState');
export type ZoneState = SchemaType<typeof ZoneState>;

export const GameState = schema({
  phase: t.string().default('lobby'),
  code: t.string().default(''),
  dungeon: t.string().default('hollow_keep'),
  level: t.uint8().default(0),
  /** Highest level this party may pick: one above the best timed level of anyone in it. */
  maxLevel: t.uint8().default(0),
  hostId: t.string().default(''),
  fillBots: t.boolean().default(false),
  solo: t.boolean().default(false),
  /** Server clock in seconds; every *End / *Start time in state uses this clock. */
  time: t.float64().default(0),
  countdownEnd: t.float32().default(0),
  runStart: t.float32().default(0),
  runEnd: t.float32().default(0),
  timeLimit: t.float32().default(0),
  deaths: t.uint16().default(0),
  packsLeft: t.uint8().default(0),
  bossesDown: t.string().default(''),
  checkpoint: t.string().default('start'),
  chestReady: t.boolean().default(false),
  modifiers: t.string().default(''),
  wipeUntil: t.float32().default(0),
  /** companion stance ordered by a human: follow | wait | lead */
  botStance: t.string().default('follow'),
  /** enemy id the companions were told to focus ('' = assist normally) */
  botFocus: t.string().default(''),
  players: t.map(PlayerState),
  enemies: t.map(EnemyState),
  zones: t.map(ZoneState),
}, 'GameState');
export type GameState = SchemaType<typeof GameState>;
