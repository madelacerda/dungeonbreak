import type { Area } from './data/types.ts';

export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az);

/** Facing angle convention: rot = atan2(dx, dz) (0 = +z/north, clockwise toward +x). */
export const angleTo = (ax: number, az: number, bx: number, bz: number) => Math.atan2(bx - ax, bz - az);

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Is point (px,pz) with radius pr inside area centred at (cx,cz) facing `facing`? */
export function inArea(area: Area, cx: number, cz: number, facing: number, px: number, pz: number, pr = 0): boolean {
  const d = dist(cx, cz, px, pz);
  if (d > area.radius + pr) return false;
  if (area.shape === 'circle') return true;
  if (d < pr + 0.5) return true;
  const half = (area.arc * Math.PI) / 360;
  return Math.abs(angleDiff(angleTo(cx, cz, px, pz), facing)) <= half + Math.atan2(pr, d);
}
