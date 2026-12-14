import { describe, expect, it } from 'vitest';
import { HOLLOW_KEEP, findPath, hasLineOfSight, isSolidAt, moveWithCollision, tileToWorld, PLAYER_RADIUS } from '@dungeonbreak/shared';

const m = HOLLOW_KEEP.map;

describe('dungeon map', () => {
  it('start, packs, bosses and chest are on floor tiles', () => {
    const tiles = [HOLLOW_KEEP.start, HOLLOW_KEEP.chest, ...HOLLOW_KEEP.packs.map((p) => p.tile), ...HOLLOW_KEEP.bosses.map((b) => b.tile)];
    for (const [x, y] of tiles) {
      const w = tileToWorld(m, x, y);
      expect(isSolidAt(m, w.x, w.z), `tile ${x},${y}`).toBe(false);
    }
  });

  it('every objective is reachable from the start', () => {
    const s = tileToWorld(m, ...HOLLOW_KEEP.start);
    for (const [x, y] of [HOLLOW_KEEP.chest, ...HOLLOW_KEEP.packs.map((p) => p.tile)]) {
      expect(findPath(m, s, tileToWorld(m, x, y))).not.toBeNull();
    }
  });

  it('walls stop movement and the mover slides', () => {
    const s = tileToWorld(m, 16, 52);
    // walk far south into the wall
    const p = moveWithCollision(m, s.x, s.z, 0, -40, PLAYER_RADIUS);
    expect(isSolidAt(m, p.x, p.z)).toBe(false);
    expect(p.z).toBeGreaterThan(s.z - 12);
  });

  it('pillars block line of sight', () => {
    const a = tileToWorld(m, 13, 39), b = tileToWorld(m, 13, 43);
    expect(hasLineOfSight(m, a.x, a.z, b.x, b.z)).toBe(false);
  });
});
