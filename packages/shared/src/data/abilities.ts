import { MELEE_RANGE, DODGE_COOLDOWN, DODGE_DISTANCE, INTERACT_RANGE, REVIVE_TIME } from '../constants.ts';
import type { AbilityDef } from './types.ts';

const M = MELEE_RANGE;

const heroAbilities: AbilityDef[] = [
  // ---------------- Iron Vanguard (tank, rage)
  { id: 'shield_strike', name: 'Shield Strike', icon: 'shield-bash', desc: 'Slam your shield into the target. Generates 12 Rage and high threat.',
    target: 'enemy', range: M, castTime: 0, cooldown: 0, anim: '1H_Melee_Attack_Chop', sfx: 'hit_heavy', vfx: 'slash',
    effects: [{ type: 'damage', base: 165, threat: 2.5 }, { type: 'resource', amount: 12 }] },
  { id: 'cleave', name: 'Cleave', icon: 'sword-slice', desc: 'Sweep everything in front of you. Costs 20 Rage.',
    target: 'none', range: 0, castTime: 0, cooldown: 4, cost: 20, anim: '1H_Melee_Attack_Slice_Horizontal', sfx: 'swing', vfx: 'cleave',
    effects: [{ type: 'damage', base: 150, area: { shape: 'cone', radius: 5.5, arc: 130 }, around: 'self', maxTargets: 6, threat: 2 }] },
  { id: 'ground_slam', name: 'Ground Slam', icon: 'earth-crack', desc: 'Shake the ground around you, damaging and dazing nearby enemies. Massive threat.',
    target: 'none', range: 0, castTime: 0, cooldown: 10, cost: 25, anim: '2H_Melee_Attack_Chop', sfx: 'slam', vfx: 'slam',
    effects: [{ type: 'damage', base: 190, area: { shape: 'circle', radius: 6.5 }, around: 'self', threat: 4 },
      { type: 'aura', aura: 'dazed', area: { shape: 'circle', radius: 6.5 }, around: 'self' }] },
  { id: 'challenge', name: 'Challenge', icon: 'shouting', desc: 'Taunt the target: it attacks you for 3 seconds and you become its top threat.',
    target: 'enemy', range: 25, castTime: 0, cooldown: 8, gcd: false, anim: 'Cheer', sfx: 'shout', vfx: 'taunt',
    effects: [{ type: 'taunt', duration: 3 }] },
  { id: 'shield_bash', name: 'Shield Bash', icon: 'slashed-shield', desc: 'Interrupt the target’s spellcast and lock it out for 3 seconds.',
    target: 'enemy', range: M, castTime: 0, cooldown: 12, gcd: false, anim: 'Block_Attack', sfx: 'bash', vfx: 'interrupt',
    effects: [{ type: 'interrupt', lockout: 3 }, { type: 'damage', base: 60, threat: 3 }] },
  { id: 'shield_wall', name: 'Shield Wall', icon: 'shield-reflect', desc: 'Reduce all damage taken by 50% for 8 seconds.',
    target: 'self', range: 0, castTime: 0, cooldown: 60, gcd: false, anim: 'Blocking', sfx: 'shield', vfx: 'shield',
    effects: [{ type: 'aura', aura: 'shield_wall', to: 'self' }] },

  // ---------------- Dawnkeeper (healer, mana)
  { id: 'mend', name: 'Mend', icon: 'healing', desc: 'An efficient heal on one ally.',
    target: 'ally', range: 38, castTime: 1.5, cooldown: 0, cost: 280, anim: 'Spellcast_Shoot', sfx: 'heal', vfx: 'heal',
    effects: [{ type: 'heal', base: 520 }] },
  { id: 'greater_mend', name: 'Greater Mend', icon: 'heart-wings', desc: 'A slow, powerful heal for emergencies.',
    target: 'ally', range: 38, castTime: 2.5, cooldown: 0, cost: 750, anim: 'Spellcast_Long', sfx: 'heal_big', vfx: 'heal_big',
    effects: [{ type: 'heal', base: 1500 }] },
  { id: 'radiant_circle', name: 'Radiant Circle', icon: 'sun-radiations', desc: 'Consecrate the ground: allies inside heal instantly and every second for 6 seconds.',
    target: 'point', range: 38, castTime: 0, cooldown: 12, cost: 850, anim: 'Spellcast_Raise', sfx: 'holy', vfx: 'holy',
    effects: [{ type: 'heal', base: 260, area: { shape: 'circle', radius: 7 }, around: 'point', maxTargets: 5 },
      { type: 'zone', zone: 'radiant_circle', around: 'point' }] },
  { id: 'divine_barrier', name: 'Divine Barrier', icon: 'bubble-field', desc: 'Shield an ally, absorbing damage for 10 seconds.',
    target: 'ally', range: 38, castTime: 0, cooldown: 10, cost: 450, anim: 'Spellcast_Raise', sfx: 'shield', vfx: 'barrier',
    effects: [{ type: 'aura', aura: 'divine_barrier' }] },
  { id: 'purify', name: 'Purify', icon: 'sparkles', desc: 'Remove all harmful dispellable effects from an ally and heal over time.',
    target: 'ally', range: 38, castTime: 0, cooldown: 8, cost: 250, anim: 'Spellcast_Shoot', sfx: 'holy', vfx: 'purify',
    effects: [{ type: 'cleanse' }, { type: 'aura', aura: 'renewing_light' }] },
  { id: 'smite', name: 'Smite', icon: 'sunbeams', desc: 'Call down holy light on an enemy.',
    target: 'enemy', range: 35, castTime: 1.5, cooldown: 0, cost: 80, anim: 'Spellcast_Shoot', sfx: 'holy', vfx: 'smite',
    effects: [{ type: 'damage', base: 240 }] },
  { id: 'dawns_return', name: 'Dawn’s Return', icon: 'angel-wings', desc: 'Return a fallen ally to life with 40% health — even in combat.',
    target: 'deadAlly', range: 30, castTime: 2, cooldown: 90, anim: 'Spellcast_Long', sfx: 'holy', vfx: 'heal_big', los: false,
    effects: [{ type: 'resurrect', hpPct: 0.4 }] },

  // ---------------- Emberweaver (ranged dps, mana)
  { id: 'firebolt', name: 'Firebolt', icon: 'fireball', desc: 'Hurl a bolt of fire.',
    target: 'enemy', range: 36, castTime: 1.6, cooldown: 0, cost: 140, anim: 'Spellcast_Shoot', sfx: 'fire_cast', projectile: 'fire',
    effects: [{ type: 'damage', base: 340 }] },
  { id: 'flame_burst', name: 'Flame Burst', icon: 'fire-ray', desc: 'Instantly scorch the target and ignite it.',
    target: 'enemy', range: 36, castTime: 0, cooldown: 8, cost: 300, anim: 'Spellcast_Shoot', sfx: 'fire_burst', vfx: 'burst',
    effects: [{ type: 'damage', base: 300 }, { type: 'aura', aura: 'ignite' }] },
  { id: 'meteor', name: 'Meteor', icon: 'meteor-impact', desc: 'Call a meteor onto the ground. Hits hard after a short delay.',
    target: 'point', range: 36, castTime: 1.0, cooldown: 18, cost: 550, anim: 'Spellcast_Raise', sfx: 'fire_cast',
    effects: [{ type: 'delayed', delay: 1.0, radius: 4.2, around: 'point', effects: [{ type: 'damage', base: 950, area: { shape: 'circle', radius: 4.2 }, around: 'point' }] }] },
  { id: 'burning_ground', name: 'Burning Ground', icon: 'fire-zone', desc: 'Set the ground ablaze, burning enemies standing in it for 8 seconds.',
    target: 'point', range: 36, castTime: 0, cooldown: 15, cost: 450, anim: 'Spellcast_Raise', sfx: 'fire_burst',
    effects: [{ type: 'zone', zone: 'burning_ground', around: 'point' }] },
  { id: 'counterspell', name: 'Counterspell', icon: 'interdiction', desc: 'Interrupt the target’s spellcast and lock it out for 4 seconds.',
    target: 'enemy', range: 36, castTime: 0, cooldown: 15, gcd: false, anim: 'Spellcast_Shoot', sfx: 'counter', vfx: 'interrupt',
    effects: [{ type: 'interrupt', lockout: 4 }] },
  { id: 'blink', name: 'Blink', icon: 'teleport', desc: 'Teleport 10 metres forward.',
    target: 'none', range: 0, castTime: 0, cooldown: 12, gcd: false, moveCast: true, sfx: 'blink', vfx: 'blink',
    effects: [{ type: 'dash', distance: 10, mode: 'forward' }] },

  // ---------------- Shadowblade (melee dps, energy)
  { id: 'quick_strike', name: 'Quick Strike', icon: 'plain-dagger', desc: 'A fast stab.',
    target: 'enemy', range: M, castTime: 0, cooldown: 0, cost: 20, anim: 'Dualwield_Melee_Attack_Stab', sfx: 'stab', vfx: 'slash',
    effects: [{ type: 'damage', base: 215 }] },
  { id: 'blade_flurry', name: 'Blade Flurry', icon: 'sword-spin', desc: 'Spin, slicing all nearby enemies.',
    target: 'none', range: 0, castTime: 0, cooldown: 6, cost: 35, anim: '2H_Melee_Attack_Spin', sfx: 'swing', vfx: 'flurry',
    effects: [{ type: 'damage', base: 175, area: { shape: 'circle', radius: 5 }, around: 'self', maxTargets: 8 }] },
  { id: 'poisoned_blade', name: 'Poisoned Blade', icon: 'dripping-knife', desc: 'Coat your blade in poison: deals damage over 12 seconds.',
    target: 'enemy', range: M, castTime: 0, cooldown: 0, cost: 30, anim: 'Dualwield_Melee_Attack_Slice', sfx: 'stab', vfx: 'poison',
    effects: [{ type: 'damage', base: 90 }, { type: 'aura', aura: 'deadly_poison' }] },
  { id: 'shadowstep', name: 'Shadowstep', icon: 'backstab', desc: 'Step through the shadows behind the target. Your damage is increased by 25% for 4 seconds.',
    target: 'enemy', range: 25, castTime: 0, cooldown: 15, gcd: false, moveCast: true, sfx: 'blink', vfx: 'shadow',
    effects: [{ type: 'dash', distance: 0, mode: 'behindTarget' }, { type: 'aura', aura: 'shadow_rush', to: 'self' }] },
  { id: 'kick', name: 'Kick', icon: 'cancel', desc: 'Interrupt the target’s spellcast and lock it out for 3 seconds.',
    target: 'enemy', range: M, castTime: 0, cooldown: 12, gcd: false, anim: 'Unarmed_Melee_Attack_Kick', sfx: 'bash', vfx: 'interrupt',
    effects: [{ type: 'interrupt', lockout: 3 }] },
  { id: 'evasion', name: 'Evasion', icon: 'shadow-follower', desc: 'Dodge 60% of attacks and take 25% less damage for 8 seconds.',
    target: 'self', range: 0, castTime: 0, cooldown: 45, gcd: false, sfx: 'shield', vfx: 'shadow',
    effects: [{ type: 'aura', aura: 'evasion', to: 'self' }] },

  // ---------------- universal
  { id: 'revive', name: 'Revive', icon: 'angel-wings', desc: 'Help a fallen ally back up (out of combat).',
    target: 'deadAlly', range: INTERACT_RANGE + 1, castTime: REVIVE_TIME, cooldown: 0, gcd: false, los: false, anim: 'Interact', sfx: 'holy',
    effects: [{ type: 'resurrect', hpPct: 0.5 }] },
  { id: 'roll', name: 'Dodge Roll', icon: 'run', desc: 'Roll in your movement direction, briefly taking less damage.',
    target: 'none', range: 0, castTime: 0, cooldown: DODGE_COOLDOWN, gcd: false, moveCast: true, anim: 'Dodge_Forward', sfx: 'roll',
    effects: [{ type: 'dash', distance: DODGE_DISTANCE, mode: 'forward' }, { type: 'aura', aura: 'rolling', to: 'self' }] },
];

