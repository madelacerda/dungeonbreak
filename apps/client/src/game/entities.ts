import { Color3, TransformNode, type AnimationGroup, type Scene, type ShadowGenerator } from '@babylonjs/core';
import { ENEMIES, HEROES, angleDiff } from '@dungeonbreak/shared';
import type { Assets, CharacterInstance } from './assets.ts';

const FLASH = new Color3(0.45, 0.4, 0.35);

// Presentation seconds for the existing KayKit hero clips. Long finishes
// leave room for the next cast, while heavy swings retain their wind-up.
const attackSeconds: Record<string, number> = {
  '1H_Melee_Attack_Chop': 0.72,
  '1H_Melee_Attack_Slice_Horizontal': 0.76,
  '2H_Melee_Attack_Chop': 0.98,
  '2H_Melee_Attack_Spin': 1.08,
  Block_Attack: 0.55,
  Dualwield_Melee_Attack_Stab: 0.68,
  Dualwield_Melee_Attack_Slice: 0.59,
  Unarmed_Melee_Attack_Kick: 0.52,
  Spellcast_Shoot: 0.64,
  Spellcast_Raise: 0.98,
  Spellcast_Long: 1.15,
};

interface Snap { t: number; x: number; z: number; rot: number }

const lerpAngle = (a: number, b: number, t: number) => a - angleDiff(a, b) * t;

/** Visual representation of a player or enemy: model, animation state machine and snapshot interpolation. */
export class EntityView {
  root: TransformNode;
  char: CharacterInstance;
  snaps: Snap[] = [];
  x = 0; z = 0; rot = 0;
  vx = 0; vz = 0;
  private moving = false;
  /** recoil offset from a hit, decays back to zero; and a brief freeze of the attacker's swing */
  private currentSpeed = 1;
  private kx = 0; private kz = 0; private pauseUntil = 0;
  height: number;
  private base = '';
  private current?: AnimationGroup;
  private oneShotUntil = 0;
  private deadPlayed = false;
  private flashT = 0;
  private baseEmissive: Color3[] = [];
  readonly idleAnim: string;
  private castAnim = 'Spellcasting';

  constructor(scene: Scene, assets: Assets, readonly kind: 'player' | 'enemy', readonly id: string, public type: string, shadow?: ShadowGenerator) {
    this.root = new TransformNode(`ent-${id}`, scene);
    if (kind === 'player') {
      const h = HEROES[type];
      this.char = assets.character(h.model, { show: h.show, tint: h.tint });
      this.height = 2.5;
      this.idleAnim = h.idleAnim;
    } else {
      const e = ENEMIES[type];
      this.char = assets.character(e.model, { weapons: e.weapons, tint: e.tint });
      this.char.root.scaling.setAll(e.scale);
      this.height = 2.4 * e.scale;
      this.idleAnim = 'Idle';
      if (e.boss) for (const m of this.char.materials) m.emissiveColor = new Color3(e.id === 'sorcerer' ? 0.25 : 0.05, e.id === 'sorcerer' ? 0.06 : 0.07, e.id === 'sorcerer' ? 0.0 : 0.12);
    }
    this.char.root.parent = this.root;
    this.baseEmissive = this.char.materials.map((m) => m.emissiveColor.clone());
    if (shadow) for (const m of this.char.meshes) shadow.addShadowCaster(m, false);
    this.play(this.idleAnim, true);
  }

  pushSnap(t: number, x: number, z: number, rot: number) {
    const last = this.snaps[this.snaps.length - 1];
    if (last && last.t >= t) { last.x = x; last.z = z; last.rot = rot; return; }
    this.snaps.push({ t, x, z, rot });
    if (this.snaps.length > 30) this.snaps.shift();
    if (this.snaps.length === 1) { this.x = x; this.z = z; this.rot = rot; }
  }

  /** Samples the snapshot buffer at `renderT` (server seconds, already delayed for interpolation). */
  interpolate(renderT: number, dt: number) {
    const s = this.snaps;
    if (!s.length) return;
    let px = this.x, pz = this.z;
    let i = s.length - 1;
    while (i > 0 && s[i - 1].t > renderT) i--;
    const b = s[i], a = s[i - 1];
    if (a && renderT <= b.t) {
      const t = Math.max(0, Math.min(1, (renderT - a.t) / Math.max(0.001, b.t - a.t)));
      this.x = a.x + (b.x - a.x) * t;
      this.z = a.z + (b.z - a.z) * t;
      this.rot = lerpAngle(a.rot, b.rot, t);
    } else {
      this.x = b.x; this.z = b.z;
      this.rot = lerpAngle(this.rot, b.rot, Math.min(1, dt * 12));
    }
    this.trackVelocity(this.x - px, this.z - pz, dt);
    while (s.length > 2 && s[1].t < renderT - 0.5) s.shift();
  }

  setPose(x: number, z: number, rot: number, dt: number) {
    this.trackVelocity(x - this.x, z - this.z, dt);
    this.x = x; this.z = z; this.rot = rot;
  }

