import { expect, test } from '@playwright/test';

test('tactical HUD distinguishes cooldowns, danger and protected casts at 720p', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => localStorage.setItem('dungeonbreak.settings', JSON.stringify({ quality: 'low', master: 0 })));
  await page.goto('/');
  await page.getByPlaceholder('Your name').fill('Ana');
  const solo = page.getByRole('button', { name: 'Solo practice' });
  await expect(solo).toBeEnabled({ timeout: 60_000 });
  await page.locator('select').selectOption('vanguard');
  await solo.click();
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.getByRole('button', { name: 'Enter the Keep' }).click();
  await page.waitForFunction(() => (window as any).__db.net.state.phase === 'running');

  const tank = page.locator('.party-frames .frame').filter({ hasText: 'Ana' });
  const kick = tank.locator('.kick');
  const danger = page.locator('.danger-alert');
  const cast = page.locator('.target-frame .bar.cast');
  await expect(kick).toContainText('READY');

  // Drive the real renderer with repeatable snapshots without affecting the game server.
  await page.evaluate(() => {
    const { net } = (window as any).__db;
    net.room.connection.events.onmessage = () => {};
    const now = net.serverNow();
    const me = net.me;
    me.cds.set('shield_bash', now + 10);
    me.hp = Math.floor(me.maxHp / 4);
    const enemy = net.state.enemies.values().next().value;
    me.targetId = enemy.id;
    enemy.castId = 'ash_bolt';
    enemy.castStart = now;
    enemy.castEnd = now + 20;
    const zone = { id: 'test', kind: 'telegraph', shape: 'circle', look: 'danger',
      x: me.x, z: me.z, radius: 4, hostile: true, start: now, end: now + 20 };
    Object.defineProperty(net.state, 'zones', { value: new Map([[zone.id, zone]]) });
  });
  await expect(kick).toHaveText(/\d+s/);
  await expect(tank).toHaveClass(/critical/);
  await expect(cast).toContainText(/interrupt/i);
  await expect(danger).toBeVisible();

  const panels = await page.locator('.player-frame, .target-frame, .run-info').evaluateAll(els =>
    els.map(el => el.getBoundingClientRect().toJSON()).sort((a, b) => a.left - b.left));
  expect(panels).toHaveLength(3);
  for (const [i, box] of panels.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(i ? panels[i - 1].right : 0);
    expect(box.right).toBeLessThanOrEqual(1280);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(720);
  }

  await page.evaluate(() => {
    const { net } = (window as any).__db;
    net.me.hp = net.me.maxHp;
    net.me.cds.delete('shield_bash');
    net.state.enemies.get(net.me.targetId).castId = 'crushing_swing';
    net.state.zones.get('test').hostile = false;
  });
  await expect(cast).toContainText(/protected/i);
  await expect(kick).toContainText('READY');
  await expect(tank).not.toHaveClass(/critical/);
  await expect(danger).toBeHidden();
  // Keep the tank inside the radius and rotate just the cone away and back.
  await page.evaluate(() => {
    const { net, game } = (window as any).__db;
    const now = net.serverNow();
    Object.assign(net.state.zones.get('test'), {
      hostile: true, shape: 'cone', arc: 90, angle: 0,
      x: game.controller.x, z: game.controller.z - 3, start: now, end: now + 20,
    });
  });
  await expect(danger).toBeVisible();
  await page.evaluate(() => { (window as any).__db.net.state.zones.get('test').angle = Math.PI; });
  await expect(danger).toBeHidden();
  await page.evaluate(() => { (window as any).__db.net.state.zones.get('test').angle = 0; });
  await expect(danger).toBeVisible();

  // An expired hostile telegraph may linger until the next server patch.
  await page.evaluate(() => {
    const { net } = (window as any).__db;
    net.state.zones.get('test').end = net.serverNow() - 0.01;
  });
  await expect(danger).toBeHidden();
  expect(errors).toEqual([]);
});
