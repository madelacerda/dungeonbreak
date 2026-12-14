import { buildMap, type DungeonMap } from '../map.ts';

export interface PackDef { id: string; tile: [number, number]; enemies: string[]; facing?: number }
export interface BossDef { id: string; enemy: string; tile: [number, number]; room: string; afterPack: string }

export interface DungeonDef {
  id: string;
  name: string;
  subtitle: string;
  map: DungeonMap;
  start: [number, number];
  safeRoom: string;
  /** Respawn points unlocked as bosses die (keyed by boss id; 'start' is always on). */
  checkpoints: { id: string; tile: [number, number]; unlockedBy?: string }[];
  /** Ordered route: packs and bosses in the intended clear order. */
  route: string[];
  packs: PackDef[];
  bosses: BossDef[];
  chest: [number, number];
  /** Seconds to beat for a timed run at +0. */
  timeLimit: number;
}

const map = buildMap('hollow_keep', 'The Hollow Keep', 34, 56,
  [
    { id: 'gate', name: 'Shattered Gate', x: 13, y: 49, w: 7, h: 6 },
    { id: 'gatehall', name: 'Gatehall', x: 10, y: 35, w: 13, h: 9 },
    { id: 'barracks', name: 'Barracks', x: 24, y: 30, w: 9, h: 11 },
    { id: 'court', name: 'Warden’s Court', x: 22, y: 13, w: 11, h: 12 },
    { id: 'ossuary', name: 'Ossuary', x: 5, y: 14, w: 10, h: 11 },
    { id: 'gallery', name: 'Ash Gallery', x: 4, y: 3, w: 17, h: 6 },
    { id: 'sanctum', name: 'Ashen Sanctum', x: 23, y: 1, w: 10, h: 10 },
  ],
  [
    { x: 15, y: 44, w: 3, h: 5 },
    { x: 23, y: 37, w: 1, h: 3 },
    { x: 27, y: 25, w: 3, h: 5 },
    { x: 15, y: 18, w: 7, h: 3 },
    { x: 8, y: 9, w: 3, h: 5 },
    { x: 21, y: 4, w: 2, h: 3 },
  ],
  [
    [13, 37], [19, 37], [13, 41], [19, 41],
    [24, 15], [30, 15], [24, 22], [30, 22],
    [7, 17], [12, 17], [7, 21], [12, 21],
    [8, 4], [16, 4], [8, 7], [16, 7],
    [25, 3], [30, 3], [25, 8], [30, 8],
  ],
);

export const HOLLOW_KEEP: DungeonDef = {
  id: 'hollow_keep',
  name: 'The Hollow Keep',
  subtitle: 'A fortress emptied by fire. Its garrison still stands watch.',
  map,
  start: [16, 52],
  safeRoom: 'gate',
  checkpoints: [
    { id: 'start', tile: [16, 52] },
    { id: 'court', tile: [27, 21], unlockedBy: 'warden' },
  ],
  route: ['p1', 'p2', 'p3', 'p4', 'warden', 'p5', 'p6', 'p7', 'sorcerer'],
  packs: [
    { id: 'p1', tile: [15, 40], enemies: ['footman', 'footman', 'acolyte'] },
    { id: 'p2', tile: [18, 36], enemies: ['bonebreaker', 'crossbowman', 'crossbowman'] },
    { id: 'p3', tile: [28, 36], enemies: ['footman', 'footman', 'mender', 'acolyte'] },
    { id: 'p4', tile: [28, 32], enemies: ['crossbowman', 'crossbowman', 'footman', 'footman'] },
    { id: 'p5', tile: [10, 22], enemies: ['bonebreaker', 'mender', 'acolyte'] },
    { id: 'p6', tile: [10, 16], enemies: ['footman', 'footman', 'footman', 'crossbowman', 'acolyte'] },
    { id: 'p7', tile: [12, 6], enemies: ['bonebreaker', 'mender', 'acolyte', 'acolyte', 'footman'] },
  ],
  bosses: [
    { id: 'warden', enemy: 'warden', tile: [27, 17], room: 'court', afterPack: 'p4' },
    { id: 'sorcerer', enemy: 'sorcerer', tile: [27, 6], room: 'sanctum', afterPack: 'p7' },
  ],
  chest: [31, 6],
  timeLimit: 16 * 60,
};

export const DUNGEONS: Record<string, DungeonDef> = { hollow_keep: HOLLOW_KEEP };
