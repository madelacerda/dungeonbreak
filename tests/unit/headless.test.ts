import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../apps/server/src/sim/headless.ts';

describe('full dungeon run (4 companion bots, no network)', () => {
  it('is completable at Normal and both bosses die', () => {
    const r = runHeadless(0, 2);
    expect(r.bossesDown).toBe('warden,sorcerer');
    expect(r.packsLeft).toBe(0);
    expect(r.completed).toBe(true);
  });
});
