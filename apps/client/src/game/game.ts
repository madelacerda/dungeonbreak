import {
  ArcRotateCamera, Color3, Color4, DirectionalLight, DynamicTexture, Engine, GlowLayer, HemisphericLight, ImageProcessingConfiguration, Matrix,
  Mesh, MeshBuilder, PointLight, Scene, ShadowGenerator, StandardMaterial, Vector3,
} from '@babylonjs/core';
import {
  ABILITIES, AURAS, DUNGEONS, ENEMIES, HEROES, HERO_ORDER, angleDiff, angleTo, dist, groundAim, hitsInFront, tileToWorld,
  type AbilityDef, type CastMsg, type CombatEvent, type DungeonDef, type EnemyState, type GameState, type PlayerState,
} from '@dungeonbreak/shared';
import { audio } from '../audio.ts';
import { net } from '../net.ts';
import { settings, type Quality } from '../settings.ts';
import { Assets } from './assets.ts';
import { CameraRig } from './camera.ts';
import { Controller } from './controller.ts';
import { EntityView } from './entities.ts';
import { Fx } from './fx.ts';
import { buildLevel, type LevelInfo } from './level.ts';

export interface HudHooks {
  say(id: string, text: string): void;
  floatText(id: string, text: string, cls: string): void;
  combatLog(line: string, cls?: string): void;
  hurt(amount: number): void;
  error(msg: string): void;
}

const TURN_RATE = 15; // rad/s
const INTERP_DELAY = 0.1;
const TORCH_LIGHTS: Record<Quality, number> = { low: 0, medium: 4, high: 6 };

/** The 3D client: scene, camera, entity views, effects and the bridge between input and the network. */
export class Game {
  engine: Engine;
  scene: Scene;
  camera: ArcRotateCamera;
  rig: CameraRig;
  assets: Assets;
  fx!: Fx;
  level!: LevelInfo;
  dungeon: DungeonDef = DUNGEONS.hollow_keep;
  controller: Controller;
  views = new Map<string, EntityView>();
  showcase: EntityView[] = [];
  hud?: HudHooks;
  mouse = { x: 0, y: 0, inside: false };
  ground = new Vector3();
  hoverId = '';
  /** ally under the mouse on the party frames (mouseover healing) */
  hoverAlly = '';
  /** the mouse points at the ground (not the sky) this frame */
  private groundOk = false;
  /** local hero's rendered facing, and a point to keep facing briefly after acting */
  private myRot = 0;
  private faceAt: { x: number; z: number } | null = null;
  private faceUntil = 0;
  /**
   * A cast shown before the server confirms it (one round trip later): the cast animation and bar
   * start on the key press. Cleared when the server's own cast state or effect arrives, or on an error.
   */
  predicted: { id: string; start: number; end: number; at: number } | null = null;
  fps = 0;
  quality: Quality = settings.quality;
  private shadows?: ShadowGenerator;
  private torchLights: PointLight[] = [];
  private torchTimer = 0;
  private contacts!: Mesh;
  private contactMatrices = new Float32Array(48 * 16);
  private camTarget = new Vector3();
  private lastFrame = performance.now();
  private menuT = 0;
  private sun!: DirectionalLight;

