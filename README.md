# Dungeonbreak

A browser-based cooperative dungeon RPG for 1–4 coworkers on the office network. Pick a tank, healer or damage hero,
clear **The Hollow Keep** (7 packs, 2 bosses) before the timer runs out, collect loot, and push to higher difficulty levels.
One person hosts it on their machine; everybody else just opens a URL. No installs, accounts or paid services.

![Gameplay](docs/screenshot.png)

## Quick start (host)

Requirements on the host machine only: **Node.js ≥ 22.13** (24 recommended) and **pnpm** (`corepack enable` installs it).

```bash
pnpm install
```

```bash
pnpm host
```

`pnpm host` builds the client and serves client + game server on port **3000**. The console prints the LAN addresses, e.g.

```
  Dungeonbreak server — tick 20 Hz, db data/dungeonbreak.sqlite
  Share one of these with your party:
    http://192.168.1.100:3000
```

Share that URL. Players need only Chrome, Edge, Firefox or Safari (Windows or macOS). If teammates cannot connect, allow
Node.js through the host's firewall (Windows asks the first time; on macOS accept the “incoming connections” prompt).

Other ports: `PORT=4000 pnpm host`. Docker (optional): `docker compose up --build`.

### Development

```bash
pnpm dev
```

Runs the Colyseus server (port 2567, auto-reload) and the Vite client (port 3000, hot reload; it proxies `/api` and the WebSocket to the server).
Use `CLIENT_PORT=3100 pnpm dev` if 3000 is busy.

| Command | What it does |
|---|---|
| `pnpm test` | Unit + integration tests (Vitest): map/collision, combat rules, headless full-dungeon run with 4 bots, real Colyseus room with 2 clients, persistence across restart |
| `pnpm test:e2e` | Playwright: 4 real browser contexts form a party by code, start, move, get a server-side rejection and reconnect after reload (uses your installed Chrome; `E2E_CHANNEL= pnpm test:e2e` for Playwright's Chromium) |
| `pnpm test:e2e:full` | Playwright, ~15 min: one browser plays a whole run with three companions (both bosses, chest, loot saved to the profile, second run from the lobby) |
| `pnpm typecheck` | TypeScript across all packages |
| `pnpm assets` | Re-download and re-process all third-party assets (needs git + ffmpeg); results are already committed |
| `npx tsx apps/server/src/sim/headless.ts 0 1` | Simulate a whole run with 4 bots (level, seed) and print a balance report |

## How to play

1. **Create party** → share the 4-letter code. Others type it and **Join**. Or **Solo practice** with three bot companions.
2. Pick a hero, press **Ready**. The host picks the difficulty (unlock higher levels by finishing in time) and can fill empty roles with bots.
3. **Enter the Keep.** Clear the packs, kill the **Hollow Warden** and the **Ashbound Sorcerer**, then open the treasure chest (F).

| Input | Action |
|---|---|
| W A S D / arrows | Move relative to the camera; your hero faces where it walks and turns toward what it attacks |
| Drag with left mouse | Turn the camera around your hero |
| Drag with right mouse | Turn the camera and steer: your hero faces where the camera looks (strafe with A/D) |
| Both mouse buttons | Run forward |
| Left click | Target enemy / ally |
| (aiming) | Heals go to the party frame under the mouse, else your ally target, else an ally under the cursor, else yourself. Ground spells land on your target (Meteor and Burning Ground on the enemy, Radiant Circle on the ally), else at the cursor if it points at ground within range, else on you |
| Tab | Cycle nearest enemies |
| F1–F4 | Target party member (or hover a party frame: heals go to the hovered ally) |
| 1 – 5 | Abilities |
| Q | Interrupt / utility |
| E | Defensive / mobility |
| Space | Dodge roll |
| F | Interact (chest) / revive a dead ally out of combat |
| R | Release spirit (return to checkpoint) when dead |
| Esc | Clear target / menu & settings (key rebinding, volume, quality) |
| Z | Companions: attack my target |
| X | Companions: come to me |
| C | Companions: cycle Follow me → Lead → Wait |
| L / F8 / wheel | Combat log / debug overlay (FPS, ping, prediction) / zoom |

### Heroes

| Hero | Role | Kit |
|---|---|---|
| **Iron Vanguard** | Tank (Rage) | Shield Strike, Cleave, Ground Slam, Challenge (taunt), Shield Bash (interrupt), Shield Wall |
| **Dawnkeeper** | Healer (Mana) | Mend, Greater Mend, Radiant Circle, Divine Barrier, Smite, Purify (dispel), Dawn's Return (battle res) |
| **Emberweaver** | Ranged DPS (Mana) | Firebolt, Flame Burst, Meteor, Burning Ground, Counterspell, Blink |
| **Shadowblade** | Melee DPS (Energy) | Quick Strike, Blade Flurry, Poisoned Blade, Shadowstep, Kick, Evasion |

### Playing solo

**Solo practice** fills the other three roles with companion bots (a tank and a healer if you are not one, then the damage heroes you are not playing). They:
- follow you and attack what you attack; the tank taunts anything hitting you, the healer keeps you up first and battle-resurrects you;
- interrupt casts, dodge telegraphs and step out of fire (the tank drags enemies out of it);
- talk in speech bubbles (“Interrupted Ash Bolt!”, “I've got it!”, “Low on mana!”);
- wear gear matching your average item level, so they keep up as you push higher levels;
- take orders from the **Companions** panel under the party frames, or with Z / X / C. **Lead** makes the tank walk the route and pull the next pack, waiting for you — handy when you play the healer.

Tips: watch enemy cast bars — orange bars can be interrupted. Red circles and cones on the floor are about to hurt. Each death costs 5 seconds.

## Architecture

```
apps/client      Babylon.js + Vite, vanilla TypeScript DOM UI
apps/server      Colyseus 0.18 room + express API + node:sqlite
packages/shared  Game data (heroes, abilities, enemies, dungeon, items), map/collision, network schema & protocol
assets           Processed CC0/CC-BY assets (see docs/ASSETS.md)
tests            unit / integration (Vitest), e2e (Playwright)
```

- **Authoritative server** at 20 Hz (`TICK_RATE`): movement, damage, healing, cooldowns, threat, AI, loot are all decided server-side; clients send intents (`input`, `cast`, `target`, `interact`), which are validated and rate-limited.
- **Client prediction + reconciliation** for your own movement (same collision code as the server), **snapshot interpolation** (100 ms) for everything else.
- **Reconnection**: refresh or drop and you have 60 s to come back into the same seat; if you leave, a bot takes over your hero mid-run.
- **Bots** use the same intent API as players, so solo practice and partial parties work.

More in [docs/DECISIONS.md](docs/DECISIONS.md). Status and limitations: [docs/PROGRESS.md](docs/PROGRESS.md), [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md).

## Credits

3D art: **Kay Lousberg** (KayKit, CC0). Icons: **Lorc, Delapouite, Skoll, sbed** — game-icons.net (CC BY 3.0).
Audio: **Kenney**, **rubberduck**, **yd**, **Paul Wortmann**, **haeldb** (CC0, OpenGameArt). Font: Cinzel by **Natanael Gama** (OFL 1.1).
Full manifest with sources and licenses: [docs/ASSETS.md](docs/ASSETS.md). Dungeonbreak itself is an original game; it is inspired by,
but contains nothing from, Fellowship or World of Warcraft.
