# Known issues and limitations

- **Host transfer after completion**. The browser test simulates a promotion. Verify that a guest can return the party to the lobby after the real host leaves the results screen.
- **Interrupt cooldowns**. A ready cooldown alone cannot confirm that the target is in range or that the server will accept the interrupt.
- **Movement feel, stage 1 done and playtested** (2026-12-14). Measured in Chrome at 60 FPS: the local hero now moves ~0.11 m every frame (was still 2 of 3 frames, then a 0.33 m jump) and the run animation switches once per walk (was 40 times per second). Facing follows movement and turns at 15 rad/s; casts show on the key press; hits recoil. Not done: acceleration (WoW also starts and stops instantly). The camera now orbits WoW-style; with your back to a wall it rises above the wall instead of zooming into your head.
- **Performance only measured on one machine** (Apple M5, Chrome, medium quality): steady 60 FPS with 4 heroes and a pack on screen. Not yet measured on a typical Windows office laptop; use Settings → Graphics quality → Low there (no shadows/particles, 0.75× resolution). Quality changes apply after a page reload.
- **First load is 9.5 MB on the wire** (29 MB uncompressed): `pnpm host` sends brotli copies written at build time. Character models are most of it (the four skeletons repeat one rig and animation set); Babylon.js is still imported from the package root (1.4 MB compressed). Fine on a LAN, slow over VPN. Plain `pnpm dev` (Vite) does not compress.
- **A dropped player's hero stands still** until they reconnect (up to 60 s), and usually dies if it happens mid-pull. After 60 s a companion bot takes the hero over.
- **Threat is shown only on nameplates and the target frame** ("on you", "on Sella"; orange "!" for the tank when an enemy hits someone else). Bosses have no nameplate: target the boss to see who it is on.
- **Bots alone are strong**: four bots clear Normal in ~7.5 min with no deaths and +6 without deaths when geared to the previous level. Solo should feel like playing with a good group; if it feels too easy, push the level. Bots do not yet pre-position for frontal cones (they react when the telegraph appears) and ignore line of sight tricks.
- **Balance is first-pass**, tuned with the headless simulator at Normal. Levels above +5 have not been playtested by humans.
- **No late join**: once a run starts, the room is locked. Players who drop have 60 s to reconnect (refresh works); someone who leaves is replaced by a bot.
- **One seat per profile**: a second tab of the same browser is refused ("already in this party"). Two people on one machine need two browsers (or a private window).
- **Profiles live in the browser**: the profile key is a random id in `localStorage`; clearing site data starts a new profile. No accounts by design.
- **Docker**: the server prints the container's internal IP as the LAN URL; share the host machine's IP instead (`http://<host-ip>:3000`).
- **Single dungeon** (The Hollow Keep); no legendary items or seasons yet.
- **Cast prediction is visual only**: the cast bar and animation start on the key press; the server still decides, and a rejected cast is cancelled on screen.
- **Firewall**: on Windows hosts, allow Node.js on private networks when prompted or teammates cannot connect.
- **Audio** starts after the first click/key press (browser autoplay rules).