  /** Smoothed velocity: a single frame without movement must not flip the run animation off. */
  private trackVelocity(dx: number, dz: number, dt: number) {
    if (dt <= 0) return;
    if (Math.hypot(dx, dz) > 3) { this.vx = 0; this.vz = 0; return; } // teleport / dash: not running
    const k = Math.min(1, dt * 14);
    this.vx += (dx / dt - this.vx) * k;
    this.vz += (dz / dt - this.vz) * k;
  }

  /** Knock the model back a little, away from (fromX, fromZ). Purely visual. */
  recoil(fromX: number, fromZ: number, strength: number) {
    const dx = this.x - fromX, dz = this.z - fromZ, m = Math.hypot(dx, dz) || 1;
    this.kx = (dx / m) * strength; this.kz = (dz / m) * strength;
  }

  /** Freeze the current animation for a few milliseconds: the swing "connects". */
  hitPause(ms: number) {
    if (!this.current || this.deadPlayed) return;
    const now = performance.now();
    // Multiple targets can trigger overlapping pauses on the same swing.
    const end = Math.max(this.pauseUntil, now + ms);
    if (this.oneShotUntil > now) this.oneShotUntil += end - Math.max(now, this.pauseUntil);
    this.pauseUntil = end;
    this.current.speedRatio = 0.05;
  }

  apply(dt: number) {
    const decay = Math.exp(-dt * 18);
    this.kx *= decay; this.kz *= decay;
    this.root.position.set(this.x + this.kx, 0, this.z + this.kz);
    if (this.pauseUntil && performance.now() > this.pauseUntil) { this.pauseUntil = 0; if (this.current) this.current.speedRatio = this.currentSpeed; }
    this.root.rotation.y = this.rot;
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      const k = this.flashT / 0.15;
      this.char.materials.forEach((m, i) => this.baseEmissive[i].addToRef(FLASH.scale(k), m.emissiveColor));
    }
  }

  play(name: string, loop: boolean, speed = 1) {
    const g = this.char.anims.get(name) ?? this.char.anims.get(this.idleAnim);
    if (!g) return;
    if (this.current === g && g.isPlaying && loop) return;
    this.current?.stop();
    this.current = g;
    this.currentSpeed = speed;
    this.pauseUntil = 0;
    g.start(loop, speed, g.from, g.to, false);
  }

  oneShot(name: string | undefined, speed = 1.2) {
    if (!name || !this.char.anims.has(name) || this.deadPlayed) return;
    const g = this.char.anims.get(name)!;
    const seconds = (g.to - g.from) / (g.targetedAnimations?.[0]?.animation.framePerSecond || 60);
    const duration = this.kind === 'player' && attackSeconds[name];
    const rate = duration && seconds > 0 ? seconds / duration : speed;
    // Re-enter the loop even when the requested stride is the pre-attack one.
    this.base = '';
    this.play(name, false, rate);
    this.oneShotUntil = performance.now() + (seconds / rate) * 1000 * 0.92;
  }

  /** Brief white-hot tint on hit; restores the material's own emissive colour afterwards. */
  flash() { this.flashT = 0.15; }

  /** Picks the looping animation from movement, casting and life state. */
  updateAnim(alive: boolean, casting: string, engaged: boolean, facing: number) {
    if (!alive) {
      if (!this.deadPlayed) {
        this.deadPlayed = true;
        this.oneShotUntil = 0;
        const dn = this.kind === 'enemy' && this.char.anims.has('Death_C_Skeletons') && Math.random() < 0.5 ? 'Death_C_Skeletons' : 'Death_A';
        this.play(dn, false);
      }
      return;
    }
    if (this.deadPlayed) { this.deadPlayed = false; this.base = ''; }
    if (performance.now() < this.oneShotUntil) return;
    const speed = Math.hypot(this.vx, this.vz);
    let next: string;
    if (casting) next = this.castAnim;
    else if (speed > (this.moving ? 0.8 : 1.6)) { // hysteresis: start running clearly, stop only when nearly still
      const moveAng = Math.atan2(this.vx, this.vz);
      const d = Math.abs(angleDiff(moveAng, facing));
      if (this.kind === 'enemy' || d < Math.PI / 4) next = 'Running_A';
      else if (d > (Math.PI * 3) / 4) next = 'Walking_Backwards';
      else next = angleDiff(moveAng, facing) > 0 ? 'Running_Strafe_Right' : 'Running_Strafe_Left';
      if (!this.char.anims.has(next)) next = 'Running_A';
      this.moving = true;
    } else { this.moving = false; next = engaged && this.char.anims.has('Idle_Combat') ? 'Idle_Combat' : this.idleAnim; }
    const rate = next === 'Running_A' ? Math.min(1.4, Math.max(0.8, speed / 5.5)) : 1;
    if (next !== this.base || !this.current?.isPlaying) {
      this.base = next;
      this.play(next, true, rate);
    } else if (next === 'Running_A' && this.current === this.char.anims.get(next) && rate !== this.currentSpeed) {
      // Preserve stride phase as velocity settles. A hit pause restores the latest rate in apply().
      this.currentSpeed = rate;
      if (!this.pauseUntil) this.current.speedRatio = rate;
    }
  }

  setCastAnim(name: string | undefined) { this.castAnim = name && this.char.anims.has(name) ? name : 'Spellcasting'; }

  dispose() {
    for (const g of this.char.anims.values()) g.dispose();
    this.root.dispose(false, true);
  }
}
