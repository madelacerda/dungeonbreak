import { AURAS, INPUT_RATE, PLAYER_RADIUS, PLAYER_SPEED, moveWithCollision, type DungeonMap, type PlayerState } from '@dungeonbreak/shared';
import { settings } from '../settings.ts';

interface PendingInput { seq: number; dx: number; dz: number }

/**
 * Local player input and client-side prediction.
 * Movement is simulated locally with the same fixed step and collision code as the server;
 * when a server snapshot arrives we rewind to the acknowledged position and replay pending inputs.
 */
export class Controller {
  keys = new Set<string>();
  seq = 0;
  pending: PendingInput[] = [];
  /** predicted simulation position */
  px = 0; pz = 0;
  /** the last fixed step's movement: rendering eases through it instead of jumping at 20 Hz */
  private lastDx = 0; private lastDz = 0;
  /** visual error offset, decays to zero so corrections are smooth */
  ex = 0; ez = 0;
  rot = 0;
  private acc = 0;
  private lastAck = -1;
  private initialized = false;
  enabled = false;
  corrections = 0;
  onAction: (action: string, e: KeyboardEvent) => void = () => {};

  constructor(private map: DungeonMap, private send: (type: string, msg: unknown) => void) {
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private key(e: KeyboardEvent, down: boolean) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (!down) { this.keys.delete(e.code); return; }
    if (e.code === 'Tab' || e.code === 'Space' || /^F[1-4]$/.test(e.code)) e.preventDefault();
    if (e.repeat) { this.keys.add(e.code); return; }
    this.keys.add(e.code);
    const action = Object.entries(settings.binds).find(([, code]) => code === e.code)?.[0];
    this.onAction(action ?? e.code, e);
  }

  private held(action: string) { return this.keys.has(settings.binds[action]); }

  /** Ground direction the camera looks along; W moves that way. */
  forward: () => [number, number] = () => [0, 1];
  /** Both mouse buttons held: run forward. */
  autoRun: () => boolean = () => false;

  /** World movement direction from the keys, relative to where the camera looks. */
  moveDir(): [number, number] {
    if (!this.enabled) return [0, 0];
    let side = 0, fwd = 0;
    if (this.held('up') || this.keys.has('ArrowUp') || this.autoRun()) fwd += 1;
    if (this.held('down') || this.keys.has('ArrowDown')) fwd -= 1;
    if (this.held('left') || this.keys.has('ArrowLeft')) side -= 1;
    if (this.held('right') || this.keys.has('ArrowRight')) side += 1;
    const m = Math.hypot(side, fwd);
    if (!m) return [0, 0];
    const [fx, fz] = this.forward();
    const dx = fx * fwd + fz * side, dz = fz * fwd - fx * side; // right = forward turned 90° clockwise
    return [dx / m, dz / m];
  }

  private speedMult(me: PlayerState) {
    let k = 1;
    let stunned = false;
    me.auras.forEach((a) => { const d = AURAS[a.id]; if (d?.speedMult) k *= d.speedMult; if (d?.stun) stunned = true; });
    return stunned ? 0 : k;
  }

  private step(me: PlayerState, dx: number, dz: number) {
    const speed = (PLAYER_SPEED * this.speedMult(me)) / INPUT_RATE;
    if (!speed || (!dx && !dz)) { this.lastDx = 0; this.lastDz = 0; return; }
    const p = moveWithCollision(this.map, this.px, this.pz, dx * speed, dz * speed, PLAYER_RADIUS);
    this.lastDx = p.x - this.px; this.lastDz = p.z - this.pz;
    this.px = p.x; this.pz = p.z;
  }

  /** Called every render frame. Emits fixed-rate inputs and advances prediction. */
  update(dt: number, me: PlayerState | undefined, facing: number) {
    if (!me) return;
    if (!this.initialized) this.reset(me);
    this.rot = facing;
    this.acc += Math.min(dt, 0.25);
    const stepT = 1 / INPUT_RATE;
    while (this.acc >= stepT) {
      this.acc -= stepT;
      const [dx, dz] = me.alive ? this.moveDir() : [0, 0];
      const seq = ++this.seq;
      this.send('input', { seq, dx, dz, rot: facing });
      this.pending.push({ seq, dx, dz });
      if (this.pending.length > 60) this.pending.shift();
      if (me.alive) this.step(me, dx, dz); // the server cancels non-moveCast casts when we move
      else { this.lastDx = 0; this.lastDz = 0; }
    }
    const decay = Math.exp(-dt * 10);
    this.ex *= decay; this.ez *= decay;
  }

  /** Reconcile against an authoritative snapshot. */
  reconcile(me: PlayerState) {
    if (!this.initialized) { this.reset(me); return; }
    if (me.ackSeq === this.lastAck && !this.pending.length) return;
    this.lastAck = me.ackSeq;
    while (this.pending.length && this.pending[0].seq <= me.ackSeq) this.pending.shift();
    const oldX = this.px + this.ex, oldZ = this.pz + this.ez;
    const keepDx = this.lastDx, keepDz = this.lastDz;
    this.px = me.x; this.pz = me.z;
    if (me.alive) for (const p of this.pending) this.step(me, p.dx, p.dz);
    this.lastDx = keepDx; this.lastDz = keepDz; // replay must not change what is being eased through
    const errX = oldX - this.px, errZ = oldZ - this.pz;
    const err = Math.hypot(errX, errZ);
    if (err > 3) { this.ex = 0; this.ez = 0; } // teleports, dashes, respawns: snap
    else { this.ex = errX; this.ez = errZ; if (err > 0.15) this.corrections++; }
  }

  reset(me: PlayerState) {
    this.px = me.x; this.pz = me.z; this.ex = 0; this.ez = 0; this.lastDx = 0; this.lastDz = 0;
    this.pending = []; this.lastAck = me.ackSeq; this.seq = Math.max(this.seq, me.ackSeq); this.initialized = true;
  }

  invalidate() { this.initialized = false; }

  /** Rendered position: between the previous and the current fixed step, plus the decaying correction. */
  get x() { return this.px - this.lastDx * (1 - this.alpha) + this.ex; }
  get z() { return this.pz - this.lastDz * (1 - this.alpha) + this.ez; }
  private get alpha() { return Math.min(1, this.acc * INPUT_RATE); }
}
