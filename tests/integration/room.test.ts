import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { Client, type Room } from '@colyseus/sdk';
import { ROOM_NAME, type RunResults } from '@dungeonbreak/shared';
import { createRequire } from 'node:module';
import { DungeonRoom } from '../../apps/server/src/rooms/DungeonRoom.ts';
import { Store } from '../../apps/server/src/db.ts';

const PORT = 2600 + Math.floor(Math.random() * 300);
let server: ChildProcess;

beforeAll(async () => {
  server = spawn('npx', ['tsx', 'apps/server/src/index.ts'], {
    env: { ...process.env, PORT: String(PORT), DB_FILE: ':memory:' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 20000);
    server.stdout!.on('data', (d) => { if (String(d).includes('Game server')) { clearTimeout(t); resolve(); } });
    server.stderr!.on('data', (d) => process.stderr.write(d));
  });
});
afterAll(() => { server?.kill(); });

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 8000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await wait(50); }
}

describe('multiplayer room', () => {
  it('replays one completed run only to its participants', async () => {
    const fromServer = createRequire(new URL('../../apps/server/package.json', import.meta.url));
    const { defineRoom, defineServer, matchMaker } = fromServer('@colyseus/core');
    const { WebSocketTransport } = fromServer('@colyseus/ws-transport');
    const transport = new WebSocketTransport();
    const previousStore = DungeonRoom.store;
    const store = new Store(':memory:');
    DungeonRoom.store = store;
    const local = defineServer({
      rooms: { [ROOM_NAME]: defineRoom(DungeonRoom) }, transport, greet: false, gracefullyShutdown: false,
    });
    await local.listen(0, '127.0.0.1');
    try {
      const url = `http://127.0.0.1:${transport.server.address().port}`;
      const profileId = 'replay-guest-0123456789';
      const host = await new Client(url).create(ROOM_NAME, { name: 'Ana', profileId: 'replay-host-0123456789' });
      const guestClient = new Client(url);
      const guest = await guestClient.joinById(host.roomId, { name: 'Ben', profileId });
      const room: DungeonRoom = matchMaker.getLocalRoomById(host.roomId);
      const broadcasts: RunResults[] = [];
      host.onMessage('results', (r: RunResults) => broadcasts.push(r));
      guest.send('ready', { ready: true });
      await until(() => !!room.state.players.get(guest.sessionId)?.ready);
      host.send('start');
      await until(() => room.state.phase === 'running');

      const token = guest.reconnectionToken;
      guest.reconnection.enabled = false;
      await guest.leave(false);
      await until(() => room.state.players.get(guest.sessionId)?.connected === false);
      room.world.onChestOpened();
      await until(() => broadcasts.length === 1);
      const earned = store.profile(profileId)!;
      expect(earned.runs).toHaveLength(1);
      expect(earned.items).toHaveLength(2);
      expect(broadcasts[0].loot[guest.sessionId].map(item => item.id).sort()).toEqual(earned.items.map(item => item.id).sort());
      room.world.onChestOpened();
      expect(store.profile(profileId)).toEqual(earned);

      const resumed = await guestClient.reconnect(token);
      expect(resumed.sessionId).toBe(guest.sessionId);
      const replies: RunResults[] = [];
      resumed.onMessage('results', (r: RunResults) => replies.push(r));
      let pong = 0;
      resumed.onMessage('pong', ({ t }: { t: number }) => { pong = t; });
      resumed.send('requestResults');
      resumed.send('requestResults');
      resumed.send('ping', { t: 1 });
      await until(() => pong === 1 || !resumed.connection.isOpen);
      expect(replies).toEqual([broadcasts[0], broadcasts[0]]);
      expect(store.profile(profileId)).toEqual(earned);

      host.send('lobby');
      await until(() => room.state.phase === 'lobby');
      resumed.send('requestResults');
      resumed.send('ping', { t: 2 });
      await until(() => pong === 2);
      expect(replies).toHaveLength(2);
      expect(broadcasts).toHaveLength(1);
      await resumed.leave();
      await host.leave();
    } finally {
      await local.gracefullyShutdown(false);
      DungeonRoom.store = previousStore;
      store.db.close();
    }
  });

  it('two clients join by code, pick heroes, start, move and fight with authoritative state', async () => {
    const a = new Client(`http://localhost:${PORT}`);
    const b = new Client(`http://localhost:${PORT}`);
    const ra: Room = await a.create(ROOM_NAME, { name: 'Ana', profileId: 'test-ana-0123456789ab' });
    expect(ra.roomId).toMatch(/^[A-Z]{4}$/);
    const rb: Room = await b.joinById(ra.roomId, { name: 'Ben', profileId: 'test-ben-0123456789ab' });
    await until(() => ra.state.players?.size === 2);

    ra.send('hero', { hero: 'vanguard' });
    rb.send('hero', { hero: 'emberweaver' });
    rb.send('ready', { ready: true });
    await until(() => ra.state.players.get(rb.sessionId)?.ready === true && ra.state.players.get(ra.sessionId)?.hero === 'vanguard');
    ra.send('start');
    await until(() => ra.state.phase === 'countdown');
    expect(rb.state.enemies.size).toBeGreaterThan(20);
    await until(() => ra.state.phase === 'running', 9000);

    // movement: intents only, server owns the position
    const me = () => ra.state.players.get(ra.sessionId);
    const z0 = me().z;
    for (let i = 1; i <= 20; i++) { ra.send('input', { seq: i, dx: 0, dz: 1, rot: 0 }); await wait(50); }
    await until(() => me().ackSeq >= 20);
    expect(me().z).toBeGreaterThan(z0 + 4);
    // the other client sees the same authoritative position
    await until(() => Math.abs(rb.state.players.get(ra.sessionId).z - me().z) < 0.01);

    // a cheat attempt: unknown ability is refused
    const errs: string[] = [];
    rb.onMessage('err', (m: string) => errs.push(m));
    rb.send('cast', { id: 'meteor_of_doom' });
    rb.send('cast', { id: 'shield_wall' });
    await until(() => errs.length >= 1);
    expect(errs[0]).toBe('Unknown ability');

    // casting a real ability produces combat events
    const events: any[] = [];
    ra.onMessage('ev', (ev: any[]) => events.push(...ev));
    ra.send('cast', { id: 'shield_wall' });
    await until(() => events.some((e) => e.k === 'fx' && e.a === 'shield_wall'));
    await until(() => [...me().auras].some((x: any) => x.id === 'shield_wall'));

    await ra.leave();
    await until(() => rb.state.players.get(ra.sessionId)?.isBot === true);
    await rb.leave();
  });

  it('solo practice fills the party with companions', async () => {
    const c = new Client(`http://localhost:${PORT}`);
    const r: Room = await c.create(ROOM_NAME, { name: 'Solo', profileId: 'test-solo-0123456789a', solo: true });
    r.send('hero', { hero: 'shadowblade' });
    r.send('start');
    await until(() => r.state.phase === 'countdown');
    expect(r.state.players.size).toBe(4);
    const heroes = [...r.state.players.values()].map((p: any) => p.hero).sort();
    expect(heroes).toContain('vanguard');
    expect(heroes).toContain('dawnkeeper');
    await r.leave();
  });

  it('profiles: ids are validated, names cleaned, and a profile holds one seat per party', async () => {
    const api = (path: string, body: unknown) => fetch(`http://localhost:${PORT}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await api('/api/profile/abc', { name: 'Eve' })).status).toBe(400); // too short to be a real random id
    expect((await api('/api/profile/has%20space%20and%20more%20chars', { name: 'Eve' })).status).toBe(400);
    const okRes = await api('/api/profile/test-eve-0123456789ab', { name: '<img src=x onerror=alert(1)>Eve' });
    expect(okRes.status).toBe(200);
    expect((await okRes.json()).name).not.toMatch(/[<>=()]/);

    const a = new Client(`http://localhost:${PORT}`);
    const b = new Client(`http://localhost:${PORT}`);
    const ra: Room = await a.create(ROOM_NAME, { name: 'Eve', profileId: 'test-eve-0123456789ab' });
    // the same profile from a second tab cannot take a second seat (and a second share of the loot)
    await expect(b.joinById(ra.roomId, { name: 'Eve again', profileId: 'test-eve-0123456789ab' })).rejects.toThrow(/already/i);
    await expect(b.joinById(ra.roomId, { name: 'Mallory', profileId: 'abc' })).rejects.toThrow(/profile/i);
    // a refused join used to crash the whole server
    expect((await fetch(`http://localhost:${PORT}/api/health`)).status).toBe(200);
    expect(ra.connection.isOpen).toBe(true);
    await ra.leave();
  });
});
