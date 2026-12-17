import { Room, type Client } from '@colyseus/core';
import {
  GameState, HEROES, HERO_ORDER, MAX_LEVEL, MAX_PARTY, cleanName, companionGear, computeStats, generateItem, isProfileId, makeRng,
  type CastMsg, type InputMsg, type JoinOptions, type RunResults,
} from '@dungeonbreak/shared';
import { World } from '../sim/world.ts';
import { BOT_NAMES } from '../sim/bots.ts';
import { newBotMemory } from '../sim/units.ts';
import { newItemId, type Store } from '../db.ts';
import { config } from '../config.ts';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const usedCodes = new Set<string>();

function makeCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!usedCodes.has(c)) { usedCodes.add(c); return c; }
  }
}

export class DungeonRoom extends Room<{ state: GameState }> {
  static store: Store;
  override maxClients = MAX_PARTY;
  world!: World;
  private profiles = new Map<string, string>();
  private lastErr = new Map<string, number>();
  private lastResults: RunResults | null = null;

  override onCreate(options: { solo?: boolean }) {
    this.roomId = makeCode();
    const state = new GameState();
    state.code = this.roomId;
    state.solo = !!options?.solo;
    state.fillBots = !!options?.solo;
    this.setState(state);
    this.maxMessagesPerSecond = 120;
    this.world = new World(state);
    this.world.onAnnounce = (a) => this.broadcast('announce', a);
    this.world.onChestOpened = () => this.completeRun();
    this.setPatchRate(1000 / config.tickRate);
    this.setSimulationInterval((ms) => this.tick(ms / 1000), 1000 / config.tickRate);
    if (state.solo) this.setPrivate(true);

    this.onMessage('hero', (c, m: { hero: string }) => this.lobbyOnly(c) && this.setHero(c.sessionId, m?.hero));
    this.onMessage('ready', (c, m: { ready: boolean }) => {
      const p = this.state.players.get(c.sessionId);
      if (p && this.state.phase === 'lobby') p.ready = !!m?.ready;
    });
    this.onMessage('level', (c, m: { level: number }) => {
      if (!this.isHost(c) || this.state.phase !== 'lobby') return;
      this.state.level = Math.max(0, Math.min(this.maxAllowedLevel(), Math.floor(Number(m?.level) || 0)));
    });
    this.onMessage('fillBots', (c, m: { on: boolean }) => { if (this.isHost(c) && this.state.phase === 'lobby') this.state.fillBots = !!m?.on; });
    this.onMessage('start', (c) => this.tryStart(c));
    this.onMessage('requestResults', (c) => {
      if (this.state.phase !== 'complete' || !this.lastResults) return;
      const player = this.world.players.get(c.sessionId);
      if (player && !player.bot && this.profiles.has(c.sessionId)) c.send('results', this.lastResults);
    });
    this.onMessage('lobby', (c) => { if (this.isHost(c) && this.state.phase === 'complete') this.backToLobby(); });
    this.onMessage('input', (c, m: InputMsg) => this.world.queueInput(c.sessionId, m));
    this.onMessage('cast', (c, m: CastMsg) => this.err(c, this.world.requestCast(c.sessionId, m)));
    this.onMessage('target', (c, m: { id: string }) => this.world.setTarget(c.sessionId, String(m?.id ?? '')));
    this.onMessage('interact', (c) => this.err(c, this.world.interact(c.sessionId)));
    this.onMessage('release', (c) => this.world.release(c.sessionId));
    this.onMessage('order', (c, m: { kind: string }) => { if (this.state.phase === 'running') this.world.order(c.sessionId, String(m?.kind ?? '')); });
    this.onMessage('stopcast', (c) => { const p = this.world.players.get(c.sessionId); if (p) this.world.cancelCast(p); });
    this.onMessage('ping', (c, m: { t: number }) => c.send('pong', { t: m?.t, s: this.state.time }));
  }

