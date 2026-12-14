import type { HeroDef } from './types.ts';

export const HEROES: Record<string, HeroDef> = {
  vanguard: {
    id: 'vanguard', name: 'Iron Vanguard', role: 'tank', title: 'Tank',
    blurb: 'A wall of steel. Holds threat, positions enemies away from the party and survives the hardest hits.',
    model: 'Knight', tint: [1, 1, 1], show: ['1H_Sword', 'Badge_Shield', 'Knight_Helmet', 'Knight_Cape'],
    icon: 'shield-bash', color: '#c9a45c', power: 'ap', baseHp: 5600, baseArmor: 1600, threatMult: 4,
    resource: { name: 'Rage', max: 100, start: 30, regen: 0, color: '#c0392b' }, resourceOnDamageTaken: 0.03,
    abilities: [
      { slot: '1', id: 'shield_strike' }, { slot: '2', id: 'cleave' }, { slot: '3', id: 'ground_slam' },
      { slot: '4', id: 'challenge' }, { slot: 'Q', id: 'shield_bash' }, { slot: 'E', id: 'shield_wall' }, { slot: 'Space', id: 'roll' },
    ],
    attackAnim: '1H_Melee_Attack_Chop', castAnim: 'Spellcasting', idleAnim: 'Idle',
  },
  dawnkeeper: {
    id: 'dawnkeeper', name: 'Dawnkeeper', role: 'healer', title: 'Healer',
    blurb: 'Keeper of the morning light. Reads the fight, shields allies before the blow lands and brings the fallen back.',
    model: 'Mage', tint: [1.25, 1.15, 0.8], show: ['1H_Wand', 'Spellbook_open', 'Mage_Cape'],
    icon: 'sun-priest', color: '#f5d76e', power: 'sp', baseHp: 3700, baseArmor: 600, threatMult: 1,
    resource: { name: 'Mana', max: 10000, start: 10000, regen: 140, color: '#3a7bd5' },
    abilities: [
      { slot: '1', id: 'mend' }, { slot: '2', id: 'greater_mend' }, { slot: '3', id: 'radiant_circle' },
      { slot: '4', id: 'divine_barrier' }, { slot: '5', id: 'smite' }, { slot: 'Q', id: 'purify' }, { slot: 'E', id: 'dawns_return' },
      { slot: 'Space', id: 'roll' },
    ],
    attackAnim: 'Spellcast_Shoot', castAnim: 'Spellcasting', idleAnim: 'Idle',
  },
  emberweaver: {
    id: 'emberweaver', name: 'Emberweaver', role: 'dps', title: 'Ranged DPS',
    blurb: 'Fire at range. Long casts, explosive burst windows, and a blink when the floor starts to burn.',
    model: 'Mage', tint: [1.3, 0.75, 0.6], show: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'],
    icon: 'fireball', color: '#e8743b', power: 'sp', baseHp: 3500, baseArmor: 500, threatMult: 1,
    resource: { name: 'Mana', max: 10000, start: 10000, regen: 190, color: '#3a7bd5' },
    abilities: [
      { slot: '1', id: 'firebolt' }, { slot: '2', id: 'flame_burst' }, { slot: '3', id: 'meteor' },
      { slot: '4', id: 'burning_ground' }, { slot: 'Q', id: 'counterspell' }, { slot: 'E', id: 'blink' }, { slot: 'Space', id: 'roll' },
    ],
    attackAnim: 'Spellcast_Shoot', castAnim: 'Spellcasting', idleAnim: 'Idle',
  },
  shadowblade: {
    id: 'shadowblade', name: 'Shadowblade', role: 'dps', title: 'Melee DPS',
    blurb: 'Twin daggers and no fear. Sticks to targets, poisons everything and interrupts on reflex.',
    model: 'Rogue_Hooded', tint: [0.85, 0.85, 1.05], show: ['Knife', 'Knife_Offhand', 'Rogue_Cape'],
    icon: 'backstab', color: '#8e6fd8', power: 'ap', baseHp: 3900, baseArmor: 700, threatMult: 1,
    resource: { name: 'Energy', max: 100, start: 100, regen: 13, color: '#f1c40f' },
    abilities: [
      { slot: '1', id: 'quick_strike' }, { slot: '2', id: 'blade_flurry' }, { slot: '3', id: 'poisoned_blade' },
      { slot: '4', id: 'shadowstep' }, { slot: 'Q', id: 'kick' }, { slot: 'E', id: 'evasion' }, { slot: 'Space', id: 'roll' },
    ],
    attackAnim: 'Dualwield_Melee_Attack_Stab', castAnim: 'Spellcasting', idleAnim: 'Idle',
  },
};

export const HERO_ORDER = ['vanguard', 'dawnkeeper', 'emberweaver', 'shadowblade'] as const;

/** Armor → damage reduction for physical hits. */
export const armorReduction = (armor: number) => armor / (armor + 2000);
