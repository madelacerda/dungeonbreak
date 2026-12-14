# Research notes (time-boxed)

Goal: learn what makes short co-op dungeon runs fun, then design an **original** game that captures the feel
without copying any names, maps, characters, art or sounds.

## Reference games

**Fellowship** (Chief Rebel, published by Arc Games; Steam early access 16 Oct 2025) — a “multiplayer online dungeon adventure”:
4-player groups with MOBA-like hero kits built around classic roles, short dungeon runs that scale endlessly in difficulty,
run modifiers (“curses”) and seasonal ladders. Takeaways: small, readable kits (a handful of buttons per hero), every role
has a job each pull, and replayability comes from scaling + modifiers rather than new content.

**World of Warcraft — Mythic+** — the template for timed, scaling 5-player dungeons:
- A keystone level scales enemy health and damage per level (Blizzard's TWW Season 2 numbers: +7 % per level up to 10, +10 % beyond).
- A countdown timer; finishing in time upgrades the key, finishing late still completes the dungeon.
- Deaths add a time penalty (5 s, 15 s at high levels).
- Affixes/modifiers unlock at fixed levels (historically 4 / 7 / 10) and change how pulls are played.
- Core skills tested: interrupting dangerous casts, avoiding ground effects, the tank holding threat, the healer triaging, routing.

## Design takeaways for Dungeonbreak

| Pattern | How we use it |
|---|---|
| Roles with clear jobs | Tank (threat, taunt, mitigation), healer (single/AoE heals, absorb, dispel, battle res), two DPS (ranged caster / melee). |
| Interrupts matter | Every caster enemy has an interruptible cast with a highlighted cast bar; bosses have empowered interruptible casts. Every hero has an interrupt or stun on Q. |
| Readable danger | Ground telegraphs fill up before they resolve; persistent fire zones; frontal cones on bosses. |
| Scaling + timer | Levels +1…+20: enemy HP ×1.10^L, damage ×1.08^L; 16-minute timer; 5 s per death; modifiers at +2 / +4 / +6. Unlock next level by timing the current one. |
| Short sessions | One dungeon, ~12–15 min at Normal with a competent group; 7 trash packs and 2 bosses. |
| Low friction | Join by 4-letter code in a browser on the office LAN; bots fill missing roles so 1–3 players can still play. |
| Rewards | 1 item per run (2 if timed), item level grows with key level; armory with comparison tooltips. |

## Tech research summary

- **Babylon.js 9** (rendering, glTF, animation blending, thin instances, particle systems) — mature, TypeScript-first, no build plugins required.
- **Colyseus 0.18** — authoritative room server with delta-encoded schema state, reconnection tokens, message rate limits; the `colyseus` meta package pulls a native uWebSockets git dependency, so we depend on `@colyseus/core` + `@colyseus/ws-transport` directly.
- **node:sqlite** (built into Node ≥ 22.13) — persistence with no native module to compile on Windows/macOS.
- **Free assets**: KayKit (CC0) has matching low-poly characters + skeleton enemies + modular dungeon with animations — the only free set found that covers heroes, enemies and environment in one consistent style. Kenney/OpenGameArt for CC0 audio; game-icons.net (CC BY 3.0) for ability icons.

## Sources

- PC Gamer, PCGamesN, Massively Overpowered and Destructoid coverage of Fellowship's early-access launch (Oct 2025).
- Fellowship Steam page: https://store.steampowered.com/app/2352620
- Warcraft Wiki, “Mythic+” pages: https://warcraft.wiki.gg/wiki/Mythic%2B
- Blizzard, TWW Season 2 Mythic+ changes: https://worldofwarcraft.blizzard.com/news/24174877
- Colyseus docs: https://docs.colyseus.io · Babylon.js docs: https://doc.babylonjs.com
- KayKit: https://kaylousberg.com/game-assets · game-icons: https://game-icons.net · OpenGameArt: https://opengameart.org