  override onJoin(client: Client, options: JoinOptions) {
    if (this.state.phase !== 'lobby') throw new Error('This run has already started.');
    const name = cleanName(options?.name);
    const profileId = options?.profileId ?? '';
    if (!isProfileId(profileId)) throw new Error('Invalid profile. Reload the page and try again.');
    if ([...this.profiles.values()].includes(profileId)) throw new Error('You are already in this party (another tab?).');
    DungeonRoom.store.ensureProfile(profileId, name);
    this.profiles.set(client.sessionId, profileId);
    const taken = new Set([...this.state.players.values()].map((p) => p.hero));
    const wanted = options?.hero && HEROES[options.hero] ? options.hero : undefined;
    const hero = wanted ?? HERO_ORDER.find((h) => !taken.has(h)) ?? 'emberweaver';
    this.world.addPlayer(client.sessionId, name, hero, DungeonRoom.store.heroStats(profileId, hero), profileId);
    if (!this.state.hostId) this.state.hostId = client.sessionId;
    this.refreshLevelCap();
    this.broadcast('announce', { text: `${name} joined the party.`, kind: 'info' });
  }

  override onDrop(client: Client) {
    const p = this.state.players.get(client.sessionId);
    // a client whose join was refused never got a seat: allowing it to reconnect throws
    // "not joined" outside any handler, which used to take the whole server down
    if (!p) return;
    p.connected = false;
    this.allowReconnection(client, config.reconnectSeconds);
  }

