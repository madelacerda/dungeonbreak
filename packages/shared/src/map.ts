import { TILE } from './constants.ts';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Vec2 { x: number; z: number }

export interface RoomDef extends Rect { id: string; name: string }

export interface DungeonMap {
  id: string;
  name: string;
  cols: number;
  rows: number;
  /** 0 = floor, 1 = wall/void, 2 = pillar (solid, rendered as a pillar). */
  cells: Uint8Array;
  rooms: RoomDef[];
}

export const FLOOR = 0;
export const WALL = 1;
export const PILLAR = 2;

export function buildMap(
  id: string,
  name: string,
  cols: number,
  rows: number,
  rooms: RoomDef[],
  corridors: Rect[],
  pillars: [number, number][],
): DungeonMap {
  const cells = new Uint8Array(cols * rows).fill(WALL);
  const carve = (r: Rect) => {
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++)
        if (x > 0 && y > 0 && x < cols - 1 && y < rows - 1) cells[y * cols + x] = FLOOR;
  };
  rooms.forEach(carve);
  corridors.forEach(carve);
  for (const [x, y] of pillars) cells[y * cols + x] = PILLAR;
  return { id, name, cols, rows, cells, rooms };
}

export function cellAt(m: DungeonMap, cx: number, cy: number): number {
  if (cx < 0 || cy < 0 || cx >= m.cols || cy >= m.rows) return WALL;
  return m.cells[cy * m.cols + cx];
}

export const isSolidCell = (m: DungeonMap, cx: number, cy: number) => cellAt(m, cx, cy) !== FLOOR;

/** Tile (col,row) centre → world. Row 0 is the far north; world +z points north. */
export function tileToWorld(m: DungeonMap, cx: number, cy: number): Vec2 {
  return { x: cx * TILE + TILE / 2, z: (m.rows - 1 - cy) * TILE + TILE / 2 };
}

export function worldToTile(m: DungeonMap, x: number, z: number): [number, number] {
  return [Math.floor(x / TILE), m.rows - 1 - Math.floor(z / TILE)];
}

export function isSolidAt(m: DungeonMap, x: number, z: number): boolean {
  const [cx, cy] = worldToTile(m, x, z);
  return isSolidCell(m, cx, cy);
}

/** Circle-vs-tile push-out. Returns a position not overlapping any solid tile. */
function resolve(m: DungeonMap, x: number, z: number, r: number): Vec2 {
  const [cx, cy] = worldToTile(m, x, z);
  for (let iter = 0; iter < 2; iter++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = cx + dx, ty = cy + dy;
        if (!isSolidCell(m, tx, ty)) continue;
        const minX = tx * TILE, maxX = minX + TILE;
        const minZ = (m.rows - 1 - ty) * TILE, maxZ = minZ + TILE;
        const px = Math.max(minX, Math.min(x, maxX));
        const pz = Math.max(minZ, Math.min(z, maxZ));
        const ddx = x - px, ddz = z - pz;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 < r * r) {
          if (d2 > 1e-9) {
            const d = Math.sqrt(d2);
            x = px + (ddx / d) * r;
            z = pz + (ddz / d) * r;
          } else {
            // centre inside the tile: push back toward the cell we came from
            const ox = x - (minX + TILE / 2), oz = z - (minZ + TILE / 2);
            if (Math.abs(ox) > Math.abs(oz)) x = ox > 0 ? maxX + r : minX - r;
            else z = oz > 0 ? maxZ + r : minZ - r;
          }
        }
      }
    }
  }
  return { x, z };
}

/** Moves a circle by (dx,dz) sliding along walls. Sub-steps keep fast movers from tunnelling. */
export function moveWithCollision(m: DungeonMap, x: number, z: number, dx: number, dz: number, r: number): Vec2 {
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / (r * 0.9)));
  let p = { x, z };
  for (let i = 0; i < steps; i++) p = resolve(m, p.x + dx / steps, p.z + dz / steps, r);
  return p;
}

/** Grid line-of-sight (pillars and walls block). */
export function hasLineOfSight(m: DungeonMap, ax: number, az: number, bx: number, bz: number): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.ceil(dist / (TILE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isSolidAt(m, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

/** A* over tiles (8-way, no corner cutting). Returns world waypoints excluding the start. */
export function findPath(m: DungeonMap, from: Vec2, to: Vec2): Vec2[] | null {
  const [sx, sy] = worldToTile(m, from.x, from.z);
  let [ex, ey] = worldToTile(m, to.x, to.z);
  if (isSolidCell(m, ex, ey)) {
    const n = nearestFloor(m, ex, ey);
    if (!n) return null;
    [ex, ey] = n;
  }
  const W = m.cols, N = m.cols * m.rows;
  const start = sy * W + sx, goal = ey * W + ex;
  if (start === goal) return [to];
  const g = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const open: number[] = [start];
  const f = new Float32Array(N).fill(Infinity);
  g[start] = 0;
  const h = (i: number) => {
    const dx = Math.abs((i % W) - ex), dy = Math.abs(Math.floor(i / W) - ey);
    return Math.max(dx, dy) + 0.41 * Math.min(dx, dy);
  };
  f[start] = h(start);
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % W, cy = Math.floor(cur / W);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (isSolidCell(m, nx, ny)) continue;
        if (dx && dy && (isSolidCell(m, cx + dx, cy) || isSolidCell(m, cx, cy + dy))) continue;
        const ni = ny * W + nx;
        const ng = g[cur] + (dx && dy ? 1.414 : 1);
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = cur;
          f[ni] = ng + h(ni);
          open.push(ni);
        }
      }
    }
  }
  if (came[goal] === -1) return null;
  const tiles: number[] = [];
  for (let c = goal; c !== start && c !== -1; c = came[c]) tiles.push(c);
  tiles.reverse();
  const pts = tiles.map((i) => tileToWorld(m, i % W, Math.floor(i / W)));
  pts[pts.length - 1] = isSolidAt(m, to.x, to.z) ? pts[pts.length - 1] : to;
  // string-pull: skip waypoints we can see past
  const out: Vec2[] = [];
  let anchor = from;
  for (let i = 0; i < pts.length; i++) {
    const next = pts[i + 1];
    if (next && hasLineOfSight(m, anchor.x, anchor.z, next.x, next.z)) continue;
    out.push(pts[i]);
    anchor = pts[i];
  }
  return out;
}

function nearestFloor(m: DungeonMap, cx: number, cy: number): [number, number] | null {
  for (let r = 1; r < 4; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (!isSolidCell(m, cx + dx, cy + dy)) return [cx + dx, cy + dy];
  return null;
}

export function roomAt(m: DungeonMap, x: number, z: number): RoomDef | undefined {
  const [cx, cy] = worldToTile(m, x, z);
  return m.rooms.find((r) => cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h);
}
