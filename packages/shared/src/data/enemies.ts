import type { EnemyDef } from './types.ts';

const blade = { file: 'Skeleton_Blade', hand: 'r' as const };
const staff = { file: 'Skeleton_Staff', hand: 'r' as const };
const crossbow = { file: 'Skeleton_Crossbow', hand: 'r' as const };
const axe = { file: 'Skeleton_Axe', hand: 'r' as const };

const list: EnemyDef[] = [
  { id: 'footman', name: 'Hollow Footman', role: 'melee', model: 'Skeleton_Minion', weapons: [blade], scale: 1, radius: 0.6,
    hp: 4200, speed: 5, armor: 400, melee: { damage: 175, interval: 2, range: 2.6 }, abilities: [{ id: 'rend', cdStart: 3 }],
    attackAnim: '1H_Melee_Attack_Chop' },
  { id: 'crossbowman', name: 'Hollow Crossbowman', role: 'ranged', model: 'Skeleton_Rogue', weapons: [crossbow], scale: 1, radius: 0.6,
    hp: 3000, speed: 5, armor: 200, melee: { damage: 150, interval: 2.4, range: 24 }, preferRange: 14, abilities: [{ id: 'volley', cdStart: 4 }],
    attackAnim: '1H_Ranged_Shoot' },
  { id: 'acolyte', name: 'Ashen Acolyte', role: 'caster', model: 'Skeleton_Mage', weapons: [staff], scale: 1, radius: 0.6, tint: [1.3, 0.85, 0.7],
    hp: 3000, speed: 5, armor: 100, melee: { damage: 90, interval: 2.2, range: 22 }, preferRange: 15, abilities: [{ id: 'ash_bolt', cdStart: 1.5 }],
    attackAnim: 'Spellcast_Shoot' },
  { id: 'bonebreaker', name: 'Bonebreaker', role: 'heavy', model: 'Skeleton_Warrior', weapons: [axe, { file: 'Skeleton_Shield_Large_A', hand: 'l' }], scale: 1.45, radius: 0.95,
    hp: 11000, speed: 4.2, armor: 900, melee: { damage: 330, interval: 2.8, range: 3.4 }, abilities: [{ id: 'crushing_swing', cdStart: 4 }],
    attackAnim: '2H_Melee_Attack_Chop' },
  { id: 'mender', name: 'Grave Mender', role: 'support', model: 'Skeleton_Mage', weapons: [staff], scale: 1.05, radius: 0.6, tint: [0.7, 1.3, 0.8],
    hp: 3600, speed: 5, armor: 100, melee: { damage: 80, interval: 2.2, range: 22 }, preferRange: 15,
    abilities: [{ id: 'mend_bones', cdStart: 4 }, { id: 'bone_ward', cdStart: 2 }], attackAnim: 'Spellcast_Shoot' },
  { id: 'risen_footman', name: 'Risen Soldier', role: 'add', model: 'Skeleton_Minion', weapons: [blade], scale: 0.95, radius: 0.6, tint: [0.8, 0.9, 1.2],
    hp: 2200, speed: 5.5, armor: 300, melee: { damage: 150, interval: 2, range: 2.6 }, abilities: [], attackAnim: '1H_Melee_Attack_Chop' },
  { id: 'ember_acolyte', name: 'Ember Acolyte', role: 'add', model: 'Skeleton_Mage', weapons: [staff], scale: 0.95, radius: 0.6, tint: [1.5, 0.7, 0.4],
    hp: 3000, speed: 4, armor: 100, melee: { damage: 90, interval: 2.2, range: 22 }, preferRange: 0,
    abilities: [{ id: 'feed_the_flame', cdStart: 2 }], attackAnim: 'Spellcast_Shoot' },
  // ---- bosses
  { id: 'warden', name: 'The Hollow Warden', role: 'boss', boss: true, model: 'Skeleton_Warrior', weapons: [axe], scale: 2.4, radius: 1.6, tint: [0.85, 0.9, 1.15],
    hp: 72000, speed: 4.6, armor: 900, melee: { damage: 430, interval: 2.2, range: 4.6 },
    abilities: [
      { id: 'hollow_fury', cdStart: 20 }, { id: 'sundering_blow', cdStart: 9 }, { id: 'call_the_fallen', cdStart: 28 },
      { id: 'reaping_cleave', cdStart: 5 }, { id: 'grave_quake', cdStart: 13 },
    ], attackAnim: '2H_Melee_Attack_Chop' },
  { id: 'sorcerer', name: 'The Ashbound Sorcerer', role: 'boss', boss: true, model: 'Skeleton_Mage', weapons: [staff], scale: 2.3, radius: 1.4, tint: [1.5, 0.75, 0.45],
    hp: 66000, speed: 3.6, armor: 300, melee: { damage: 260, interval: 2, range: 4.5 },
    abilities: [{ id: 'pyroclasm', cdStart: 11 }, { id: 'cinder_pools', cdStart: 6 }, { id: 'cinder_bolt', cdStart: 3 }],
    attackAnim: 'Spellcast_Shoot' },
];

export const ENEMIES: Record<string, EnemyDef> = Object.fromEntries(list.map((e) => [e.id, e]));
