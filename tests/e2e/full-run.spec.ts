import { expect, test, type Page } from '@playwright/test';

/**
 * A whole run in a real browser, at real speed: solo practice as the Emberweaver with three companions.
 * The test plays the human: it follows the tank along the route, fights what the tank fights, opens the
 * chest, checks the rewards (screen + saved profile) and starts a second run from the same lobby.
 * About 15 minutes; run it with `pnpm test:e2e:full`.
 */

const snap = (page: Page) => page.evaluate(() => {
  const net = (window as any).__db.net;
  const st = net.room?.state;
  if (!st) return null;
  const me = st.players.get(net.sessionId);
  const enemies = [...st.enemies.values()] as any[];
  return {
    phase: st.phase as string, bossesDown: st.bossesDown as string, chestReady: st.chestReady as boolean,
    time: st.time - st.runStart, deaths: st.deaths as number, alive: enemies.filter((e) => e.alive).length, total: enemies.length,
    me: { alive: me.alive as boolean, dmg: me.dmg as number, hp: me.hp as number, maxHp: me.maxHp as number },
    dead: ([...st.players.values()] as any[]).filter((p) => !p.alive).map((p) => p.name).sort().join(','),
  };
});

/** Plays the human hero from inside the page, with the same keys and calls a player's input goes through. */
function startAutopilot(page: Page) {
  return page.evaluate(() => {
    const { game, net } = (window as any).__db;
    const key = (code: string, down: boolean) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
    let walking = false;
    const walk = (on: boolean) => { if (on !== walking) { key('KeyW', on); walking = on; } };
    const trail: { x: number; z: number }[] = [];
    let lastCrumb = 0, lastBurst = -99;
    (window as any).__autopilot = window.setInterval(() => {
      const st = net.room?.state;
      if (!st || st.phase !== 'running') { walk(false); return; }
      const me = st.players.get(net.sessionId);
      if (!me.alive) {
        walk(false);
        trail.length = 0;
        if (st.time - me.diedAt > 12) { key('KeyR', true); key('KeyR', false); } // release if nobody revived us
        return;
      }
      const tank = [...st.players.values()].find((p: any) => p.hero === 'vanguard' && p.alive) as any
        ?? [...st.players.values()].find((p: any) => p.isBot && p.alive) as any;
      // follow the tank's own path (breadcrumbs), so walls and corners are never in the way
      if (tank && st.time - lastCrumb > 0.4) {
        const last = trail.at(-1);
        if (!last || Math.hypot(last.x - tank.x, last.z - tank.z) > 1) trail.push({ x: tank.x, z: tank.z });
        lastCrumb = st.time;
      }
      let goal: { x: number; z: number } | undefined;
      let near = 1.5;
      // step out of fire and red telegraphs, as a player would: to the nearest companion standing clear
      // (companions choose safe spots on the server; cones are treated as full circles, which errs safe)
      const danger = (x: number, z: number) => [...st.zones.values()].some((zn: any) => zn.hostile && Math.hypot(zn.x - x, zn.z - z) < zn.radius + 0.9);
      if (danger(me.x, me.z)) {
        const refuge = ([...st.players.values()] as any[]).filter((o) => o.alive && o !== me && !danger(o.x, o.z))
          .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
        if (refuge) { goal = { x: refuge.x, z: refuge.z }; near = 0.8; }
      }
      if (!goal && st.chestReady) {
        const c = game.level.chest.position;
        if (Math.hypot(c.x - me.x, c.z - me.z) < 14 || !trail.length) { goal = { x: c.x, z: c.z }; near = 2.5; trail.length = 0; }
      }
      while (!goal && trail.length && Math.hypot(trail[0].x - me.x, trail[0].z - me.z) < 1.5) trail.shift();
      if (!goal && trail.length && (!tank || Math.hypot(tank.x - me.x, tank.z - me.z) > 6)) goal = trail[0];
      if (goal && Math.hypot(goal.x - me.x, goal.z - me.z) > near) {
        game.rig.yaw = Math.atan2(-(goal.z - me.z), -(goal.x - me.x)); // camera behind, W walks toward the goal
        walk(true);
        return;
      }
      walk(false);
      if (st.chestReady && goal) { key('KeyF', true); key('KeyF', false); return; }
      // fight what the tank fights
      const tgt = tank?.targetId ? st.enemies.get(tank.targetId) : undefined;
      if (tgt?.alive && tgt.engaged) {
        if (me.targetId !== tank.targetId) game.setTarget(tank.targetId);
        if (!me.castId) {
          if (st.time - lastBurst > 8.5) { game.cast('flame_burst'); lastBurst = st.time; } else game.cast('firebolt');
        }
      }
    }, 100);
  });
}

test('a full run: combat, both bosses, the chest, rewards and a second run', async ({ page }) => {
  test.setTimeout(22 * 60_000);
  await page.addInitScript(() => localStorage.setItem('dungeonbreak.settings', JSON.stringify({ quality: 'low', master: 0 })));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByPlaceholder('Your name').fill('Runner');
  await expect(page.getByRole('button', { name: 'Solo practice' })).toBeEnabled({ timeout: 60_000 });
  await page.locator('select').selectOption('emberweaver');
  await page.getByRole('button', { name: 'Solo practice' }).click();
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.getByRole('button', { name: 'Enter the Keep' }).click();
  await expect.poll(async () => (await snap(page))?.phase, { timeout: 20_000 }).toBe('running');
  const first = (await snap(page))!;
  expect(first.alive).toBe(first.total);

  // the companions walk the route; the human keeps up
  await page.getByRole('button', { name: 'Lead' }).click();
  await startAutopilot(page);

  const t0 = Date.now();
  let last = '';
  for (;;) {
    const s = (await snap(page))!;
    const line = `${Math.round(s.time)}s enemies ${s.alive}/${s.total} bosses [${s.bossesDown}] deaths ${s.deaths} dead [${s.dead}] chest ${s.chestReady}`;
    if (line.replace(/^\d+s /, '') !== last) { console.log(line); last = line.replace(/^\d+s /, ''); }
    if (s.phase === 'complete') break;
    expect(Date.now() - t0, 'the run should end well inside the 16-minute timer').toBeLessThan(17 * 60_000);
    await page.waitForTimeout(3000);
  }
  await page.evaluate(() => window.clearInterval((window as any).__autopilot));

  const end = (await snap(page))!;
  expect(end.bossesDown.split(',').filter(Boolean).sort()).toEqual(['sorcerer', 'warden']);
  expect(end.me.dmg, 'the human hero took part in the fights').toBeGreaterThan(0);

  // rewards: on the results screen and saved to the profile
  await expect(page.locator('.results')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.results .item').first()).toBeVisible();
  const profile = await page.evaluate(async () => {
    const id = localStorage.getItem('dungeonbreak.profileId');
    return (await fetch(`/api/profile/${id}`)).json();
  });
  expect(profile.items.length).toBeGreaterThan(0);
  expect(profile.runs).toHaveLength(1);
  expect(profile.highest).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: 'test-results/e2e-full-run-results.png' });

  // replay from the same room: back to the lobby, ready, and a fresh dungeon
  await page.getByRole('button', { name: 'Back to lobby' }).click();
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.getByRole('button', { name: 'Enter the Keep' }).click();
  await expect.poll(async () => (await snap(page))?.phase, { timeout: 20_000 }).toBe('running');
  const again = (await snap(page))!;
  expect(again.alive).toBe(again.total);
  expect(again.bossesDown).toBe('');
  expect(again.me.hp).toBe(again.me.maxHp);
  expect(errors, 'no uncaught errors in the page').toEqual([]);
});
