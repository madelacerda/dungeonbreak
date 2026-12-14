import { Color3, Matrix, MeshBuilder, Quaternion, StandardMaterial, Vector3, type Mesh, type TransformNode } from '@babylonjs/core';
import { FLOOR, PILLAR, TILE, cellAt, makeRng, tileToWorld, type DungeonDef } from '@dungeonbreak/shared';
import type { Assets } from './assets.ts';

export interface LevelInfo {
  torches: Vector3[];
  chest: TransformNode;
  meshes: Mesh[];
}

const mat = (x: number, y: number, z: number, rotY = 0, sx = 1, sy = 1, sz = 1) =>
  Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.RotationYawPitchRoll(rotY, 0, 0), new Vector3(x, y, z));

/** Builds The Hollow Keep from the shared tile map using KayKit modular pieces. */
export function buildLevel(assets: Assets, d: DungeonDef, shadows: boolean): LevelInfo {
  const m = d.map;
  const rng = makeRng(1337);
  const place: Record<string, Matrix[]> = {};
  const add = (piece: string, mx: Matrix) => (place[piece] ??= []).push(mx);
  const torches: Vector3[] = [];
  const keepClear: { x: number; z: number }[] = [
    tileToWorld(m, ...d.start), tileToWorld(m, ...d.chest), ...d.packs.map((p) => tileToWorld(m, ...p.tile)), ...d.bosses.map((b) => tileToWorld(m, ...b.tile)),
  ];
  const clear = (x: number, z: number, r: number) => keepClear.every((p) => Math.hypot(p.x - x, p.z - z) > r);
  const isFloor = (cx: number, cy: number) => cellAt(m, cx, cy) === FLOOR;
  const inRoom = (cx: number, cy: number) => m.rooms.some((r) => cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h);
  const half = TILE / 2;

  for (let cy = 0; cy < m.rows; cy++) {
    for (let cx = 0; cx < m.cols; cx++) {
      const cell = cellAt(m, cx, cy);
      const { x, z } = tileToWorld(m, cx, cy);
      if (cell === PILLAR) {
        add('floor_tile_large', mat(x, 0, z));
        add('pillar_decorated', mat(x, 0, z, 0, 1.55, 1.05, 1.55));
        continue;
      }
      if (cell !== FLOOR) continue;
      const r = rng.next();
      add(r < 0.06 ? 'floor_tile_large_rocks' : r < 0.08 && !inRoom(cx, cy) ? 'floor_tile_grate' : 'floor_tile_large', mat(x, 0, z, Math.floor(rng.next() * 4) * (Math.PI / 2)));

      // full-height walls on every edge that faces solid rock (the camera orbits, so any side can face it)
      // the wall piece is 1 m thick and centred on its line: push it into the rock so its face sits
      // exactly on the tile edge, where collision stops the heroes (otherwise they stand inside it)
      const out = half + 0.5;
      const edges: [number, number, number, number, number][] = [
        [0, -1, x, z + out, 0], [0, 1, x, z - out, Math.PI], [1, 0, x + out, z, Math.PI / 2], [-1, 0, x - out, z, -Math.PI / 2],
      ];
      for (const [dx, dy, wx, wz, rot] of edges) {
        const n = cellAt(m, cx + dx, cy + dy);
        if (n === FLOOR || n === PILLAR) continue;
        const wr = rng.next();
        const piece = wr < 0.12 ? 'wall_cracked' : wr < 0.16 ? 'wall_broken' : 'wall';
        add(piece, mat(wx, 0, wz, rot));
        if (dy === -1 && inRoom(cx, cy)) {
          // north wall decoration: torches on a rhythm, banners sometimes
          if ((cx + cy) % 3 === 0) {
            add('torch_mounted', mat(x, 2.4, z + half, Math.PI));
            torches.push(new Vector3(x, 2.9, z + half - 0.7));
          } else if (rng.next() < 0.22) {
            add(rng.next() < 0.5 ? 'banner_patternA_red' : 'banner_shield_red', mat(x, 0, z + half - 0.05, Math.PI));
          }
        } else if (dx !== 0 && inRoom(cx, cy) && (cy % 4 === 0)) {
          add('torch_mounted', mat(x + dx * half, 2.4, z, -dx * Math.PI / 2));
          torches.push(new Vector3(x + dx * (half - 0.7), 2.9, z));
        }
      }

      // clutter hugging the walls inside rooms
      const nearWall = [[0, -1], [1, 0], [-1, 0]].find(([dx, dy]) => !isFloor(cx + dx, cy + dy) && cellAt(m, cx + dx, cy + dy) !== PILLAR);
      if (nearWall && inRoom(cx, cy) && clear(x, z, 7) && rng.next() < 0.16) {
        const props = ['barrel_large', 'barrel_small_stack', 'crates_stacked', 'box_stacked', 'keg_decorated', 'trunk_large_A', 'shelves', 'table_long_broken'];
        const p = props[Math.floor(rng.next() * props.length)];
        const [dx, dy] = nearWall;
        const rot = dx === 0 ? Math.PI : -dx * Math.PI / 2;
        add(p, mat(x + dx * (half - 1.1), 0, z - dy * (half - 1.1), rot + (rng.next() - 0.5) * 0.4));
      } else if (!inRoom(cx, cy) && rng.next() < 0.07 && clear(x, z, 4)) {
        add('rubble_half', mat(x + (rng.next() - 0.5) * 1.5, 0, z + (rng.next() - 0.5) * 1.5, rng.next() * Math.PI * 2, 0.6, 0.6, 0.6));
      } else if (inRoom(cx, cy) && rng.next() < 0.025 && clear(x, z, 6)) {
        add(rng.next() < 0.5 ? 'candle_triple' : 'sword_shield_broken', mat(x + (rng.next() - 0.5) * 2, 0, z + (rng.next() - 0.5) * 2, rng.next() * Math.PI * 2));
      }
    }
  }
  // treasure around the final chest
  const cw = tileToWorld(m, ...d.chest);
  add('coin_stack_large', mat(cw.x + 1.6, 0, cw.z + 1.2, 0.6));
  add('coin_stack_large', mat(cw.x + 1.2, 0, cw.z - 1.5, 2.1));

  const meshes: Mesh[] = [];
  for (const [piece, list] of Object.entries(place)) meshes.push(...assets.thin(piece, list, { shadows: shadows && piece.startsWith('floor') }));
  meshes.push(rockCaps(meshes[0], d));
  const chest = assets.prop('chest_gold');
  chest.position.set(cw.x, 0, cw.z);
  chest.rotation.y = -Math.PI / 2;
  return { torches, chest, meshes };
}

/**
 * Dark stone caps on the rock next to the walkable area, at wall height. The orbiting camera can
 * look over the walls, and without these the rock would show as empty black.
 */
function rockCaps(any: Mesh, d: DungeonDef): Mesh {
  const m = d.map;
  const scene = any.getScene();
  const cap = MeshBuilder.CreateBox('rock-cap', { width: TILE, depth: TILE, height: 0.3 }, scene);
  const mtl = new StandardMaterial('rock-cap', scene);
  mtl.diffuseColor = new Color3(0.2, 0.18, 0.19);
  mtl.specularColor = Color3.Black();
  cap.material = mtl;
  cap.isPickable = false;
  const open = (cx: number, cy: number) => { const c = cellAt(m, cx, cy); return c === FLOOR || c === PILLAR; };
  const list: Matrix[] = [];
  for (let cy = 0; cy < m.rows; cy++) for (let cx = 0; cx < m.cols; cx++) {
    if (open(cx, cy)) continue;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) near = open(cx + dx, cy + dy);
    if (!near) continue;
    const { x, z } = tileToWorld(m, cx, cy);
    list.push(mat(x, 4.0, z));
  }
  cap.thinInstanceAdd(list);
  cap.freezeWorldMatrix();
  return cap;
}