  override onReconnect(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) { p.connected = true; this.broadcast('announce', { text: `${p.name} reconnected.`, kind: 'info' }); }
  }

  override onLeave(client: Client) {
    const id = client.sessionId;
    const p = this.world.players.get(id);
    if (!p) return;
    const name = p.s.name;
    if (this.state.phase === 'lobby' || this.state.phase === 'complete') {
      this.world.removePlayer(id);
    } else {
      // keep the party viable: a companion takes over the abandoned hero
      p.bot = newBotMemory([...this.world.players.keys()].indexOf(id));
      p.s.isBot = true;
      p.s.connected = true;
      p.s.name = `${name} (bot)`;
    }
    this.profiles.delete(id);
    if (this.state.phase === 'lobby') this.refreshLevelCap();
    if (this.state.hostId === id) {
      const next = [...this.world.players.values()].find((o) => !o.bot);
      this.state.hostId = next?.id ?? '';
    }
    this.broadcast('announce', { text: `${name} left the party.`, kind: 'warn' });
    if (![...this.world.players.values()].some((o) => !o.bot)) this.disconnect();
  }

  override onDispose() {
    this.lastResults = null;
    usedCodes.delete(this.roomId);
  }

  // ---------------------------------------------------------------- lobby
  private isHost(c: Client) { return this.state.hostId === c.sessionId; }
  private lobbyOnly(c: Client) { return this.state.phase === 'lobby' && !!this.state.players.get(c.sessionId); }

  private setHero(id: string, hero: string) {
    const p = this.world.players.get(id);
    if (!p || !HEROES[hero]) return;
    this.world.setHero(p, hero, DungeonRoom.store.heroStats(this.profiles.get(id) ?? '', hero));
  }

  private refreshLevelCap() {
    this.state.maxLevel = this.maxAllowedLevel();
    this.state.level = Math.min(this.state.level, this.state.maxLevel);
  }

  maxAllowedLevel() {
    let best = -1;
    for (const id of this.world.players.keys()) {
      const prof = this.profiles.get(id);
      if (prof) best = Math.max(best, DungeonRoom.store.highest(prof));
    }
    return Math.min(MAX_LEVEL, best + 1);
  }

  private tryStart(c: Client) {
    if (!this.isHost(c) || this.state.phase !== 'lobby') return;
    const humans = [...this.world.players.values()].filter((p) => !p.bot);
    const notReady = humans.filter((p) => !p.s.ready && p.id !== c.sessionId);
    if (notReady.length) return c.send('err', `Waiting for ${notReady.map((p) => p.s.name).join(', ')} to ready up`);
    for (const [id, p] of this.world.players) if (p.bot) this.world.removePlayer(id);
    if (this.state.fillBots) {
      const have = humans.map((p) => p.hero.role);
      const needed: string[] = [];
      if (!have.includes('tank')) needed.push('vanguard');
      if (!have.includes('healer')) needed.push('dawnkeeper');
      // damage dealers the humans are not already playing come first
      const dps = ['shadowblade', 'emberweaver'];
      needed.push(...dps.filter((h) => !humans.some((p) => p.hero.id === h)), ...dps);
      let i = 0;
      while (this.world.players.size < MAX_PARTY && i < needed.length) {
        const hero = needed[i++];
        const id = `bot-${i}`;
        this.world.addPlayer(id, BOT_NAMES[i % BOT_NAMES.length], hero, computeStats(hero, []), '', true);
      }
    }
    // companions wear gear matching the humans' average item level
    const ilvls = [...this.world.players.values()].filter((p) => !p.bot).map((p) => p.s.ilvl);
    const partyIlvl = ilvls.length ? Math.round(ilvls.reduce((a, b) => a + b, 0) / ilvls.length) : 0;
    for (const p of this.world.players.values()) if (p.bot) this.world.applyStats(p, computeStats(p.hero.id, companionGear(p.hero.id, partyIlvl)));
    this.state.level = Math.min(this.state.level, this.maxAllowedLevel());
    this.world.startRun(this.state.level);
    this.lock();
  }

  private backToLobby() {
    this.lastResults = null;
    this.state.phase = 'lobby';
    for (const [id, p] of this.world.players) {
      if (p.bot) { this.world.removePlayer(id); continue; }
      p.s.ready = false;
      p.s.alive = true;
      // reload stats: new gear may have been equipped
      this.world.applyStats(p, DungeonRoom.store.heroStats(this.profiles.get(id) ?? '', p.hero.id));
    }
    this.world.enemies.clear();
    this.state.enemies.clear();
    this.world.zones.clear();
    this.state.zones.clear();
    this.refreshLevelCap(); // a timed run may have unlocked the next level
    if (!this.state.solo) this.unlock();
  }

  private tick(dt: number) {
    this.world.tick(Math.min(dt, 0.25));
    const ev = this.world.flushEvents();
    if (ev.length) this.broadcast('ev', ev);
  }

  private err(c: Client, msg: string | null) {
    if (!msg) return;
    const last = this.lastErr.get(c.sessionId) ?? 0;
    if (this.state.time - last < 0.4) return;
    this.lastErr.set(c.sessionId, this.state.time);
    c.send('err', msg);
  }

  // ---------------------------------------------------------------- completion & loot
  private completeRun() {
    const st = this.state;
    if (st.phase !== 'running') return;
    st.runEnd = st.time;
    st.phase = 'complete';
    const time = this.world.elapsed();
    const timed = time <= st.timeLimit;
    const rng = makeRng(Date.now() & 0xffffffff);
    const results: RunResults = {
      dungeon: st.dungeon, level: st.level, time, timeLimit: st.timeLimit, timed, deaths: st.deaths,
      players: [...this.world.players.values()].map((p) => ({
        id: p.id, name: p.s.name, hero: p.hero.id, isBot: !!p.bot, dmg: p.s.dmg, heal: p.s.heal, taken: p.s.taken, interrupts: p.s.interrupts, deaths: p.s.deaths,
      })),
      loot: {}, best: {},
    };
    for (const p of this.world.players.values()) {
      const prof = this.profiles.get(p.id);
      if (p.bot || !prof) continue;
      const count = timed ? 2 : 1;
      const items = [];
      for (let i = 0; i < count; i++) {
        const it = generateItem(rng, p.hero.id, st.level, timed, newItemId());
        DungeonRoom.store.addItem(prof, it);
        items.push(it);
      }
      results.loot[p.id] = items;
      results.best[p.id] = DungeonRoom.store.recordRun(prof, st.dungeon, st.level, time, timed, p.hero.id);
    }
    this.lastResults = results;
    this.broadcast('results', results);
    this.broadcast('announce', { text: timed ? `Timed! ${st.level > 0 ? `+${st.level}` : 'Normal'} completed in time.` : 'Dungeon complete — but the timer ran out.', kind: 'success' });
  }
}
