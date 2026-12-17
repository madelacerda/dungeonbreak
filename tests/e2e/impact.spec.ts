import { expect, test, type Page } from '@playwright/test';

const counts = (page: Page) => page.evaluate(() => {
  const { scene, fx } = (window as any).__db.game;
  return {
    meshes: scene.meshes.length, materials: scene.materials.length,
    particles: scene.particleSystems.length, effects: fx.live.length,
    flareReady: fx.flare.isReady(), edgeReady: fx.edge.isReady(),
  };
});

const volley = (page: Page) => page.evaluate(() => {
  const { game, net } = (window as any).__db;
  const { fx } = game;
  const origin = game.views.get(net.sessionId).root.position.clone();
  origin.y = 1.5;
  const target = origin.clone();
  target.z += 5;
  const spawned = [];
  for (const key of ['slash', 'twinSlash', 'heal_big', 'burst']) {
    const before = fx.live.length + game.scene.particleSystems.length;
    fx.ability(key, origin.x, origin.z, 0);
    if (fx.live.length + game.scene.particleSystems.length > before) spawned.push(key);
  }
  fx.projectile(() => origin, () => target, 'fire');
  return { spawned, particles: game.scene.particleSystems.length, projectile: !!game.scene.getMeshByName('proj') };
});

for (const quality of ['low', 'medium']) {
  test(`class impacts release transient resources and retain shared textures (${quality})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(q => localStorage.setItem('dungeonbreak.settings', JSON.stringify({ quality: q, master: 0 })), quality);
    await page.goto('/');
    await page.getByPlaceholder('Your name').fill('Ana');
    for (const name of ['Solo practice', 'Ready', 'Enter the Keep']) {
      await page.getByRole('button', { name, exact: true }).click({ timeout: 60_000 });
    }
    await page.waitForFunction(() => {
      const { game, net } = (window as any).__db;
      return net.room?.state.phase === 'running' && game.views.has(net.sessionId);
    });
    // Freeze gameplay messages while the normal render loop advances the effects.
    await page.evaluate(() => { (window as any).__db.net.room.connection.events.onmessage = () => {}; });
    const initial = await counts(page);
    const warmup = await volley(page);
    expect(warmup.spawned).toEqual(['slash', 'twinSlash', 'heal_big', 'burst']);
    expect(warmup.projectile).toBe(true);
    if (quality === 'medium') expect(warmup.particles).toBeGreaterThan(initial.particles);
    else expect(warmup.particles).toBe(initial.particles);

    // One-time material cache entries belong in the baseline.
    await expect.poll(() => counts(page), { timeout: 10_000 }).toMatchObject({
      effects: 0, particles: initial.particles, meshes: initial.meshes, flareReady: true, edgeReady: true,
    });
    const baseline = await counts(page);
    for (let i = 0; i < 6; i++) await volley(page);
    await expect.poll(() => counts(page), { timeout: 10_000 }).toEqual(baseline);
    expect(errors).toEqual([]);
  });
}
