import { defineServer, defineRoom } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import express from 'express';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { ROOM_NAME, cleanName, isProfileId } from '@dungeonbreak/shared';
import { DungeonRoom } from './rooms/DungeonRoom.ts';
import { Store } from './db.ts';
import { config } from './config.ts';

const store = new Store(config.dbFile);
DungeonRoom.store = store;

export function lanUrls(port: number): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}`);
  }
  return out;
}

const server = defineServer({
  rooms: { [ROOM_NAME]: defineRoom(DungeonRoom) },
  transport: new WebSocketTransport({ pingInterval: 3000, pingMaxRetries: 3 }),
  greet: false,
  express: (app) => {
    app.use(express.json({ limit: '16kb' }));
    app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
    // the profile id in the path is the profile's secret: reject anything that is not one
    app.use('/api/profile/:id', (req, res, next) => { if (isProfileId(req.params.id)) next(); else res.status(400).json({ error: 'invalid profile id' }); });
    app.get('/api/info', (_req, res) => {
      const publicPort = Number(process.env.PUBLIC_PORT ?? (config.serveClient ? config.port : 3000));
      res.json({ lan: lanUrls(publicPort), tickRate: config.tickRate });
    });
    app.get('/api/profile/:id', (req, res) => {
      const p = store.profile(req.params.id);
      if (!p) { res.status(404).json({ error: 'not found' }); return; }
      res.json(p);
    });
    app.post('/api/profile/:id', (req, res) => {
      store.ensureProfile(req.params.id, cleanName(req.body?.name));
      res.json(store.profile(req.params.id));
    });
    app.post('/api/profile/:id/equip', (req, res) => {
      const ok = store.equip(req.params.id, String(req.body?.itemId ?? ''));
      res.status(ok ? 200 : 400).json(store.profile(req.params.id));
    });
    app.post('/api/profile/:id/salvage', (req, res) => {
      const ok = store.salvage(req.params.id, String(req.body?.itemId ?? ''));
      res.status(ok ? 200 : 400).json(store.profile(req.params.id));
    });
    if (config.serveClient && existsSync(config.clientDist)) {
      // the build writes .br/.gz copies (scripts/precompress.mjs): send those when the browser accepts them
      app.get(/\.(js|css|html|json|svg|glb|ttf|txt)$/, (req, res, next) => {
        const accepts = String(req.headers['accept-encoding'] ?? '');
        const rel = normalize(decodeURIComponent(req.path));
        if (rel.includes('..')) return next();
        for (const [enc, ext] of [['br', '.br'], ['gzip', '.gz']]) {
          if (!accepts.includes(enc) || !existsSync(join(config.clientDist, rel + ext))) continue;
          res.setHeader('Content-Encoding', enc);
          res.setHeader('Vary', 'Accept-Encoding');
          res.type(extname(rel));
          // hashed bundles never change; everything else is revalidated hourly
          return res.sendFile(rel + ext, { root: config.clientDist, maxAge: rel.startsWith('/assets/') ? '365d' : '1h', immutable: rel.startsWith('/assets/') });
        }
        next();
      });
      app.use(express.static(config.clientDist, { maxAge: '1h', index: 'index.html' }));
      app.get(/^\/(?!api|matchmake).*/, (_req, res) => res.sendFile(join(config.clientDist, 'index.html')));
    }
  },
});

await server.listen(config.port, config.host);
console.log(`\n  Dungeonbreak server — tick ${config.tickRate} Hz, db ${config.dbFile}`);
if (config.serveClient) {
  console.log('  Share one of these with your party:');
  for (const u of lanUrls(config.port)) console.log(`    ${u}`);
} else console.log(`  Game server on :${config.port} (the client dev server proxies to it)`);
