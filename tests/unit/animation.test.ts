import { expect, it, vi } from 'vitest';
import { EntityView } from '../../apps/client/src/game/entities.ts';

function clip() {
  return {
    from: 0, to: 60, starts: 0, speedRatio: 1, isPlaying: false,
    start(_loop: boolean, speed: number) { this.starts++; this.speedRatio = speed; this.isPlaying = true; },
    stop() { this.isPlaying = false; },
  };
}

function runner() {
  const run = clip(), attack = clip(), death = clip();
  const view: EntityView = Object.assign(Object.create(EntityView.prototype), {
    root: { position: { set() {} }, rotation: {} }, x: 0, z: 0, kx: 0, kz: 0, rot: 0,
    kind: 'player', vx: 0, vz: 2, oneShotUntil: 0,
    char: { anims: new Map([['Running_A', run], ['Attack', attack], ['Death_A', death]]) },
  });
  view.updateAnim(true, '', false, 0);
  return { view, run, attack, death };
}

it('retimes the active stride without restarting it or cancelling hit pause', () => {
  const { view, run } = runner();
  expect(run.speedRatio).toBe(0.8);
  view.vz = 6.5;
  view.updateAnim(true, '', false, 0);
  expect(run.speedRatio).toBeCloseTo(6.5 / 5.5);
  view.vz = 10;
  view.updateAnim(true, '', false, 0);
  expect(run.speedRatio).toBe(1.4);
  view.hitPause(100);
  view.vz = 4;
  view.updateAnim(true, '', false, 0);
  expect(run.speedRatio).toBe(0.05);
  expect(run.starts).toBe(1);
  vi.spyOn(performance, 'now').mockReturnValueOnce(performance.now() + 101);
  try {
    view.apply(1 / 60);
    expect(run.speedRatio).toBe(0.8);
    expect(run.starts).toBe(1);
  } finally {
    vi.restoreAllMocks();
  }
});

it('keeps attack playback intact and clears its lock on death', () => {
  const { view, run, attack, death } = runner();
  view.oneShot('Attack', 1.25);
  view.updateAnim(true, '', false, 0);
  expect(attack.speedRatio).toBe(1.25);
  expect(attack.isPlaying).toBe(true);
  view.updateAnim(false, '', false, 0);
  expect(death.isPlaying).toBe(true);
  view.updateAnim(true, '', false, 0);
  expect(run.isPlaying).toBe(true);
});
