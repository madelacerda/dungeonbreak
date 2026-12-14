export type Area =
  | { shape: 'circle'; radius: number }
  /** Cone in front of the caster; `arc` is the full opening angle in degrees. */
  | { shape: 'cone'; radius: number; arc: number };

/** Where an area effect is centred. */
export type Anchor = 'target' | 'self' | 'point';

export type Effect =
  | { type: 'damage'; base: number; area?: Area; around?: Anchor; maxTargets?: number; threat?: number }
  | { type: 'heal'; base: number; area?: Area; around?: Anchor; maxTargets?: number }
  | { type: 'aura'; aura: string; to?: 'target' | 'self'; area?: Area; around?: Anchor }
  | { type: 'taunt'; duration: number }
  | { type: 'interrupt'; lockout: number }
  | { type: 'dash'; distance: number; mode: 'forward' | 'toTarget' | 'behindTarget' }
  | { type: 'zone'; zone: string; around: Anchor }
  | { type: 'cleanse' }
  | { type: 'resource'; amount: number }
  | { type: 'resurrect'; hpPct: number }
  /** Telegraphed circles under random hostile units, resolved after `delay`. */
  | { type: 'telegraphs'; count: number; radius: number; delay: number; effects: Effect[] }
  | { type: 'delayed'; delay: number; radius: number; around: Anchor; effects: Effect[] }
  | { type: 'summon'; enemy: string; count: number };

export type TargetRule = 'enemy' | 'ally' | 'self' | 'point' | 'deadAlly' | 'none';

export interface AbilityDef {
  id: string;
  name: string;
  icon: string;
  desc: string;
  target: TargetRule;
  range: number;
  castTime: number;
  cooldown: number;
  /** Players: triggers the global cooldown unless false. */
  gcd?: boolean;
  cost?: number;
  interruptible?: boolean;
  /** Can be cast while moving. */
  moveCast?: boolean;
  /** Needs line of sight to the target (default true for enemy/ally targets). */
  los?: boolean;
  effects: Effect[];
  /** Enemy casts: ground warning shown for the whole cast, effects resolve inside it. */
  telegraph?: { area: Area; at: 'target' | 'self' };
  anim?: string;
  vfx?: string;
  sfx?: string;
  /** Visual projectile travelling caster → target. */
  projectile?: string;
}

export interface AuraDef {
  id: string;
  name: string;
  icon: string;
  kind: 'buff' | 'debuff';
  duration: number;
  dispellable?: boolean;
  maxStacks?: number;
  periodic?: { interval: number; damage?: number; heal?: number };
  absorb?: number;
  dmgTakenMult?: number;
  dmgDoneMult?: number;
  hasteMult?: number;
  speedMult?: number;
  stun?: boolean;
  /** Chance (0–1) to fully avoid incoming physical hits. */
  dodge?: number;
}

export interface ZoneDef {
  id: string;
  radius: number;
  duration: number;
  interval: number;
  /** Effects applied each interval to units inside (hostile effects hit enemies of the creator). */
  effects: Effect[];
  look: 'fire' | 'holy' | 'ash' | 'shadow';
}

export type Role = 'tank' | 'healer' | 'dps';
export type PowerStat = 'ap' | 'sp';

export interface ResourceDef { name: string; max: number; start: number; regen: number; color: string }

export interface HeroDef {
  id: string;
  name: string;
  role: Role;
  title: string;
  blurb: string;
  model: string;
  tint: [number, number, number];
  show: string[];
  icon: string;
  color: string;
  power: PowerStat;
  baseHp: number;
  baseArmor: number;
  threatMult: number;
  resource: ResourceDef;
  /** Rage-style resource gained per point of damage taken. */
  resourceOnDamageTaken?: number;
  /** Keybind slot → ability id. */
  abilities: { slot: string; id: string }[];
  attackAnim: string;
  castAnim: string;
  idleAnim: string;
}

export interface EnemyDef {
  id: string;
  name: string;
  model: string;
  weapons?: { file: string; hand: 'r' | 'l' }[];
  scale: number;
  tint?: [number, number, number];
  radius: number;
  hp: number;
  speed: number;
  armor: number;
  boss?: boolean;
  melee: { damage: number; interval: number; range: number };
  /** Ranged attackers prefer to keep this distance. */
  preferRange?: number;
  /** Abilities used whenever off cooldown, in priority order. */
  abilities: { id: string; cdStart?: number; hpBelow?: number }[];
  role: 'melee' | 'ranged' | 'caster' | 'heavy' | 'support' | 'boss' | 'add';
  attackAnim: string;
}
