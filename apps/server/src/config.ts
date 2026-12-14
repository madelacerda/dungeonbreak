import { DEFAULT_TICK_RATE } from '@dungeonbreak/shared';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 2567),
  host: process.env.HOST ?? '0.0.0.0',
  tickRate: Math.max(10, Math.min(60, num(process.env.TICK_RATE, DEFAULT_TICK_RATE))),
  reconnectSeconds: num(process.env.RECONNECT_SECONDS, 60),
  dbFile: process.env.DB_FILE ?? resolve(root, 'data/dungeonbreak.sqlite'),
  clientDist: process.env.CLIENT_DIST ?? resolve(root, 'apps/client/dist'),
  serveClient: process.env.SERVE_CLIENT === '1',
};
