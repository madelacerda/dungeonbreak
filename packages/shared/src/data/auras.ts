import type { AuraDef, ZoneDef } from './types.ts';

const list: AuraDef[] = [
  // ---- hero buffs
  { id: 'shield_wall', name: 'Shield Wall', icon: 'shield-reflect', kind: 'buff', duration: 8, dmgTakenMult: 0.5 },
  { id: 'divine_barrier', name: 'Divine Barrier', icon: 'bubble-field', kind: 'buff', duration: 10, absorb: 1100 },
  { id: 'evasion', name: 'Evasion', icon: 'shadow-follower', kind: 'buff', duration: 8, dodge: 0.6, dmgTakenMult: 0.75 },
  { id: 'shadow_rush', name: 'Shadow Rush', icon: 'teleport', kind: 'buff', duration: 4, dmgDoneMult: 1.25 },
  { id: 'rolling', name: 'Rolling', icon: 'run', kind: 'buff', duration: 0.6, dmgTakenMult: 0.4 },
  { id: 'renewing_light', name: 'Renewing Light', icon: 'sunbeams', kind: 'buff', duration: 6, periodic: { interval: 1, heal: 70 } },
  // ---- hero debuffs on enemies
  { id: 'ignite', name: 'Ignite', icon: 'burning-dot', kind: 'debuff', duration: 6, periodic: { interval: 1, damage: 45 } },
  { id: 'deadly_poison', name: 'Deadly Poison', icon: 'poison-bottle', kind: 'debuff', duration: 12, periodic: { interval: 1, damage: 70 } },
  { id: 'dazed', name: 'Dazed', icon: 'earth-crack', kind: 'debuff', duration: 3, speedMult: 0.5 },
  // ---- enemy effects
  { id: 'rend', name: 'Rend', icon: 'dripping-knife', kind: 'debuff', duration: 8, dispellable: true, maxStacks: 3, periodic: { interval: 1, damage: 40 } },
  { id: 'searing_ash', name: 'Searing Ash', icon: 'fire-silhouette', kind: 'debuff', duration: 6, dispellable: true, periodic: { interval: 1, damage: 70 } },
  { id: 'bone_ward', name: 'Bone Ward', icon: 'broken-skull', kind: 'buff', duration: 10, dmgDoneMult: 1.4, dmgTakenMult: 0.8 },
  { id: 'hollow_fury', name: 'Hollow Fury', icon: 'shouting', kind: 'buff', duration: 12, dmgDoneMult: 1.5, hasteMult: 1.3 },
  { id: 'kindled', name: 'Kindled', icon: 'fire-ray', kind: 'buff', duration: 600, maxStacks: 20, dmgDoneMult: 1.1 },
  { id: 'inferno', name: 'Rising Inferno', icon: 'fire-zone', kind: 'buff', duration: 600, maxStacks: 20, dmgDoneMult: 1.08 },
  { id: 'ember_shield', name: 'Ember Shield', icon: 'magic-shield', kind: 'buff', duration: 600, dmgTakenMult: 0 },
  { id: 'frenzied', name: 'Frenzied', icon: 'shouting', kind: 'buff', duration: 600, hasteMult: 1.3, dmgDoneMult: 1.1 },
  { id: 'rallied', name: 'Rallied', icon: 'crossed-swords', kind: 'buff', duration: 8, dmgDoneMult: 1.25 },
  { id: 'smoldering', name: 'Smoldering Remains', icon: 'fire-silhouette', kind: 'debuff', duration: 4, periodic: { interval: 1, damage: 60 } },
];

export const AURAS: Record<string, AuraDef> = Object.fromEntries(list.map((a) => [a.id, a]));

const zones: ZoneDef[] = [
  { id: 'burning_ground', radius: 4.5, duration: 8, interval: 1, look: 'fire', effects: [{ type: 'damage', base: 120 }] },
  { id: 'radiant_circle', radius: 7, duration: 6, interval: 1, look: 'holy', effects: [{ type: 'heal', base: 130 }] },
  { id: 'cinder_pool', radius: 3.2, duration: 20, interval: 0.5, look: 'fire', effects: [{ type: 'damage', base: 110 }] },
  { id: 'smolder', radius: 2.6, duration: 6, interval: 0.5, look: 'ash', effects: [{ type: 'damage', base: 90 }] },
  { id: 'hollow_rift', radius: 3, duration: 6, interval: 0.5, look: 'shadow', effects: [{ type: 'damage', base: 110 }] },
];

export const ZONES: Record<string, ZoneDef> = Object.fromEntries(zones.map((z) => [z.id, z]));
