# Decisions

Short records of choices that shape the code. Newest last.

1. **No NestJS.** The server is one Colyseus room plus five tiny HTTP routes; NestJS would add a DI container, decorators and a build step for no feature we use. Express routes live in `apps/server/src/index.ts` (YAGNI).
2. **Colyseus 0.18 via `@colyseus/core` + `@colyseus/ws-transport`.** The `colyseus` meta package pulls uWebSockets from a git URL, which pnpm rejects and which needs native builds on Windows.
3. **Schema v5 builder (`schema({...})`, `t.*().default(...)`)** instead of decorators. Every numeric field has an explicit default: v5 leaves them `undefined` otherwise, which produced NaN positions.
4. **SQLite through `node:sqlite`** (Node ≥ 22.13). Zero native modules, so `pnpm install` works on any office laptop. Items are stored as JSON rows; four tables total.
5. **One package for shared code** (`packages/shared`, game data under `src/data/`) instead of a separate `game-data` package: the data and the rules that read it change together.
6. **One room = lobby + run.** No matchmaking lobby service; the 4-letter room id *is* the party code. Late joins are refused once a run starts (a bot holds a leaver's seat).
7. **The simulation (`World`) does not know about Colyseus.** It owns the schema state and is driven by `tick(dt)`; the room only forwards messages. This makes the headless balance simulator and unit tests possible.
8. **Bots use the same intent API as players** (`queueInput`, `requestCast`, `setTarget`), so anything a bot does a player can do and vice versa.
9. **Server clock in the state** (`state.time`, float64) and every cast/cooldown/aura end time in that clock; the client keeps a smoothed offset. Cooldown sweeps and cast bars need no per-event messages.
10. **Client prediction only for the local player's movement**, using the shared `moveWithCollision` and a fixed 20 Hz input step; everything else is interpolated 100 ms in the past. Abilities are not predicted (a 50 ms LAN round trip is not noticeable; mispredicted spells are).
11. **Vanilla TypeScript DOM UI** with a 20-line `h()` helper instead of a framework: the HUD updates at 15 Hz from the state, which is simpler without a virtual DOM.
12. **KayKit assets** for heroes, enemies and the dungeon: the only free (CC0) set with matching style and animations across all three. Heroes reuse three base models with props toggled and runtime tints.
13. **Dev: Vite (3000) proxies `/api` and `/colyseus` to the server (2567). Host: the server serves the built client on one port** — players only ever need one URL.
14. **Ground clicks via ray–plane intersection and hover via screen-space distance**, not mesh picking: cheaper and works with thin-instanced level geometry.
15. **Assets are committed** (32 MB) after processing so a fresh clone runs offline; `pnpm assets` reproduces them from pinned sources.
16. **Replay completed results from room memory.** A reconnecting participant can request the existing result until the party returns to the lobby or the room closes. Only completion grants loot.
17. **Keep tactical cues and stride timing client-side.** Reuse replicated cooldowns and zones for the HUD. The server resolves interrupts and hazard damage. Adjusting the running clip rate preserves movement speed and combat timing.
18. **Reuse KayKit attack clips and procedural effects.** Time blade trails and sparks to visual contact on the client. Damage, cooldowns and hostile warnings retain their original timing. Dispose of temporary meshes and particle systems without releasing the shared flare texture.
