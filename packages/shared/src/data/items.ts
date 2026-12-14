import { HEROES } from './heroes.ts';

export const SLOTS = ['weapon', 'head', 'chest', 'hands', 'legs', 'trinket'] as const;
export type Slot = (typeof SLOTS)[number];

export const QUALITIES = [
  { id: 'common', name: 'Common', color: '#c8c8c8', mult: 1 },
  { id: 'uncommon', name: 'Uncommon', color: '#3bd16f', mult: 1.15 },
  { id: 'rare', name: 'Rare', color: '#3c8cff', mult: 1.32 },
  { id: 'epic', name: 'Epic', color: '#b05cff', mult: 1.52 },
  { id: 'legendary', name: 'Legendary', color: '#ff9a2e', mult: 1.8 },
] as const;

export interface ItemStats { power: number; hp: number; armor: number; crit: number; haste: number }

export interface Item {
  id: string;
  hero: string;
  slot: Slot;
  quality: number;
  ilvl: number;
  name: string;
  stats: ItemStats;
}

const SLOT_MULT: Record<Slot, number> = { weapon: 1.5, head: 1, chest: 1.1, hands: 0.75, legs: 1, trinket: 0.85 };

const BASE_NAMES: Record<string, Record<Slot, string>> = {
  vanguard: { weapon: 'Gatebreaker Blade', head: 'Visored Greathelm', chest: 'Bastion Plate', hands: 'Iron Gauntlets', legs: 'Rampart Greaves', trinket: 'Oathbound Seal' },
  dawnkeeper: { weapon: 'Sunrise Wand', head: 'Circlet of Morning', chest: 'Vestments of Dawn', hands: 'Lightwoven Gloves', legs: 'Pilgrim Leggings', trinket: 'Radiant Reliquary' },
  emberweaver: { weapon: 'Cinderstaff', head: 'Ashweave Hood', chest: 'Robes of the Kiln', hands: 'Smoulder Wraps', legs: 'Flamestitch Trousers', trinket: 'Ember Heart' },
  shadowblade: { weapon: 'Twin Whisper Daggers', head: 'Nightveil Cowl', chest: 'Duskhide Jerkin', hands: 'Quickgrip Gloves', legs: 'Silent Stride Pants', trinket: 'Smoke Vial' },
};

const PREFIX = ['Worn', 'Keepforged', 'Hollowsteel', 'Wardenbane', 'Ashbound'];

export const ITEM_ICONS: Record<Slot, string> = {
  weapon: 'crossed-swords', head: 'visored-helm', chest: 'breastplate', hands: 'gauntlet', legs: 'leg-armor', trinket: 'gem-pendant',
};

export interface Rng { next(): number }
export function makeRng(seed: number): Rng {
  let s = seed >>> 0 || 1;
  return { next: () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) };
}

export function rollQuality(rng: Rng, level: number, timed: boolean): number {
  const L = level + (timed ? 1 : 0);
  const w = [Math.max(5, 45 - 8 * L), 35, 15 + 5 * L, 3 + 3 * L];
  const total = w.reduce((a, b) => a + b, 0);
  let r = rng.next() * total;
  for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return i;
  return 0;
}

export const lootIlvl = (level: number, timed: boolean) => 100 + 4 * level + (timed ? 4 : 0);

export function generateItem(rng: Rng, hero: string, level: number, timed: boolean, id: string): Item {
  const slot = SLOTS[Math.floor(rng.next() * SLOTS.length)];
  const quality = rollQuality(rng, level, timed);
  const ilvl = lootIlvl(level, timed);
  const stats = itemStats(hero, slot, quality, ilvl, rng.next());
  const name = `${PREFIX[Math.min(quality + Math.floor(level / 4), PREFIX.length - 1)]} ${BASE_NAMES[hero][slot]}`;
  return { id, hero, slot, quality, ilvl, name, stats };
}

/**
 * A full set of uncommon gear at `ilvl` (none when 0). Companion bots wear it so they keep pace
 * with the humans' gear instead of staying at base stats while the player levels up.
 */
export function companionGear(hero: string, ilvl: number): Item[] {
  if (ilvl <= 0) return [];
  return SLOTS.map((slot) => ({ id: `companion-${slot}`, hero, slot, quality: 1, ilvl, name: BASE_NAMES[hero][slot], stats: itemStats(hero, slot, 1, ilvl, 0.9) }));
}

/** Stat budget of one item; `roll` (0–1) picks crit, haste or both. */
function itemStats(hero: string, slot: Slot, quality: number, ilvl: number, roll: number): ItemStats {
  const budget = ilvl * QUALITIES[quality].mult * SLOT_MULT[slot];
  const isTank = HEROES[hero]?.role === 'tank';
  const stats: ItemStats = {
    power: Math.round(budget * 0.045),
    hp: slot === 'weapon' ? 0 : Math.round(budget * 1.3),
    armor: slot === 'trinket' || slot === 'weapon' ? 0 : Math.round(budget * (isTank ? 2.2 : 0.9)),
    crit: 0,
    haste: 0,
  };
  const secondary = budget * 0.035;
  if (roll < 0.4) stats.crit = round1(secondary);
  else if (roll < 0.8) stats.haste = round1(secondary);
  else { stats.crit = round1(secondary * 0.55); stats.haste = round1(secondary * 0.55); }
  return stats;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export interface HeroStats { power: number; maxHp: number; armor: number; crit: number; haste: number; ilvl: number }

export function computeStats(hero: string, equipped: Item[]): HeroStats {
  const h = HEROES[hero];
  const s: HeroStats = { power: 100, maxHp: h.baseHp, armor: h.baseArmor, crit: 5, haste: 0, ilvl: 0 };
  for (const it of equipped) {
    s.power += it.stats.power;
    s.maxHp += it.stats.hp;
    s.armor += it.stats.armor;
    s.crit += it.stats.crit;
    s.haste += it.stats.haste;
  }
  s.ilvl = equipped.length ? Math.round(equipped.reduce((a, i) => a + i.ilvl, 0) / SLOTS.length) : 0;
  return s;
}
