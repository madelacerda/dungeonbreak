# Progress

Last updated: 2026-12-17 · branch `feat/dungeonbreak-mvp`

## Office League 0.2

- **Party stability** (`18f2e12`). Wait for a synced invitation code, recover results on reconnect without granting loot twice, and refresh the lobby action when the host changes. 23 Vitest tests and 6 Playwright runs passed on that revision.
- **Tactical HUD and motion**. The HUD shows interrupt cooldowns, low health and hazards. Running cadence tracks movement speed, measured at 1.18× playback at 6.5 m/s. 25 Vitest tests and 3 Playwright tests passed.
- **Combat visuals**. Cool ambient light, warm torches and soft contact shadows frame the fight. Vanguard swings trace gold arcs, Shadowblade strikes cross in violet, Dawnkeeper heals lift a halo and Emberweaver bolts leave a trail of embers.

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

- `pnpm test`: 6 files, 18 tests pass (unit, headless run, Colyseus integration, persistence).
- `pnpm test:e2e`: 4 contexts pass in ~13 s.
- `pnpm typecheck`: clean.
- Browser: menu, lobby, solo run with bots, combat, reconnect after refresh; 60 FPS on M5 at medium quality.
- `pnpm host` on a single port and `docker build` + run both answer `/api/health` and serve the client.

## 2026-12-14 — solo play with companions

- Companion AI rewritten around safe positioning (never choose a spot covered by fire or a telegraph; the tank drags enemies out of fire), assisting the human's target, the tank peeling enemies off humans and the healer favouring humans.
- Orders: focus my target (Z), come to me (X), follow / lead / wait (C) and a Companions panel in the HUD; speech bubbles for interrupts, taunts, battle res, dispels, low mana, danger.
- Companions wear gear at the humans' average item level; bot DPS picks heroes the humans are not playing.
- Headless sim, 4 seeds: Normal went from 23–33 deaths / 12–13 min to 0 deaths / ~7.5 min; +3 from 2 of 4 failures to 4/4 clears; +6 with level-appropriate gear 4/4 clears, no deaths. `tests/unit/bots.test.ts` covers fire avoidance, follow/wait, lead and focus.

## 2026-12-14/17 — pre-playtest audit

Full report: `docs/AUDIT_2026-12-14.md`. Session checklist: `docs/PLAYTEST_CHECKLIST.md`.

- Fixed: input-flood speed hack (movement credit at 20 steps/s); a refused join crashed the whole server; one profile could take two seats; profile ids now 128 random bits and validated; profile API names cleaned.
- Added: `pnpm test:e2e:full` (one browser plays a full run with companions, both bosses, chest, loot, replay); threat feedback on nameplates and target frame; brotli/gzip copies at build time, served by `pnpm host` (30 MB → 9.8 MB).

## Next steps

Roadmap and backlog (stages, gates, one status per item): https://claude.ai/artifact/SDzmjvkmeVTxrThr4cisBM

Stage 1 (movement feel + WoW-style camera) passed the user's playtest on 2026-12-14. Stage 2, "ready to play with the team", in proposed order:

1. E2-1 done: pushed to https://github.com/madelacerda/dungeonbreak (public), branch `feat/dungeonbreak-mvp`. Push with the `madelacerda` GitHub account (gh CLI); the default git credential is a different account without access.
2. E2-2 controls screen (F1) and a hint on the first run.
3. E2-3 done: first load compressed (30 MB → 9.8 MB); Babylon deep imports deliberately not done (see the audit).
4. E2-4 show the host's IP in Docker mode.
5. E2-5 done: `pnpm test:e2e:full`.
6. E2-8 a hero keeps fighting (companion AI) while its player reconnects; E2-9 "what killed me" on death; E2-10 automatic graphics quality. From the audit's top five.
7. E2-6 / E2-7 user: FPS on a Windows office laptop, then a full 4-person run on the LAN (the stage gate), following `docs/PLAYTEST_CHECKLIST.md`.

Later stages (polish, balance, content) are listed in the roadmap backlog.
