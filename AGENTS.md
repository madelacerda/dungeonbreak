# Agent guide — Dungeonbreak

- Package manager: **pnpm 11** (Node ≥ 22.13). Install: `pnpm install`.
- Run: `pnpm dev` (client :3000 → server :2567; `CLIENT_PORT` / `SERVER_PORT` override). LAN host: `pnpm host`.
- Checks before committing: `pnpm typecheck`, `pnpm test`, and for UI/netcode changes `pnpm test:e2e` (uses installed Chrome).
- Balance changes: run `npx tsx apps/server/src/sim/headless.ts <level> <seed>` for a few seeds and compare completion time and deaths.
- Game data (heroes, abilities, auras, enemies, dungeon, items) lives in `packages/shared/src/data/`. The authoritative rules are in `apps/server/src/sim/` (`world.ts`, `ai.ts`, `bots.ts`). The client never decides outcomes.
- Every numeric schema field needs `.default(0)` (Colyseus schema v5).
- New third-party assets: add them to `scripts/prepare-assets.ts` with a pinned source and to `docs/ASSETS.md` with author and license. CC0 / CC BY / OFL only; never copy material from existing games.
- Commits: conventional (`feat(client): …`), never on `main`.
- Keep `docs/PROGRESS.md`, `docs/DECISIONS.md` and `docs/KNOWN_ISSUES.md` current.
