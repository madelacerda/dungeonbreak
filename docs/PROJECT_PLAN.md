# Project plan

Product: a browser co-op dungeon RPG for 1–4 coworkers on a LAN, 10–20 minute runs (see README).

## Milestones

1. **Foundation** — pnpm monorepo, shared package, Colyseus room with codes, nicknames, hero select, ready check; Babylon client with dungeon, characters, camera, WASD movement with prediction.
2. **Combat** — data-driven abilities/auras/zones; GCD, cooldowns, resources, cast bars, interrupts, threat/taunt, mitigation, healing, absorbs, dispels, death, revive, release; HUD.
3. **Dungeon** — The Hollow Keep: 7 packs (melee/ranged/caster/heavy/support), Hollow Warden (cleave, tankbuster, quake telegraphs, interruptible fury, summons), Ashbound Sorcerer (party damage, fire pools, interruptible bolts, shield phase with adds, inferno final phase), chest, results.
4. **Progression** — difficulty levels with scaling and modifiers, timer and death penalty, loot by quality, armory, SQLite profiles and run history.
5. **Polish** — VFX, audio, music, settings, key rebinding, debug overlay, bots for partial parties.
6. **Release validation** — 4-player browser tests, reconnect, persistence, LAN instructions, Docker.

Status per milestone: `docs/PROGRESS.md`.