  constructor(public canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, this.quality !== 'low', { stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: false }, false);
    this.applyResolution();
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.055, 0.092, 0.16, 1);
    this.scene.ambientColor = new Color3(0.17, 0.23, 0.35);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.055, 0.092, 0.16);
    this.scene.fogDensity = 0.019;
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClear = true;
    const ip = this.scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.25;
    ip.contrast = 1.15;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 2.2;
    ip.vignetteColor = new Color4(0, 0, 0, 0);

    this.camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.05, 13, Vector3.Zero(), this.scene);
    this.camera.minZ = 0.3;
    this.camera.maxZ = 160;
    this.camera.fov = 0.8;
    this.camera.inputs.clear(); // CameraRig drives it
    this.rig = new CameraRig(canvas, this.camera, this.dungeon.map);

    const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, -0.3), this.scene);
    hemi.intensity = 0.72;
    hemi.diffuse = new Color3(0.46, 0.65, 1);
    hemi.groundColor = new Color3(0.19, 0.18, 0.26);
    this.sun = new DirectionalLight('sun', new Vector3(-0.45, -1, 0.35), this.scene);
    this.sun.intensity = 0.9;
    this.sun.diffuse = new Color3(0.75, 0.85, 1);

    this.assets = new Assets(this.scene);
    this.controller = new Controller(this.dungeon.map, (t, m) => net.send(t, m));
    this.controller.forward = () => this.rig.forward();
    this.controller.autoRun = () => this.rig.bothButtons;

    canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top; this.mouse.inside = true; });
    canvas.addEventListener('pointerleave', () => { this.mouse.inside = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => this.engine.resize());
  }

  private applyResolution() {
    const dpr = window.devicePixelRatio || 1;
    const target = this.quality === 'low' ? 0.75 : this.quality === 'medium' ? Math.min(dpr, 1.25) : Math.min(dpr, 2);
    this.engine.setHardwareScalingLevel(1 / target);
  }

  async load(onProgress: (f: number) => void) {
    await this.assets.load(onProgress);
    if (this.quality === 'high') {
      this.shadows = new ShadowGenerator(2048, this.sun);
      this.shadows.usePercentageCloserFiltering = true;
      this.shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
      this.shadows.bias = 0.002;
      this.sun.position = new Vector3(30, 60, -10);
      this.sun.autoUpdateExtends = false;
      this.sun.shadowMinZ = 1; this.sun.shadowMaxZ = 140;
      this.sun.orthoLeft = -40; this.sun.orthoRight = 40; this.sun.orthoTop = 40; this.sun.orthoBottom = -40;
    }
    this.level = buildLevel(this.assets, this.dungeon, !!this.shadows);
    this.fx = new Fx(this.scene, this.quality);
    if (this.quality === 'high') {
      const glow = new GlowLayer('glow', this.scene, { mainTextureRatio: 0.5, blurKernelSize: 32 });
      glow.intensity = 0.55;
    }
    this.setupTorches();
    this.setupContacts();
    for (const m of this.scene.materials) (m as { maxSimultaneousLights?: number }).maxSimultaneousLights = TORCH_LIGHTS[this.quality] + 2;
    this.engine.runRenderLoop(() => this.frame());
  }

  // One soft contact pass for nearby feet, drawn before combat decals on every tier.
  private setupContacts() {
    const tex = new DynamicTexture('contact', 64, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(0,0,0,0.72)');
    gradient.addColorStop(0.5, 'rgba(0,0,0,0.34)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update();
    const mat = new StandardMaterial('contact', this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = Color3.Black();
    mat.opacityTexture = tex;
    mat.disableDepthWrite = true;
    const mesh = this.contacts = MeshBuilder.CreateGround('contacts', { width: 2, height: 2 }, this.scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer('matrix', this.contactMatrices, 16, false);
  }

  private updateContacts(views: Iterable<EntityView>) {
    const buf = this.contactMatrices;
    let i = 0;
    for (const v of views) {
      if (i >= buf.length) break;
      const pos = v.root.position;
      if (Vector3.DistanceSquared(pos, this.camTarget) > 32 * 32) continue;
      const scale = v.height / 2.5;
      buf[i] = buf[i + 10] = scale;
      buf[i + 5] = buf[i + 15] = 1;
      buf[i + 12] = pos.x;
      buf[i + 13] = 0.06; // Tile and grate surfaces sit at 0.05. Rocks still occlude the contact.
      buf[i + 14] = pos.z;
      i += 16;
    }
    this.contacts.setEnabled(i > 0);
    this.contacts.thinInstanceCount = i / 16;
    if (i) this.contacts.thinInstanceBufferUpdated('matrix');
  }

  private setupTorches() {
    const flameMat = new StandardMaterial('flame', this.scene);
    flameMat.emissiveColor = new Color3(2.5, 1.25, 0.38);
    flameMat.disableLighting = true;
    flameMat.alpha = 0.9;
    const base = MeshBuilder.CreateSphere('flame', { diameter: 0.32, segments: 6 }, this.scene);
    base.scaling.y = 1.6;
    base.material = flameMat;
    base.isPickable = false;
    const buf = new Float32Array(this.level.torches.length * 16);
    this.level.torches.forEach((p, i) => Matrix.Translation(p.x, p.y - 0.25, p.z).copyToArray(buf, i * 16));
    base.thinInstanceSetBuffer('matrix', buf, 16, true);
    for (let i = 0; i < TORCH_LIGHTS[this.quality]; i++) {
      const l = new PointLight('torch' + i, Vector3.Zero(), this.scene);
      l.diffuse = new Color3(1, 0.47, 0.16);
      l.specular = new Color3(0.4, 0.25, 0.1);
      l.range = 14;
      l.intensity = 0;
      this.torchLights.push(l);
    }
  }

  private updateTorches(dt: number) {
    this.torchTimer -= dt;
    const t = performance.now() / 1000;
    if (this.torchTimer <= 0 && this.torchLights.length) {
      this.torchTimer = 0.4;
      const c = this.camTarget;
      const sorted = [...this.level.torches].sort((a, b) => Vector3.DistanceSquared(a, c) - Vector3.DistanceSquared(b, c));
      this.torchLights.forEach((l, i) => { const p = sorted[i]; if (p) l.position.copyFrom(p); });
    }
    this.torchLights.forEach((l, i) => { l.intensity = 19 + Math.sin(t * 9 + i * 1.7) * 1.2 + Math.sin(t * 23 + i) * 0.6; });
  }

  // ---------- menu showcase ----------

  showMenuScene(on: boolean) {
    for (const v of this.showcase) v.dispose();
    this.showcase = [];
    if (!on) return;
    const s = tileToWorld(this.dungeon.map, ...this.dungeon.start);
    HERO_ORDER.forEach((id, i) => {
      const v = new EntityView(this.scene, this.assets, 'player', 'show-' + id, id, this.shadows);
      v.setPose(s.x - 4.5 + i * 3, s.z + 1.5, Math.PI, 0);
      v.apply(0);
      this.showcase.push(v);
    });
  }

  // ---------- frame ----------

  private frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.fps = this.engine.getFps();
    const state = net.room?.state as GameState | undefined;
    if (state) this.syncWorld(state, dt);
    else this.menuCamera(dt);
    this.updateTorches(dt);
    this.updateContacts(state ? this.views.values() : this.showcase);
    this.fx.update(dt, this.camera);
    this.scene.render();
  }

  private menuCamera(dt: number) {
    this.menuT += dt;
    const s = tileToWorld(this.dungeon.map, ...this.dungeon.start);
    this.camTarget.set(s.x, 1.2, s.z + 1);
    this.camera.target.copyFrom(this.camTarget);
    this.camera.alpha = -Math.PI / 2 + Math.sin(this.menuT * 0.12) * 0.35;
    this.camera.beta = 1.18;
    this.camera.radius = 13;
  }

  private groundPoint() {
    const hs = this.engine.getHardwareScalingLevel();
    const ray = this.scene.createPickingRay(this.mouse.x / hs, this.mouse.y / hs, Matrix.Identity(), this.camera);
    const t = ray.direction.y < -1e-4 ? -ray.origin.y / ray.direction.y : -1;
    this.groundOk = this.mouse.inside && t > 0;
    if (this.groundOk) this.ground.set(ray.origin.x + ray.direction.x * t, 0, ray.origin.z + ray.direction.z * t);
  }

  /** Screen position (CSS px) of a world point. */
  project(x: number, y: number, z: number) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const p = Vector3.Project(new Vector3(x, y, z), Matrix.Identity(), this.scene.getTransformMatrix(), this.camera.viewport.toGlobal(w, h));
    return { x: p.x, y: p.y, visible: p.z > 0 && p.z < 1 };
  }

  private syncWorld(st: GameState, dt: number) {
    const me = st.players.get(net.sessionId);
    const renderT = net.serverNow() - INTERP_DELAY;
    if (me) this.updateFacing(me, dt);
    const seen = new Set<string>();

    st.players.forEach((p, id) => {
      seen.add(id);
      let v = this.views.get(id);
      if (v && v.type !== p.hero) { v.dispose(); this.views.delete(id); v = undefined; }
      if (!v) { v = new EntityView(this.scene, this.assets, 'player', id, p.hero, this.shadows); this.views.set(id, v); }
      v.pushSnap(st.time, p.x, p.z, p.rot); // one snapshot per server patch (same time = no-op)
      if (id === net.sessionId) {
        v.setPose(this.controller.x, this.controller.z, this.facing(me!), dt);
        if (this.predicted && (p.castId === this.predicted.id || performance.now() - this.predicted.at > 400)) this.predicted = null;
        v.updateAnim(p.alive, this.myCast(p)?.id ?? '', false, v.rot);
      } else {
        v.interpolate(renderT, dt);
        v.updateAnim(p.alive, p.castId, false, v.rot);
      }
      v.apply(dt);
    });
    st.enemies.forEach((e, id) => {
      seen.add(id);
      let v = this.views.get(id);
      if (!v) { v = new EntityView(this.scene, this.assets, 'enemy', id, e.kind, this.shadows); this.views.set(id, v); }
      v.pushSnap(st.time, e.x, e.z, e.rot);
      v.interpolate(renderT, dt);
      v.updateAnim(e.alive, e.castId, e.engaged, v.rot);
      v.apply(dt);
    });
    for (const [id, v] of this.views) if (!seen.has(id)) { v.dispose(); this.views.delete(id); }

    this.fx.syncZones(st.zones as never, net.serverNow());

    // input & camera
    this.controller.enabled = !!me && (st.phase === 'running' || st.phase === 'lobby' || st.phase === 'complete') && !document.body.classList.contains('modal-open');
    this.groundPoint();
    this.controller.update(dt, me, me ? this.facing(me) : 0);
    if (me) {
      const tx = this.controller.x, tz = this.controller.z;
      this.camTarget.x += (tx - this.camTarget.x) * Math.min(1, dt * 8);
      this.camTarget.z += (tz - this.camTarget.z) * Math.min(1, dt * 8);
      this.camTarget.y = 1;
      this.camTarget.y = 1.6; // shoulder height: the camera looks past the hero, not down at its feet
      this.camera.target.copyFrom(this.camTarget);
      this.rig.update(dt, this.camTarget.x, this.camTarget.y, this.camTarget.z);
      audio.listener.x = tx; audio.listener.z = tz;
      if (this.shadows) this.sun.position.set(tx + 30, 60, tz - 10);
    }
    this.updateHover(st);
    this.updateRings(st, me);
  }

  /** Where the local hero wants to face, WoW-style: where it walks; toward what it attacks. */
  private desiredFacing(me: PlayerState): number {
    if (!me.alive) return me.rot;
    if (me.castId && me.targetId) {
      const t = this.unitPos(me.targetId);
      if (t) return angleTo(this.controller.x, this.controller.z, t.x, t.z);
    }
    if (this.faceAt && performance.now() < this.faceUntil) return angleTo(this.controller.x, this.controller.z, this.faceAt.x, this.faceAt.z);
    if (this.rig.steering) return this.rig.heading(); // right button held: face where the camera looks
    const [dx, dz] = this.controller.moveDir();
    if (dx || dz) return Math.atan2(dx, dz);
    const e = me.targetId ? net.state.enemies.get(me.targetId) : undefined;
    if (e?.alive && e.engaged && dist(this.controller.x, this.controller.z, e.x, e.z) < 30) return angleTo(this.controller.x, this.controller.z, e.x, e.z);
    return this.myRot;
  }

  /** Turns at a capped rate (a half turn in about 0.2 s) instead of snapping. */
  private updateFacing(me: PlayerState, dt: number) {
    const d = angleDiff(this.desiredFacing(me), this.myRot);
    const max = TURN_RATE * dt;
    this.myRot += Math.max(-max, Math.min(max, d));
  }

  facing(_me: PlayerState) { return this.myRot; }

  /** Show the cast right away when the server will almost surely accept it. */
  private predictCast(me: PlayerState, ab: AbilityDef) {
    const now = net.serverNow();
    const offGcdInstant = ab.gcd === false && ab.castTime === 0;
    const busy = !!me.castId && me.castEnd > now;
    const ready = (me.cds.get(ab.id) ?? 0) <= now && (ab.gcd === false || me.gcdEnd <= now + 0.05) && (ab.cost ?? 0) <= me.res;
    if (!me.alive || !ready || (busy && !offGcdInstant) || this.predicted) return;
    this.predicted = { id: ab.id, start: now, end: now + ab.castTime, at: performance.now() };
    const v = this.views.get(net.sessionId);
    if (ab.castTime > 0) v?.setCastAnim(ab.anim);
    else v?.oneShot(ab.anim, 1.25);
  }

  /** The cast the local hero is in: the server's, or the predicted one until it answers. */
  myCast(me: PlayerState): { id: string; start: number; end: number } | null {
    const now = net.serverNow();
    if (me.castId && me.castEnd > now) return { id: me.castId, start: me.castStart, end: me.castEnd };
    const p = this.predicted;
    if (p && ABILITIES[p.id].castTime > 0 && performance.now() - p.at < 400) return p;
    return null;
  }

  cancelPrediction() { this.predicted = null; }

  unitPos(id: string): { x: number; z: number } | undefined {
    if (id === net.sessionId) return { x: this.controller.x, z: this.controller.z };
    const v = this.views.get(id);
    return v ? { x: v.x, z: v.z } : undefined;
  }

  private updateHover(st: GameState) {
    this.hoverId = '';
    if (!this.mouse.inside) return;
    let best = 42;
    const test = (id: string, alive: boolean, h: number) => {
      const v = this.views.get(id);
      if (!v || !alive) return;
      const p = this.project(v.x, h * 0.5, v.z);
      const d = Math.hypot(p.x - this.mouse.x, p.y - this.mouse.y);
      if (d < best) { best = d; this.hoverId = id; }
    };
    st.enemies.forEach((e, id) => test(id, e.alive, this.views.get(id)?.height ?? 2));
    st.players.forEach((p, id) => { if (id !== net.sessionId) test(id, true, 2.4); });
  }

  private updateRings(st: GameState, me: PlayerState | undefined) {
    const tgt = me?.targetId ? this.views.get(me.targetId) : undefined;
    const tState = me?.targetId ? (st.enemies.get(me.targetId) ?? st.players.get(me.targetId)) : undefined;
    this.fx.targetRing.setEnabled(!!tgt && !!tState && (tState as { alive: boolean }).alive);
    if (tgt) {
      const isEnemy = st.enemies.has(me!.targetId);
      const r = isEnemy ? (ENEMIES[(tState as EnemyState).kind]?.radius ?? 0.6) * 1.9 + 0.4 : 1.3;
      this.fx.targetRing.position.set(tgt.x, 0.06, tgt.z);
      this.fx.targetRing.scaling.set(r, 1, r);
      this.fx.targetRing.rotation.y += 0.01;
      (this.fx.targetRing.material as StandardMaterial).emissiveColor.set(isEnemy ? 1 : 0.4, isEnemy ? 0.25 : 1, isEnemy ? 0.2 : 0.5);
    }
    const hv = this.hoverId && this.hoverId !== me?.targetId ? this.views.get(this.hoverId) : undefined;
    this.fx.hoverRing.setEnabled(!!hv);
    if (hv) {
      const e = st.enemies.get(this.hoverId);
      const r = e ? (ENEMIES[e.kind]?.radius ?? 0.6) * 1.9 + 0.4 : 1.3;
      this.fx.hoverRing.position.set(hv.x, 0.05, hv.z);
      this.fx.hoverRing.scaling.set(r, 1, r);
    }
    this.canvas.style.cursor = this.hoverId && st.enemies.has(this.hoverId) ? 'crosshair' : 'default';
  }

  // ---------- actions ----------

  heroAbility(slot: string): string | undefined {
    const me = net.me;
    if (!me) return;
    return HEROES[me.hero]?.abilities.find((a) => a.slot === slot)?.id;
  }

  cast(abilityId: string) {
    const me = net.me;
    if (!me) return;
    const ab = ABILITIES[abilityId];
    if (!ab) return;
    const msg: CastMsg = { id: abilityId };
    const st = net.state;
    let aimAt: { x: number; z: number } | undefined;
    if (ab.target === 'enemy') {
      const t = me.targetId && st.enemies.get(me.targetId)?.alive ? me.targetId : (this.hoverId && st.enemies.get(this.hoverId)?.alive ? this.hoverId : '');
      if (t) msg.target = t;
      if (t && t !== me.targetId) this.setTarget(t);
    } else if (ab.target === 'ally') {
      // a party frame under the mouse (deliberate), then the chosen target, then an ally under the cursor
      const cand = [this.hoverAlly, me.targetId, this.hoverId].find((id) => id && st.players.get(id)?.alive);
      msg.target = cand || net.sessionId;
    } else if (ab.target === 'deadAlly') {
      const cand = [this.hoverAlly, me.targetId, this.hoverId].find((id) => id && st.players.get(id) && !st.players.get(id)!.alive);
      if (cand) msg.target = cand;
    } else if (ab.target === 'point') {
      const self = { x: this.controller.x, z: this.controller.z };
      const enemy = me.targetId && st.enemies.get(me.targetId)?.alive ? this.unitPos(me.targetId) : undefined;
      const allyId = [this.hoverAlly, me.targetId].find((id) => id && st.players.get(id)?.alive);
      const ally = allyId ? this.unitPos(allyId) : undefined;
      const cursor = this.groundOk && dist(self.x, self.z, this.ground.x, this.ground.z) <= ab.range ? { x: this.ground.x, z: this.ground.z } : undefined;
      const aim = groundAim(ab, { enemy, ally, self }, cursor);
      if (aim === enemy) aimAt = enemy; // no point sent: the server drops it on the target where it really is now
      else { msg.x = aim.x; msg.z = aim.z; }
    }
    // turn toward what we act on for a moment, so attacks look aimed even while walking
    const at = aimAt ?? (msg.target && msg.target !== net.sessionId ? this.unitPos(msg.target)
      : msg.x !== undefined ? { x: msg.x, z: msg.z! }
      : hitsInFront(ab) && me.targetId && st.enemies.get(me.targetId)?.alive ? this.unitPos(me.targetId) : undefined);
    if (at) { this.faceAt = { x: at.x, z: at.z }; this.faceUntil = performance.now() + 700; }
    this.predictCast(me, ab);
    net.send('cast', msg);
  }

  setTarget(id: string) {
    net.send('target', { id });
    const me = net.me;
    if (me) me.targetId = id; // optimistic; next patch confirms
  }

  /** Tab: cycle through living enemies near the player, closest first. */
  cycleTarget() {
    const st = net.state;
    const me = net.me;
    if (!me) return;
    const px = this.controller.x, pz = this.controller.z;
    const list: { id: string; d: number }[] = [];
    st.enemies.forEach((e, id) => { if (e.alive) { const d = dist(px, pz, e.x, e.z); if (d < 30) list.push({ id, d }); } });
    if (!list.length) return;
    list.sort((a, b) => a.d - b.d);
    const i = list.findIndex((l) => l.id === me.targetId);
    this.setTarget(list[(i + 1) % list.length].id);
  }

  partyTarget(i: number) {
    const ids = [net.sessionId, ...[...net.state.players.keys()].filter((k) => k !== net.sessionId)];
    if (ids[i]) this.setTarget(ids[i]);
  }

  clickTarget() { if (this.hoverId) this.setTarget(this.hoverId); }

  // ---------- events ----------

  private pos3(id: string | undefined, y = 1.2) {
    const p = id ? this.unitPos(id) : undefined;
    return p ? new Vector3(p.x, y, p.z) : undefined;
  }

  handleEvents(events: CombatEvent[]) {
    const st = net.state;
    const meId = net.sessionId;
    const name = (id?: string) => (id ? (st.players.get(id)?.name ?? (st.enemies.get(id) ? ENEMIES[st.enemies.get(id)!.kind]?.name : '')) : '') || '?';
    for (const e of events) {
      const src = e.s ? this.views.get(e.s) : undefined;
      const tgt = e.t ? this.views.get(e.t) : undefined;
      const ab = e.a ? ABILITIES[e.a] : undefined;
      const mine = e.s === meId, onMe = e.t === meId;
      switch (e.k) {
        case 'cast': {
          if (!ab) break;
          src?.setCastAnim(ab.anim);
          const enemy = e.s ? st.enemies.get(e.s) : undefined;
          if (enemy && ab.castTime > 0) {
            if (ENEMIES[enemy.kind]?.boss) audio.play('boss_warn', { x: src?.x, z: src?.z, volume: 0.8 });
            if (ab.interruptible) this.hud?.combatLog(`${name(e.s)} begins casting ${ab.name}`, 'warn');
          }
          if (ab.castTime > 0 && mine) audio.play('fire_cast', { volume: 0.25, throttle: 200 });
          break;
        }
        case 'fx': this.fxEvent(e, src, tgt); break;
        case 'dmg': {
          tgt?.flash();
          const big = (e.v ?? 0) > 1500;
          const isZone = e.a?.startsWith('zone:');
          if (onMe) {
            this.hud?.floatText(e.t!, `-${e.v}`, 'taken' + (e.c ? ' crit' : ''));
            this.hud?.hurt(e.v ?? 0);
            if (big) this.fx.shake(0.06);
            if (!isZone) audio.play('player_hurt', { volume: 0.6, throttle: 250 });
          } else if (mine) {
            this.hud?.floatText(e.t!, `${e.v}${e.c ? '!' : ''}`, 'dmg' + (e.c ? ' crit' : ''));
            // direct hits (not damage over time or fire on the ground) land with weight
            if (ab && src && tgt && !isZone) {
              tgt.recoil(src.x, src.z, e.c ? 0.32 : 0.16);
              if (ab.range <= 6) src.hitPause(e.c ? 90 : 55);
              if (e.c) this.fx.shake(0.05, 0.12);
            }
            audio.play(e.c ? 'hit_heavy' : 'hit', { volume: 0.5, throttle: 70 });
          } else if (settings.damageNumbers && st.enemies.has(e.t!) && e.s && st.players.has(e.s)) {
            this.hud?.floatText(e.t!, `${e.v}`, 'dmg small');
          }
          if (mine || onMe) this.hud?.combatLog(`${mine ? 'Your' : name(e.s) + '’s'} ${ab?.name ?? (e.a && AURAS[e.a]?.name) ?? (isZone ? 'fire' : 'attack')} hits ${onMe ? 'you' : name(e.t)} for ${e.v}${e.c ? ' (crit)' : ''}`, onMe ? 'bad' : '');
          break;
        }
        case 'heal':
          if (mine || onMe) {
            this.hud?.floatText(e.t!, `+${e.v}`, 'heal' + (e.c ? ' crit' : ''));
            this.hud?.combatLog(`${mine ? 'Your' : name(e.s) + '’s'} ${ab?.name ?? 'heal'} heals ${onMe ? 'you' : name(e.t)} for ${e.v}`, 'good');
          }
          break;
        case 'absorb': if (mine || onMe) this.hud?.floatText(e.t!, `(${e.v} absorbed)`, 'absorb'); break;
        case 'dodge': if (mine || onMe) this.hud?.floatText(e.t!, 'Dodge', 'absorb'); break;
        case 'interrupt': {
          this.hud?.floatText(e.t!, 'Interrupted!', 'info');
          const p = this.pos3(e.t, 1.8);
          if (p) this.fx.burst(p.x, p.y, p.z, this.fx.color('interrupt'), 1.4);
          audio.play('interrupt', { x: p?.x, z: p?.z });
          this.hud?.combatLog(`${name(e.s)} interrupted ${name(e.t)}${e.a && ABILITIES[e.a] ? ` (${ABILITIES[e.a].name})` : ''}`, 'good');
          break;
        }
        case 'death': {
          const enemy = e.t ? st.enemies.get(e.t) : undefined;
          if (enemy) {
            audio.play('enemy_death', { x: tgt?.x, z: tgt?.z, throttle: 80 });
            if (ENEMIES[enemy.kind]?.boss) { this.fx.shake(0.3, 0.8); audio.play('victory', { volume: 0.7 }); }
          } else {
            audio.play('death', { x: tgt?.x, z: tgt?.z });
            this.hud?.combatLog(`${onMe ? 'You die' : name(e.t) + ' dies'}.`, 'bad');
          }
          break;
        }
        case 'res': if (tgt) this.fx.rise(tgt.x, tgt.z, this.fx.color('gold'), 1.4); audio.play('heal_big', { x: tgt?.x, z: tgt?.z }); break;
        case 'cleanse': if (tgt) this.fx.rise(tgt.x, tgt.z, this.fx.color('holy'), 0.8); break;
        case 'taunt': if (tgt) this.fx.burst(tgt.x, 2.6, tgt.z, this.fx.color('telegraph'), 0.8, 20); break;
        case 'say': if (e.s && e.a) { this.hud?.say(e.s, e.a); this.hud?.combatLog(`${name(e.s)}: “${e.a}”`, 'say'); } break;
      }
    }
  }

  private fxEvent(e: CombatEvent, src?: EntityView, tgt?: EntityView) {
    const a = e.a ?? '';
    const st = net.state;
    if (a === 'melee') {
      const enemy = e.s ? st.enemies.get(e.s) : undefined;
      if (src && enemy) { src.oneShot(ENEMIES[enemy.kind]?.attackAnim, 1.3); audio.play('swing', { x: src.x, z: src.z, volume: 0.35, throttle: 90 }); }
      return;
    }
    if (a === 'fizzle') { if (src) this.fx.burst(src.x, 1.6, src.z, [0.6, 0.6, 0.6], 0.6, 12); return; }
    if (a === 'spawn') { this.fx.burst(e.x ?? 0, 0.5, e.z ?? 0, this.fx.color('bone'), 1.5); audio.play('summon', { x: e.x, z: e.z, throttle: 200 }); return; }
    if (a === 'chest') {
      this.fx.rise(e.x ?? 0, e.z ?? 0, this.fx.color('gold'), 2); this.fx.burst(e.x ?? 0, 1, e.z ?? 0, this.fx.color('gold'), 2.5, 80);
      audio.play('chest'); audio.play('loot', { volume: 0.8 });
      this.level.chest.getChildMeshes().forEach((m) => { if (/lid/i.test(m.name)) m.rotation.x -= 1.2; });
      return;
    }
    if (a.endsWith(':impact')) {
      const base = ABILITIES[a.slice(0, -7)];
      const fire = !base || /meteor|burning|cinder|ember|pyro/.test(base.id);
      const c = fire ? this.fx.color('fire') : this.fx.color('bone');
      this.fx.ring(e.x ?? 0, e.z ?? 0, 4, c);
      this.fx.burst(e.x ?? 0, 0.6, e.z ?? 0, c, 2.4, 60);
      this.fx.shake(base?.id === 'meteor' ? 0.25 : 0.12);
      audio.play(fire ? 'fire_impact' : 'quake', { x: e.x, z: e.z });
      return;
    }
    const ab = ABILITIES[a];
    if (!ab) return;
    const p = this.predicted;
    if (e.s === net.sessionId && p?.id === a && ab.castTime === 0) this.predicted = null; // its animation already played on the key press
    else src?.oneShot(ab.anim, 1.25);
    const facing = src?.rot ?? 0;
    const sx = src?.x ?? e.x ?? 0, sz = src?.z ?? e.z ?? 0;
    if (ab.projectile && src && tgt) {
      const s = src, t = tgt;
      this.fx.projectile(() => new Vector3(s.x, 1.6, s.z), () => new Vector3(t.x, 1.2, t.z), ab.projectile, ab.projectile === 'ash' ? 22 : 34);
    } else if (ab.target === 'point' || ab.target === 'none' || ab.target === 'self' || !tgt) {
      const px = ab.target === 'point' ? (e.x ?? sx) : sx, pz = ab.target === 'point' ? (e.z ?? sz) : sz;
      this.fx.ability(ab.vfx, px, pz, facing);
    } else this.fx.ability(ab.vfx === 'slash' && src?.type === 'shadowblade' ? 'twinSlash' : ab.vfx, tgt.x, tgt.z, facing);
    if (ab.id === 'ground_slam' || ab.id === 'pyroclasm' || ab.id === 'hollow_fury') this.fx.shake(0.12);
    if (ab.id === 'reaping_cleave' || ab.id === 'crushing_swing') { if (src) this.fx.coneSwipe(src.x, src.z, src.rot, ab.telegraph?.area.radius ?? 6, (ab.telegraph?.area as { arc?: number })?.arc ?? 90, this.fx.color('telegraph')); this.fx.shake(0.15); }
    audio.play(ab.sfx, { x: sx, z: sz, volume: e.s === net.sessionId ? 0.9 : 0.6 });
  }

  resetLocal() { this.controller.invalidate(); }
}