const enemyAbilities: AbilityDef[] = [
  { id: 'rend', name: 'Rend', icon: 'dripping-knife', desc: 'Bleeds the target. Stacks.', target: 'enemy', range: 3.2, castTime: 0, cooldown: 9,
    anim: '1H_Melee_Attack_Slice_Diagonal', sfx: 'stab', effects: [{ type: 'damage', base: 90 }, { type: 'aura', aura: 'rend' }] },
  { id: 'volley', name: 'Bone Volley', icon: 'heavy-arrow', desc: 'Rains bolts on a location.', target: 'enemy', range: 30, castTime: 2, cooldown: 13,
    telegraph: { area: { shape: 'circle', radius: 3.6 }, at: 'target' }, anim: '1H_Ranged_Aiming', sfx: 'volley',
    effects: [{ type: 'damage', base: 420, area: { shape: 'circle', radius: 3.6 }, around: 'point' }] },
  { id: 'ash_bolt', name: 'Ash Bolt', icon: 'fire-silhouette', desc: 'A searing bolt. Interrupt it!', target: 'enemy', range: 30, castTime: 2.2, cooldown: 5,
    interruptible: true, anim: 'Spellcasting', sfx: 'fire_cast', projectile: 'ash',
    effects: [{ type: 'damage', base: 560 }, { type: 'aura', aura: 'searing_ash' }] },
  { id: 'crushing_swing', name: 'Crushing Swing', icon: 'sword-slice', desc: 'A huge frontal swing.', target: 'enemy', range: 6, castTime: 1.7, cooldown: 9,
    telegraph: { area: { shape: 'cone', radius: 6.5, arc: 100 }, at: 'self' }, anim: '2H_Melee_Attack_Chop', sfx: 'slam',
    effects: [{ type: 'damage', base: 850, area: { shape: 'cone', radius: 6.5, arc: 100 }, around: 'self' }] },
  { id: 'mend_bones', name: 'Mend Bones', icon: 'healing', desc: 'Heals an ally. Interrupt it!', target: 'ally', range: 30, castTime: 2.5, cooldown: 7,
    interruptible: true, anim: 'Spellcast_Long', sfx: 'dark_heal', effects: [{ type: 'heal', base: 1600 }] },
  { id: 'bone_ward', name: 'Bone Ward', icon: 'broken-skull', desc: 'Empowers an ally.', target: 'ally', range: 30, castTime: 1.2, cooldown: 14,
    interruptible: true, anim: 'Spellcast_Raise', sfx: 'dark_heal', effects: [{ type: 'aura', aura: 'bone_ward' }] },
  // Hollow Warden
  { id: 'reaping_cleave', name: 'Reaping Cleave', icon: 'sword-slice', desc: 'Frontal cleave toward the tank.', target: 'enemy', range: 10, castTime: 1.8, cooldown: 11,
    telegraph: { area: { shape: 'cone', radius: 9, arc: 90 }, at: 'self' }, anim: '2H_Melee_Attack_Slice', sfx: 'slam',
    effects: [{ type: 'damage', base: 1100, area: { shape: 'cone', radius: 9, arc: 90 }, around: 'self' }] },
  { id: 'sundering_blow', name: 'Sundering Blow', icon: 'broken-skull', desc: 'A crushing tankbuster. Use a defensive!', target: 'enemy', range: 6, castTime: 2.2, cooldown: 20,
    anim: '2H_Melee_Attack_Chop', sfx: 'hit_heavy', effects: [{ type: 'damage', base: 2300 }] },
  { id: 'grave_quake', name: 'Grave Quake', icon: 'earth-crack', desc: 'The floor erupts under the party.', target: 'none', range: 0, castTime: 1.2, cooldown: 16,
    anim: 'Spellcast_Summon', sfx: 'quake', effects: [{ type: 'telegraphs', count: 4, radius: 3.6, delay: 2.2, effects: [{ type: 'damage', base: 750 }] }] },
  { id: 'hollow_fury', name: 'Hollow Fury', icon: 'shouting', desc: 'Empowering roar. Interrupt it or the party takes heavy damage!', target: 'none', range: 0, castTime: 3, cooldown: 24,
    interruptible: true, anim: 'Taunt', sfx: 'roar', effects: [{ type: 'damage', base: 650, area: { shape: 'circle', radius: 60 }, around: 'self' }, { type: 'aura', aura: 'hollow_fury', to: 'self' }] },
  { id: 'call_the_fallen', name: 'Call the Fallen', icon: 'dead-head', desc: 'Raises skeletal soldiers.', target: 'none', range: 0, castTime: 1.5, cooldown: 38,
    anim: 'Spellcast_Summon', sfx: 'summon', effects: [{ type: 'summon', enemy: 'risen_footman', count: 2 }] },
  // Ashbound Sorcerer
  { id: 'cinder_bolt', name: 'Cinder Bolt', icon: 'fireball', desc: 'Interrupt it!', target: 'enemy', range: 40, castTime: 2, cooldown: 6,
    interruptible: true, anim: 'Spellcast_Shoot', sfx: 'fire_cast', projectile: 'ash', effects: [{ type: 'damage', base: 800 }, { type: 'aura', aura: 'searing_ash' }] },
  { id: 'pyroclasm', name: 'Pyroclasm', icon: 'fire-zone', desc: 'Fire washes over the whole party.', target: 'none', range: 0, castTime: 2.5, cooldown: 17,
    anim: 'Spellcast_Long', sfx: 'pyro', effects: [{ type: 'damage', base: 640, area: { shape: 'circle', radius: 60 }, around: 'self' }] },
  { id: 'cinder_pools', name: 'Cinder Pools', icon: 'burning-dot', desc: 'Leaves burning pools under players. Move them to the edges!', target: 'none', range: 0, castTime: 1, cooldown: 18,
    anim: 'Spellcast_Raise', sfx: 'fire_burst', effects: [{ type: 'telegraphs', count: 2, radius: 3.2, delay: 1.8, effects: [{ type: 'damage', base: 450 }, { type: 'zone', zone: 'cinder_pool', around: 'point' }] }] },
  { id: 'feed_the_flame', name: 'Feed the Flame', icon: 'fire-ray', desc: 'Empowers the Sorcerer permanently. Interrupt it!', target: 'none', range: 0, castTime: 4.5, cooldown: 9,
    interruptible: true, anim: 'Spellcasting', sfx: 'dark_heal', effects: [] },
];

export const ABILITIES: Record<string, AbilityDef> = Object.fromEntries([...heroAbilities, ...enemyAbilities].map((a) => [a.id, a]));

/** Abilities that hit a cone in front of the caster: casting one turns the caster toward its enemy target. */
export const hitsInFront = (ab: AbilityDef) => ab.effects.some((e) => 'area' in e && e.area?.shape === 'cone' && (e as { around?: string }).around !== 'target');

/**
 * Where a ground spell lands: a damage spell on the enemy you are fighting, a healing one on the
 * ally you chose; otherwise wherever the mouse points on the ground within range (`cursor`), and
 * when it points at nothing usable (a wall top, the sky, too far), on the caster.
 */
export const groundAim = <P extends { x: number; z: number }>(ab: AbilityDef, on: { enemy?: P; ally?: P; self: P }, cursor: P | undefined): P =>
  (ab.effects.some((e) => e.type === 'heal') ? on.ally : on.enemy) ?? cursor ?? on.self;
