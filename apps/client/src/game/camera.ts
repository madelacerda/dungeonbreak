import { isSolidAt, type DungeonMap } from '@dungeonbreak/shared';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';

/** Walls are about this tall: the camera may look over them, never through them. */
const WALL_H = 4.1;
/** closer than this the hero fills the screen: rise above the wall instead */
const MIN_DIST = 3.5;
const DRAG_PX = 4;

/**
 * WoW-style third-person camera: it orbits the hero, either mouse button dragged turns it,
 * the wheel zooms, and it pulls in instead of going through a wall.
 * Holding the right button also steers: the hero faces where the camera looks.
 */
export class CameraRig {
  yaw = -Math.PI / 2;
  pitch = 1.15;
  /** distance the player chose with the wheel; walls may shorten what is used */
  zoom = 12;
  /** right button held: the hero faces the camera's direction */
  steering = false;
  /** both buttons held: run forward */
  bothButtons = false;
  /** the last press turned into a drag, so its release is not a click */
  dragged = false;
  private buttons = 0;
  private downX = 0; private downY = 0;
  private dist = 12;
  private lift = 0; // how much the camera is raised over a wall right behind the hero (radians of pitch)

  constructor(private canvas: HTMLCanvasElement, private cam: ArcRotateCamera, private map: DungeonMap) {
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      this.buttons = e.buttons;
      this.downX = e.clientX; this.downY = e.clientY;
      this.dragged = false;
      this.sync();
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.buttons) return;
      if (!this.dragged && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > DRAG_PX) {
        this.dragged = true;
        canvas.requestPointerLock?.()?.catch?.(() => {});
      }
      if (!this.dragged) return;
      this.yaw -= e.movementX * 0.0055;
      this.pitch = Math.max(0.45, Math.min(1.42, this.pitch - e.movementY * 0.0045));
    });
    window.addEventListener('pointerup', (e) => {
      this.buttons = e.buttons;
      this.sync();
      if (!this.buttons && document.pointerLockElement === canvas) document.exitPointerLock();
    });
    window.addEventListener('blur', () => { this.buttons = 0; this.sync(); });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.max(4, Math.min(26, this.zoom * (1 + Math.sign(e.deltaY) * 0.1)));
    }, { passive: false });
  }

  private sync() {
    this.steering = (this.buttons & 2) !== 0;
    this.bothButtons = (this.buttons & 3) === 3;
  }

  /** Unit vector the camera looks along, on the ground plane. */
  forward(): [number, number] { return [-Math.cos(this.yaw), -Math.sin(this.yaw)]; }

  /** Heading (as used for unit rotation) of the camera's forward direction. */
  heading(): number { const [fx, fz] = this.forward(); return Math.atan2(fx, fz); }

  /** Place the camera behind the target, shortened by walls between them. */
  update(dt: number, tx: number, ty: number, tz: number) {
    const { dist, pitch } = this.clear(tx, ty, tz);
    // pull in at once (never show the inside of a wall), ease back out
    this.dist = dist < this.dist ? dist : this.dist + (dist - this.dist) * Math.min(1, dt * 4);
    const lift = this.pitch - pitch;
    this.lift = lift > this.lift ? lift : this.lift + (lift - this.lift) * Math.min(1, dt * 4); // rise at once, settle back gently
    this.cam.alpha = this.yaw;
    this.cam.beta = this.pitch - this.lift;
    this.cam.radius = this.dist;
  }

  /**
   * Where the camera can sit without a wall between it and the hero: closer, or, when there is no
   * room behind (back to a wall), at the chosen distance but raised to look over the wall.
   */
  private clear(tx: number, ty: number, tz: number): { dist: number; pitch: number } {
    const sinB = Math.sin(this.pitch), cosB = Math.cos(this.pitch);
    const cx = Math.cos(this.yaw), cz = Math.sin(this.yaw);
    const reach = this.zoom * sinB;
    for (let s = 0.3; s <= reach; s += 0.2) {
      if (!isSolidAt(this.map, tx + cx * s, tz + cz * s)) continue;
      const along = s / Math.max(0.05, sinB);
      if (ty + along * cosB >= WALL_H) break; // the view already passes over this wall
      if (along - 0.5 >= MIN_DIST) return { dist: along - 0.5, pitch: this.pitch };
      // steep enough that the line to the hero clears the wall top where it starts
      return { dist: this.zoom, pitch: Math.max(0.08, Math.atan2(Math.max(0.05, s - 0.25), WALL_H + 0.3)) }; // steep enough to see the hero down to its feet
    }
    return { dist: this.zoom, pitch: this.pitch };
  }
}
