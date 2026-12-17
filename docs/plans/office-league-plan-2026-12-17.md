# Dungeonbreak 0.2 Office League — Party stability plan

**Status**: APPROVED by mdelacerda on 2026-12-17 (rev 2) — isolate simulated guest and close contexts

## What is asked <!-- plan:asked -->

Keep parties together from invitation through rewards and the next run.

- **Included** — Show a synchronized invitation code, recover a completed run after reconnect, and refresh the existing host action when party leadership changes.
- **NOT included** — Persistent result archives, new profile identities, reward changes and new visual layouts.
- **Settled** — Which branch? The user chose feat/dungeonbreak-mvp. Which milestone first? Stability leads the accepted Office League roadmap. Which reward authority? AGENTS.md assigns outcomes to the server.
- **Design** — NONE — design-ux skipped: correct timing of existing screens and controls using their current layouts.
- **Impact** — High. A Colyseus session handler serves existing reward data to a reconnecting party member. No migration. Roll back server and client together.
- **Reviewers** — code-reviewer for lifecycle and proof, security-reviewer for room membership and replay, ux-reviewer for role changes and overlay timing.
- **Order** — No predecessor. After this milestone, design a weekly LAN leaderboard by group and post-run statistics. Measure damage sources and deaths around +11 through +13 before tuning. In parallel, compare HUD readability in combat, test hero silhouettes and asset budgets, and review movement, cast and impact timing on video. These follow-ups need their own designs and validation.

## What gets touched <!-- plan:touched -->

| File | Side | Action | Change | Callers affected |
|---|---|---|---|---|
| `apps/server/src/rooms/DungeonRoom.ts` | back | MODIFY | Cache and replay the last completion for the current room | onChestOpened `apps/server/src/rooms/DungeonRoom.ts:40`, lobby `apps/server/src/rooms/DungeonRoom.ts:56` |
| `tests/integration/room.test.ts` | back | MODIFY | Cover reward replay and expiry | none |
| `apps/client/src/main.ts` | front | MODIFY | Synchronize lobby and recover results on phase changes | onJoined `apps/client/src/main.ts:97`, resume `apps/client/src/main.ts:219` |
| `tests/e2e/party.spec.ts` | front | MODIFY | Wait for code and exercise host handoff | none |

## How and where <!-- plan:how -->

### `apps/server/src/rooms/DungeonRoom.ts`

EXTENDS DungeonRoom.completeRun (`apps/server/src/rooms/DungeonRoom.ts:210`) and RunResults (`packages/shared/src/protocol.ts:59`). Shape convention: none covers it. Add private lastResults: RunResults | null = null. Guard against a second completion outside running. Assign the completed payload immediately before the existing broadcast. Clear on backToLobby and disposal. In onCreate register an empty requestResults message. Reply only to the requesting client with results and the cached payload when the session belongs to a human in this room, the phase is complete and the cache exists. Ignore all other requests. Never take a profile or session id from input. A replay never generates loot, writes a run or triggers a broadcast.

### `apps/client/src/main.ts`

EXTENDS onJoined (`apps/client/src/main.ts:106`), onPhase (`apps/client/src/main.ts:133`) and setOverlay (`apps/client/src/main.ts:38`). Shape convention: none covers it. Reuse resultsScreen (`apps/client/src/ui/screens.ts:179`) which reads current host ownership on construction. Keep current signatures.

Skip the provisional lobby until code matches four uppercase letters and the local player exists. On first complete state without results send requestResults once, and retry after automatic reconnect if still missing. Accept a live broadcast before the complete patch while running. Consume the first payload once per run, refreshing profile and playing victory once. Ignore previous rooms, duplicates and late lobby deliveries. Guard the delayed reveal against room, phase and payload changes. While complete, track hostId and rebuild only an already visible results overlay when ownership changes. Preserve the armory and escape views. Reset cached state on lobby entry and leave. Keep the current host-only server guard.

## Tests <!-- plan:tests -->

- **Existing** — `tests/integration/room.test.ts` covers room membership and movement. Preserve those assertions. UPDATE `tests/e2e/party.spec.ts`: immediate textContent check → retry toHaveText with the four uppercase letter expression before reading the code. Close all four browser contexts in a finally block after the multi-client test. Preserve every gameplay and reconnection assertion.
- **To add** — APPEND `tests/integration/room.test.ts` case “replays one completed run only to its participants”. Use a local in-process room fixture with an in-memory Store and two clients. Drive the public world chest callback during running, reconnect one client and request results twice. Assert identical item ids, a single run and unchanged inventory, no replay to the other client and no reply after lobby return. No production test controls.
- APPEND `tests/e2e/party.spec.ts` case “promoted guest can return to lobby”. In all four diagnostic runs, a live lobby update replaced the simulated completion within 500 ms. After the initial lobby sync, block incoming game WebSocket frames in this simulated guest browser alone. Keep the SDK listeners attached and close the test context in a finally block. Use browser-only simulated room events through the existing development test handle, supplying a completed state without an initial broadcast. Capture the recovery request, provide a valid results payload twice, then change hostId to the local session. Assert one results panel, guest waiting text replaced by one actionable Back to lobby control, and dismissal on lobby state. Exercise delayed reveal after a rapid lobby return and assert no stale overlay.

## Proof of done <!-- plan:proof -->

| # | Criterion | Evidence | How |
|---|---|---|---|
| 1 | A reconnecting participant recovers identical loot without extra writes or cross-client replay. Lobby return expires replay. | test | `tests/integration/room.test.ts → 'replays one completed run only to its participants'` |
| 2 | A promoted guest can return the party to the lobby without stale results. | test | `tests/e2e/party.spec.ts → 'promoted guest can return to lobby'` |
| 3 | Three consecutive four-client parties obtain a valid invitation, start and reconnect. | command | `pnpm exec playwright test party --repeat-each=3` exits 0 with every repetition passing. |
| 4 | The workspace typechecks and existing room, persistence and combat tests pass. | command | `pnpm typecheck && pnpm test` exits 0 with no failures. |

Test audit: required — retries must preserve a single reward grant across reconnects.

## Phases <!-- plan:phases -->

| Phase | Files | Order | Parallel-safe |
|---|---|---|---|
| p1 | `apps/server/src/rooms/DungeonRoom.ts`, `tests/integration/room.test.ts` | 1 | no |
| p2 | `apps/client/src/main.ts`, `tests/e2e/party.spec.ts` | 2 | no |
