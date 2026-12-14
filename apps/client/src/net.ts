import { Client, type Room } from '@colyseus/sdk';
import { GameState, ROOM_NAME, type JoinOptions } from '@dungeonbreak/shared';

const RECONNECT_KEY = 'dungeonbreak.reconnect';

/** Network session: the Colyseus room plus a smoothed estimate of the server clock. */
export class Net {
  client = new Client({
    hostname: location.hostname,
    port: location.port ? Number(location.port) : undefined,
    secure: location.protocol === 'https:',
    pathname: import.meta.env.DEV ? '/colyseus' : '',
  });
  room?: Room<any, GameState>;
  ping = 0;
  bytesIn = 0;
  patches = 0;
  private offset = 0;
  private haveOffset = false;
  private pingTimer = 0;
  onStatus: (s: 'connected' | 'dropped' | 'reconnected' | 'left', code?: number) => void = () => {};

  get state(): GameState { return this.room!.state; }
  get me() { return this.room?.state.players.get(this.room.sessionId); }
  get sessionId() { return this.room?.sessionId ?? ''; }

  async create(opts: JoinOptions) { return this.attach(await this.client.create(ROOM_NAME, opts, GameState)); }
  async join(code: string, opts: JoinOptions) { return this.attach(await this.client.joinById(code.toUpperCase(), opts, GameState)); }

  async tryResume(): Promise<boolean> {
    const token = sessionStorage.getItem(RECONNECT_KEY);
    if (!token) return false;
    try {
      this.attach(await this.client.reconnect(token, GameState));
      return true;
    } catch {
      sessionStorage.removeItem(RECONNECT_KEY);
      return false;
    }
  }

  private attach(room: Room<any, GameState>) {
    this.room = room;
    sessionStorage.setItem(RECONNECT_KEY, room.reconnectionToken);
    room.onStateChange((s: GameState) => {
      this.patches++;
      const off = s.time - performance.now() / 1000;
      if (!this.haveOffset || Math.abs(off - this.offset) > 0.5) { this.offset = off; this.haveOffset = true; }
      else this.offset += (off - this.offset) * 0.08;
    });
    room.onMessage('pong', (m: { t: number }) => { this.ping = Math.round(performance.now() - m.t); });
    room.onDrop(() => this.onStatus('dropped'));
    room.onReconnect(() => { sessionStorage.setItem(RECONNECT_KEY, room.reconnectionToken); this.onStatus('reconnected'); });
    room.onLeave((code: number) => { sessionStorage.removeItem(RECONNECT_KEY); this.onStatus('left', code); });
    clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => room.send('ping', { t: performance.now() }), 2000);
    this.onStatus('connected');
    return room;
  }

  /** Current server time in seconds (same clock as state.time / castEnd / cooldowns). */
  serverNow(): number { return performance.now() / 1000 + this.offset; }

  send(type: string, msg?: unknown) { this.room?.send(type, msg); }

  async leave() {
    clearInterval(this.pingTimer);
    sessionStorage.removeItem(RECONNECT_KEY);
    const r = this.room;
    this.room = undefined;
    this.haveOffset = false;
    await r?.leave(true).catch(() => {});
  }
}

export const net = new Net();
