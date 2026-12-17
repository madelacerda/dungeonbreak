import {
  Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, StandardMaterial, TransformNode, Vector3,
  type ArcRotateCamera, type Scene,
} from '@babylonjs/core';
import type { ZoneState } from '@dungeonbreak/shared';
import type { Quality } from '../settings.ts';

type RGB = [number, number, number];

const LOOK: Record<string, RGB> = {
  fire: [1, 0.42, 0.1], holy: [1, 0.86, 0.45], ash: [0.75, 0.25, 0.08], shadow: [0.55, 0.3, 0.95],
  telegraph: [1, 0.15, 0.1], heal: [0.45, 1, 0.55], poison: [0.45, 0.95, 0.25], frost: [0.5, 0.8, 1],
  slash: [1, 0.95, 0.85], interrupt: [0.4, 0.75, 1], gold: [1, 0.8, 0.3], bone: [0.85, 0.8, 0.7],
};

/** Which colour and shape each ability's resolve looks like. */
const VFX: Record<string, { color: keyof typeof LOOK; kind: 'burst' | 'ring' | 'cone' | 'beam' | 'rise'; size?: number }> = {
  slash: { color: 'slash', kind: 'burst', size: 0.6 },
  twinSlash: { color: 'shadow', kind: 'burst', size: 0.65 },
  cleave: { color: 'slash', kind: 'cone', size: 4 },
  slam: { color: 'bone', kind: 'ring', size: 7 },
  taunt: { color: 'telegraph', kind: 'rise' },
  interrupt: { color: 'interrupt', kind: 'burst', size: 1 },
  shield: { color: 'gold', kind: 'rise' },
  heal: { color: 'heal', kind: 'rise' },
  heal_big: { color: 'heal', kind: 'rise', size: 1.6 },
  holy: { color: 'holy', kind: 'ring', size: 6 },
  barrier: { color: 'holy', kind: 'rise', size: 1.3 },
  purify: { color: 'holy', kind: 'rise' },
  smite: { color: 'holy', kind: 'beam' },
  burst: { color: 'fire', kind: 'burst', size: 2.2 },
  blink: { color: 'frost', kind: 'burst', size: 1.2 },
  flurry: { color: 'shadow', kind: 'ring', size: 5 },
  poison: { color: 'poison', kind: 'burst', size: 0.8 },
  shadow: { color: 'shadow', kind: 'burst', size: 1.2 },
};

interface Live { update(t: number): boolean }

/** Ground decals, particles, projectiles and screen shake. Purely cosmetic: never affects simulation. */
export class Fx {
  private edge: DynamicTexture;
  private flare: DynamicTexture;
  private discTex: DynamicTexture;
  private ringTex: DynamicTexture;
  private live: Live[] = [];
  private zones = new Map<string, { root: TransformNode; mat: StandardMaterial; fill?: Mesh; ps?: ParticleSystem; z: ZoneState }>();
  private matCache = new Map<string, StandardMaterial>();
  private shakeT = 0; private shakeMag = 0;
  particles = true;
  targetRing: Mesh;
  hoverRing: Mesh;
  cursor: Mesh;
  private cursorMat: StandardMaterial;

