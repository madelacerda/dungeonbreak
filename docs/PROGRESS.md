# Progress

Last updated: 2026-12-14 · branch `feat/dungeonbreak-mvp`

## Milestone status

| Milestone | Status | Evidence |
|---|---|---|
| 1. Foundation (monorepo, server, client, rooms, movement) | Done | `pnpm dev`; integration test with 2 real clients; prediction matches server exactly in browser (0 corrections) |
| 2. Combat (4 heroes, GCD/cooldowns/resources/casts, threat, interrupts, auras, zones, death/res) | Done | `tests/unit/combat.test.ts`; played in browser: targeting, casts, damage numbers, interrupts by bots |
| 3. Dungeon (The Hollow Keep, 7 packs, 2 bosses with phases, chest, completion) | Done | headless sim completes both bosses (`tests/unit/headless.test.ts`) |
| 4. Progression (levels +1…+20, timer, modifiers, loot, armory, SQLite persistence) | Done | `tests/unit/persistence.test.ts` (data survives restart); results screen + armory UI |
| 5. Polish (HUD, VFX, audio, settings, keybinding, debug overlay) | Mostly done | see KNOWN_ISSUES for bot AI and perf measurement gaps |
| 6. Release validation | Partly done | 4-browser Playwright e2e (party by code, start, movement sync, server rejection, reload-reconnect) passes; `pnpm host` and Docker image verified to serve the game |

## Verified on 2026-12-14

- `pnpm test`: 5 files, 13 tests pass (unit, headless run, Colyseus integration, persistence).
- `pnpm test:e2e`: 4 contexts pass in ~13 s.
- `pnpm typecheck`: clean.
- Browser: menu, lobby, solo run with bots, combat, reconnect after refresh; 60 FPS on M5 at medium quality.
- `pnpm host` on a single port and `docker build` + run both answer `/api/health` and serve the client.

## Next steps

1. Playtest with real coworkers on the LAN; measure FPS on a Windows office laptop at Low/Medium.
2. Bot danger avoidance during the Sorcerer fight.
3. A full human clear including both bosses, chest and loot screen (so far verified via the headless sim and the integration test, not end-to-end in the browser).
4. gzip static files / code-split Babylon to cut first load.
