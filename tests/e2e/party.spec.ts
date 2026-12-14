import { expect, test, type Browser, type Page } from '@playwright/test';

/** Four real browser contexts form a party through the UI, enter the dungeon and see each other move. */

async function openPlayer(browser: Browser, name: string) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem('dungeonbreak.settings', JSON.stringify({ quality: 'low', master: 0 })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name}] pageerror`, e.message));
  await page.goto('/');
  await page.getByPlaceholder('Your name').fill(name);
  // wait for assets to finish loading (buttons enabled)
  await expect(page.getByRole('button', { name: 'Create party' })).toBeEnabled({ timeout: 60_000 });
  // the name must survive the menu re-render when loading finishes
  await expect(page.getByPlaceholder('Your name')).toHaveValue(name);
  expect(await page.evaluate(() => localStorage.getItem('dungeonbreak.name'))).toBe(name);
  return page;
}

const state = (page: Page) => page.evaluate(() => {
  const net = (window as any).__db.net;
  const st = net.room?.state;
  if (!st) return null;
  const players: Record<string, { name: string; hero: string; x: number; z: number; isBot: boolean; connected: boolean }> = {};
  st.players.forEach((p: any, id: string) => { players[id] = { name: p.name, hero: p.hero, x: p.x, z: p.z, isBot: p.isBot, connected: p.connected }; });
  return { phase: st.phase, code: st.code, me: net.sessionId, players };
});

test('four players form a party, start a run, move and reconnect', async ({ browser }) => {
  const names = ['Ana', 'Beto', 'Cata', 'Dani'];
  const heroes = ['Iron Vanguard', 'Dawnkeeper', 'Emberweaver', 'Shadowblade'];
  const pages = await Promise.all(names.map((n) => openPlayer(browser, n)));
  const [host, ...guests] = pages;

  await host.getByRole('button', { name: 'Create party' }).click();
  const code = (await host.locator('.code').textContent({ timeout: 15_000 }))!.trim();
  expect(code).toMatch(/^[A-Z]{4}$/);

  for (const g of guests) {
    await g.getByPlaceholder('CODE').fill(code);
    await g.getByRole('button', { name: 'Join' }).click();
    await expect(g.locator('.code')).toHaveText(code, { timeout: 15_000 });
  }
  await expect.poll(async () => Object.keys((await state(host))!.players).length).toBe(4);

  for (const [i, p] of pages.entries()) {
    await p.locator('.card h3', { hasText: heroes[i] }).click();
    await p.waitForTimeout(150);
    await p.getByRole('button', { name: 'Ready', exact: true }).click();
  }
  await expect(host.getByRole('button', { name: 'Enter the Keep' })).toBeEnabled({ timeout: 10_000 });
  await host.getByRole('button', { name: 'Enter the Keep' }).click();

  for (const p of pages) await expect.poll(async () => (await state(p))?.phase, { timeout: 20_000 }).toBe('running');
  const s0 = (await state(host))!;
  expect(new Set(Object.values(s0.players).map((p) => p.hero))).toEqual(new Set(['vanguard', 'dawnkeeper', 'emberweaver', 'shadowblade']));
  expect(Object.values(s0.players).every((p) => !p.isBot)).toBe(true);
  expect(new Set(Object.values(s0.players).map((p) => p.name))).toEqual(new Set(names));

  // a guest walks north; everyone else must see the new position
  const mover = guests[2];
  const moverId = (await state(mover))!.me;
  const z0 = s0.players[moverId].z;
  await mover.locator('#game').click({ position: { x: 640, y: 330 } });
  await mover.keyboard.down('KeyW');
  await mover.waitForTimeout(1500);
  await mover.keyboard.up('KeyW');
  for (const p of pages) await expect.poll(async () => (await state(p))!.players[moverId].z, { timeout: 5_000 }).toBeGreaterThan(z0 + 5);

  // an invalid request is rejected by the authoritative server, not trusted
  const err = await host.evaluate(() => new Promise<string>((res) => {
    const room = (window as any).__db.net.room;
    room.onMessage('err', (m: string) => res(m));
    room.send('cast', { id: 'meteor' }); // Vanguard does not know Meteor
  }));
  expect(err).toMatch(/Unknown ability/);

  // reload one browser mid-run: it resumes the same seat instead of being replaced by a bot
  const dani = guests[2];
  const daniId = (await state(dani))!.me;
  await dani.reload();
  await expect.poll(async () => (await state(dani))?.me, { timeout: 60_000 }).toBe(daniId);
  await expect.poll(async () => (await state(host))!.players[daniId]?.connected, { timeout: 10_000 }).toBe(true);
  expect((await state(host))!.players[daniId].isBot).toBe(false);

  // the HUD is visible on every client
  for (const p of pages) await expect(p.locator('.hotbar .slot').first()).toBeVisible();
  await host.screenshot({ path: 'test-results/e2e-host.png' });
});