  constructor(private scene: Scene, quality: Quality) {
    this.particles = quality !== 'low';
    this.edge = this.makeTex('blade-edge', 64, (ctx, s) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, s);
      gradient.addColorStop(0, 'transparent');
      gradient.addColorStop(0.22, 'rgba(255,255,255,0.62)');
      gradient.addColorStop(0.42, 'white');
      gradient.addColorStop(0.65, 'white');
      gradient.addColorStop(0.82, 'rgba(255,255,255,0.7)');
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, s, s);
    });
    this.flare = this.makeTex('flare', 64, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    });
    this.discTex = this.makeTex('disc', 256, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(0.82, 'rgba(255,255,255,0.42)');
      g.addColorStop(0.94, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2); ctx.fill();
    });
    this.ringTex = this.makeTex('ring', 256, (ctx, s) => {
      ctx.strokeStyle = 'white'; ctx.lineWidth = s * 0.05; ctx.shadowColor = 'white'; ctx.shadowBlur = s * 0.04;
      ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2); ctx.stroke();
    });
    this.targetRing = this.groundDisc('target-ring', 1, this.mat('tr', [1, 0.25, 0.2], this.ringTex, 0.9));
    this.hoverRing = this.groundDisc('hover-ring', 1, this.mat('hr', [1, 1, 1], this.ringTex, 0.35));
    this.cursorMat = this.mat('cursor', [0.5, 0.85, 1], this.discTex, 0.55);
    this.cursor = this.groundDisc('cursor', 1, this.cursorMat);
    this.targetRing.setEnabled(false); this.hoverRing.setEnabled(false); this.cursor.setEnabled(false);
  }

  private makeTex(name: string, size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void) {
    const t = new DynamicTexture(name, size, this.scene, true);
    const ctx = t.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, size, size);
    draw(ctx, size);
    t.hasAlpha = true;
    t.update();
    return t;
  }

  private mat(key: string, c: RGB, tex: DynamicTexture, alpha: number) {
    const k = `${key}:${c.join(',')}:${alpha}`;
    let m = this.matCache.get(k);
    if (m) return m;
    m = new StandardMaterial(k, this.scene);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.emissiveColor = new Color3(...c);
    m.diffuseTexture = tex;
    m.opacityTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.alpha = alpha;
    m.disableLighting = true;
    m.backFaceCulling = false;
    m.zOffset = -2;
    this.matCache.set(k, m);
    return m;
  }

  private groundDisc(name: string, radius: number, mat: StandardMaterial, arc = 1) {
    const d = MeshBuilder.CreateDisc(name, { radius, tessellation: 48, arc, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    d.rotation.x = Math.PI / 2;
    d.bakeCurrentTransformIntoVertices();
    d.material = mat;
    d.isPickable = false;
    d.renderingGroupId = 1;
    return d;
  }

  /** A cone decal pointing along `facing` (0 = +z). */
  private coneDecal(name: string, radius: number, arcDeg: number, mat: StandardMaterial) {
    const root = new TransformNode(name, this.scene);
    const d = MeshBuilder.CreateDisc(name + '-d', { radius, tessellation: 48, arc: arcDeg / 360, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    d.material = mat; d.isPickable = false; d.renderingGroupId = 1;
    // Disc lies in XY starting at +x, sweeping counter-clockwise. Lay it flat, then centre the arc on +z.
    d.rotation.x = Math.PI / 2;
    d.rotation.y = 0;
    d.bakeCurrentTransformIntoVertices();
    d.rotation.y = -Math.PI / 2 + ((arcDeg / 360) * Math.PI);
    d.parent = root;
    return { root, disc: d };
  }

  // ---------- zones & telegraphs (state-driven) ----------

  syncZones(zones: Map<string, ZoneState> | { forEach(cb: (z: ZoneState, k: string) => void): void }, now: number) {
    const seen = new Set<string>();
    zones.forEach((z, id) => {
      seen.add(id);
      let v = this.zones.get(id);
      if (!v) v = this.createZone(id, z);
      v.root.position.set(z.x, 0.04 + (z.kind === 'telegraph' ? 0.02 : 0), z.z);
      if (z.kind === 'telegraph' && v.fill) {
        const k = Math.max(0.02, Math.min(1, (now - z.start) / Math.max(0.1, z.end - z.start)));
        v.fill.scaling.set(k, 1, k);
        v.mat.alpha = 0.55 + 0.25 * Math.sin(now * 14);
      } else if (z.kind === 'zone') {
        const left = z.end - now;
        v.mat.alpha = Math.min(0.75, Math.max(0, left)) * (0.85 + 0.15 * Math.sin(now * 4 + z.x));
      }
    });
    for (const [id, v] of this.zones) {
      if (seen.has(id)) continue;
      v.ps?.stop();
      if (v.ps) { const ps = v.ps; setTimeout(() => ps.dispose(false), 1500); }
      v.root.dispose(false, false);
      v.mat.dispose();
      if (v.z.kind === 'telegraph') this.burst(v.z.x, 0.3, v.z.z, LOOK.telegraph, Math.min(3, v.z.radius * 0.5));
      this.zones.delete(id);
    }
  }

  private createZone(id: string, z: ZoneState) {
    const look = z.kind === 'telegraph' ? 'telegraph' : (z.look || 'fire');
    const c = LOOK[look] ?? LOOK.fire;
    const root = new TransformNode('zone-' + id, this.scene);
    const edgeMat = this.mat('zedge', c, this.discTex, 0.7).clone('zm-' + id)!;
    let fill: Mesh | undefined;
    if (z.shape === 'cone') {
      const cone = this.coneDecal('zc-' + id, z.radius, z.arc, edgeMat);
      cone.root.parent = root;
      root.rotation.y = z.angle;
      if (z.kind === 'telegraph') {
        const f = this.coneDecal('zcf-' + id, z.radius, z.arc, this.mat('zfill', c, this.discTex, 0.5));
        f.root.parent = root;
        f.root.position.y = 0.01;
        fill = f.root as unknown as Mesh;
      }
    } else {
      const d = this.groundDisc('zd-' + id, z.radius, edgeMat);
      d.parent = root;
      if (z.kind === 'telegraph') {
        fill = this.groundDisc('zf-' + id, z.radius, this.mat('zfill', c, this.discTex, 0.5));
        fill.parent = root;
        fill.position.y = 0.01;
      }
    }
    let ps: ParticleSystem | undefined;
    if (z.kind === 'zone' && this.particles) {
      ps = new ParticleSystem('zps-' + id, Math.round(30 + z.radius * 12), this.scene);
      ps.particleTexture = this.flare;
      ps.emitter = new Vector3(z.x, 0.1, z.z);
      ps.createCylinderEmitter(z.radius * 0.9, 0.1, 0, 0);
      const col = new Color4(c[0], c[1], c[2], 1);
      ps.color1 = col; ps.color2 = new Color4(c[0], c[1] * 0.7, c[2] * 0.5, 0.8); ps.colorDead = new Color4(0, 0, 0, 0);
      ps.minSize = 0.25; ps.maxSize = 0.8; ps.minLifeTime = 0.5; ps.maxLifeTime = 1.2;
      ps.emitRate = 25 + z.radius * 10;
      ps.direction1 = new Vector3(-0.2, 1, -0.2); ps.direction2 = new Vector3(0.2, 2, 0.2);
      ps.minEmitPower = 0.6; ps.maxEmitPower = 1.6; ps.gravity = new Vector3(0, 0.5, 0);
      ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.start();
    }
    const v = { root, mat: edgeMat, fill, ps, z };
    this.zones.set(id, v);
    return v;
  }

  // ---------- one-shot effects ----------

  // Babylon disposes the particle texture by default. All systems share our flare.
  private releaseAfterBurst(ps: ParticleSystem) {
    ps.disposeOnStop = true;
    ps.onAnimationEnd = () => { ps.particleTexture = null; };
  }

  /** A tapered ribbon swept across the impact, tilted to follow the blade. */
  private blade(x: number, z: number, facing: number, tilt: number, color: RGB, radius: number) {
    const inner: Vector3[] = [], outer: Vector3[] = [];
    const steps = this.particles ? 20 : 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, a = (t - 0.5) * 2.7;
      const width = 0.62 * Math.sin(t * Math.PI);
      const point = (r: number) => new Vector3(Math.sin(a) * r, 0, Math.cos(a) * r);
      const inside = point(radius - width);
      inside.y = width * 0.48;
      inner.push(inside);
      outer.push(point(radius));
    }
    const arc = MeshBuilder.CreateRibbon('blade', { pathArray: [inner, outer] }, this.scene);
    arc.isPickable = false;
    arc.material = this.mat('blade', [color[0] * 2, color[1] * 2, color[2] * 2], this.edge, 1);
    arc.position.set(x, 1.15, z);
    arc.rotation.z = tilt;
    const start = performance.now();
    this.live.push({ update: now => {
      const t = (now - start) / 320;
      if (t >= 1) { arc.dispose(); return false; }
      arc.rotation.y = facing + Math.sign(tilt) * (t - 0.5) * 1.3;
      arc.scaling.setAll(0.72 + 0.34 * Math.sqrt(t));
      arc.visibility = 1 - t * t;
      return true;
    } });
  }

  private blessing(x: number, z: number, size: number) {
    const halo = this.groundDisc('blessing', 1, this.mat('blessing', LOOK.holy, this.ringTex, 0.95));
    halo.renderingGroupId = 0;
    const start = performance.now();
    this.live.push({ update: now => {
      const t = (now - start) / 720;
      if (t >= 1) { halo.dispose(); return false; }
      halo.position.set(x, 0.28 + t * 2.35, z);
      halo.scaling.setAll(size * (0.85 + 0.28 * Math.sin(t * Math.PI)));
      halo.visibility = 1 - t * t;
      return true;
    } });
  }

  burst(x: number, y: number, z: number, c: RGB, size = 1, count = 40) {
    if (!this.particles) return this.flash(x, y, z, c, size);
    const ps = new ParticleSystem('burst', count, this.scene);
    ps.particleTexture = this.flare;
    ps.emitter = new Vector3(x, y, z);
    ps.createSphereEmitter(0.2 * size);
    ps.color1 = new Color4(c[0], c[1], c[2], 1); ps.color2 = new Color4(1, 1, 1, 0.9); ps.colorDead = new Color4(c[0], c[1], c[2], 0);
    ps.minSize = 0.15 * size; ps.maxSize = 0.5 * size; ps.minLifeTime = 0.2; ps.maxLifeTime = 0.5;
    ps.minEmitPower = 2 * size; ps.maxEmitPower = 5 * size;
    ps.manualEmitCount = count; ps.targetStopDuration = 0.6; this.releaseAfterBurst(ps);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
  }

  private flash(x: number, y: number, z: number, c: RGB, size: number) {
    const m = MeshBuilder.CreatePlane('flash', { size: size * 1.6 }, this.scene);
    m.billboardMode = Mesh.BILLBOARDMODE_ALL;
    m.position.set(x, y, z);
    m.material = this.mat('flash', c, this.flare, 1);
    m.isPickable = false;
    const t0 = performance.now();
    this.live.push({ update: (t) => { const k = (t - t0) / 250; m.scaling.setAll(1 + k); m.visibility = 1 - k; if (k >= 1) { m.dispose(); return false; } return true; } });
  }

  /** Expanding ground ring. */
  ring(x: number, z: number, radius: number, c: RGB, ms = 450) {
    const m = this.groundDisc('ring', 1, this.mat('ringfx', c, this.ringTex, 1));
    m.position.set(x, 0.08, z);
    const t0 = performance.now();
    this.live.push({ update: (t) => { const k = Math.min(1, (t - t0) / ms); const r = 0.3 + radius * k; m.scaling.set(r, 1, r); m.visibility = 1 - k * k; if (k >= 1) { m.dispose(); return false; } return true; } });
  }

  coneSwipe(x: number, z: number, facing: number, radius: number, arc: number, c: RGB) {
    const cone = this.coneDecal('swipe', radius, arc, this.mat('swipe', c, this.discTex, 0.9));
    cone.root.position.set(x, 0.1, z);
    cone.root.rotation.y = facing;
    const t0 = performance.now();
    this.live.push({ update: (t) => { const k = (t - t0) / 260; cone.disc.visibility = 1 - k; cone.root.scaling.setAll(0.6 + 0.4 * k); if (k >= 1) { cone.root.dispose(); return false; } return true; } });
  }

  /** Column of light/particles rising from a unit. */
  rise(x: number, z: number, c: RGB, size = 1) {
    this.ring(x, z, 1.4 * size, c, 600);
    if (!this.particles) return this.flash(x, 1.2, z, c, size * 1.4);
    const ps = new ParticleSystem('rise', 50, this.scene);
    ps.particleTexture = this.flare;
    ps.emitter = new Vector3(x, 0.2, z);
    ps.createCylinderEmitter(0.7 * size, 0.2, 0, 0);
    ps.color1 = new Color4(c[0], c[1], c[2], 1); ps.color2 = new Color4(1, 1, 1, 0.8); ps.colorDead = new Color4(c[0], c[1], c[2], 0);
    ps.minSize = 0.15; ps.maxSize = 0.45 * size; ps.minLifeTime = 0.5; ps.maxLifeTime = 0.9;
    ps.direction1 = new Vector3(0, 2, 0); ps.direction2 = new Vector3(0, 4, 0); ps.minEmitPower = 0.8; ps.maxEmitPower = 1.5;
    ps.manualEmitCount = 50; ps.targetStopDuration = 0.8; this.releaseAfterBurst(ps);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
  }

  beam(x: number, z: number, c: RGB) {
    const m = MeshBuilder.CreateCylinder('beam', { height: 14, diameterTop: 0.9, diameterBottom: 0.5, tessellation: 12 }, this.scene);
    m.position.set(x, 7, z);
    m.material = this.mat('beam', c, this.flare, 0.85);
    m.isPickable = false;
    const t0 = performance.now();
    this.live.push({ update: (t) => { const k = (t - t0) / 400; m.scaling.set(1 - k, 1, 1 - k); m.visibility = 1 - k; if (k >= 1) { m.dispose(); return false; } return true; } });
    this.burst(x, 0.5, z, c, 1.2, 30);
  }

  /** Glowing orb that flies from a source to a moving target, then bursts. */
  projectile(from: () => Vector3, to: () => Vector3, look: string, speed = 30) {
    const c = look === 'ash' ? LOOK.ash : look === 'holy' ? LOOK.holy : LOOK.fire;
    const orb = MeshBuilder.CreateSphere('proj', { diameter: 0.55, segments: 8 }, this.scene);
    const fire = look === 'fire';
    orb.material = this.mat('orb', fire ? [1, 0.94, 0.56] : c, this.flare, 1);
    orb.isPickable = false;
    const halo = MeshBuilder.CreatePlane('halo', { size: 1.8 }, this.scene);
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL; halo.material = this.mat('halo', c, this.flare, 0.9); halo.parent = orb; halo.isPickable = false;
    let ps: ParticleSystem | undefined;
    if (this.particles) {
      ps = new ParticleSystem('trail', 80, this.scene);
      ps.particleTexture = this.flare; ps.emitter = orb;
      ps.color1 = new Color4(c[0], c[1], c[2], 1); ps.color2 = new Color4(c[0], c[1] * 0.6, 0, 0.7); ps.colorDead = new Color4(0, 0, 0, 0);
      ps.minSize = 0.2; ps.maxSize = 0.45; ps.minLifeTime = 0.15; ps.maxLifeTime = 0.3; ps.emitRate = 160;
      if (fire) {
        ps.color1 = new Color4(1, 0.86, 0.24, 1);
        ps.color2 = new Color4(1, 0.32, 0.03, 1);
        ps.colorDead = new Color4(0.8, 0.08, 0, 0);
        ps.addSizeGradient(0, 0.36, 0.62);
        ps.addSizeGradient(1, 0.02, 0.08);
        ps.gravity.set(0, 6, 0);
      }
      ps.minEmitPower = 0; ps.maxEmitPower = fire ? 1.6 : 0.3; ps.blendMode = ParticleSystem.BLENDMODE_ADD;
      ps.start();
    }
    const p = from().clone();
    orb.position.copyFrom(p);
    let last = performance.now();
    this.live.push({ update: (t) => {
      const dt = (t - last) / 1000; last = t;
      const target = to();
      const d = target.subtract(p);
      const len = d.length();
      if (len <= speed * dt || len > 80) {
        if (ps) {
          ps.emitter = p;
          ps.stop();
          const trail = ps;
          setTimeout(() => trail.dispose(false), 450);
        }
        orb.dispose();
        if (fire) this.flash(target.x, target.y, target.z, LOOK.gold, 0.8);
        this.burst(target.x, target.y, target.z, c, 1.3);
        return false;
      }
      p.addInPlace(d.scaleInPlace((speed * dt) / len));
      orb.position.copyFrom(p);
      return true;
    } });
  }

  /** Visual for a resolved ability (`fx` event). */
  ability(vfx: string | undefined, x: number, z: number, facing: number, h = 1.2) {
    if (!vfx || !VFX[vfx]) return;
    // Align player weapon accents with the strike after wind-up. Server hits and
    // hostile telegraphs stay immediate. Drop stale accents after a tab suspension.
    if (vfx === 'slash' || vfx === 'twinSlash' || vfx === 'poison' || vfx === 'flurry' || vfx === 'cleave') {
      const contact = performance.now() + (vfx === 'slash' || vfx === 'cleave' ? 245 : 205);
      this.live.push({ update: now => {
        if (now < contact) return true;
        if (now - contact < 150) this.resolveAbility(vfx, x, z, facing, h);
        return false;
      } });
      return;
    }
    this.resolveAbility(vfx, x, z, facing, h);
  }

  private resolveAbility(vfx: string, x: number, z: number, facing: number, h: number) {
    const v = VFX[vfx];
    const c = LOOK[v.color];
    // Targeted ribbons wrap the side facing the attacker, area swings originate at the caster.
    if (vfx === 'slash' || vfx === 'twinSlash' || vfx === 'poison') facing += Math.PI;
    if (vfx === 'slash' || vfx === 'cleave') {
      this.blade(x, z, facing, vfx === 'slash' ? 0.58 : 0.16, LOOK.gold, vfx === 'slash' ? 1.38 : 2.3);
    } else if (vfx === 'twinSlash' || vfx === 'poison' || vfx === 'flurry') {
      const r = vfx === 'flurry' ? 2.1 : 1.26;
      this.blade(x, z, facing, 0.6, LOOK.shadow, r);
      this.blade(x, z, facing, -0.6, [0.83, 0.59, 1], r);
    } else if (vfx === 'heal' || vfx === 'heal_big' || vfx === 'barrier' || vfx === 'purify') {
      this.blessing(x, z, v.size ?? 1);
    }
    switch (v.kind) {
      case 'burst': this.burst(x, h, z, c, v.size ?? 1); break;
      case 'ring': this.ring(x, z, v.size ?? 5, c); this.burst(x, 0.4, z, c, 1, 25); break;
      case 'cone': this.coneSwipe(x, z, facing, v.size ?? 4, 120, c); break;
      case 'beam': this.beam(x, z, c); break;
      case 'rise': this.rise(x, z, c, v.size ?? 1); break;
    }
  }

  color(name: keyof typeof LOOK) { return LOOK[name]; }

  setCursor(on: boolean, x = 0, z = 0, radius = 1, ok = true) {
    this.cursor.setEnabled(on);
    if (!on) return;
    this.cursor.position.set(x, 0.07, z);
    this.cursor.scaling.set(radius, 1, radius);
    this.cursorMat.emissiveColor.set(ok ? 0.5 : 1, ok ? 0.85 : 0.3, ok ? 1 : 0.25);
  }

  shake(mag: number, dur = 0.25) { if (mag > this.shakeMag * (this.shakeT > 0 ? 1 : 0)) { this.shakeMag = mag; this.shakeT = dur; } }

  update(dt: number, cam: ArcRotateCamera) {
    const t = performance.now();
    // Projectile impacts can append flashes while updating the current frame.
    const active = this.live;
    this.live = [];
    for (const effect of active) if (effect.update(t)) this.live.push(effect);
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const k = Math.max(0, this.shakeT) * this.shakeMag;
      cam.targetScreenOffset.set((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);
    } else cam.targetScreenOffset.set(0, 0);
  }
}
