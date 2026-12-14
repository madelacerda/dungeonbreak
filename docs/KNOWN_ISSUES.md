# Known issues and limitations

- **Movement does not feel smooth** (first playtest, 2026-12-14). Causes found in code, not yet measured: the local player's predicted position advances in 1/20 s steps and is drawn without interpolating between them; the run/idle animation is chosen from that stepped per-frame velocity, so it flickers and restarts; facing snaps instantly to the mouse; no acceleration; abilities wait for the server before starting. Plan: roadmap stage 1 (https://claude.ai/artifact/SDzmjvkmeVTxrThr4cisBM).
- **Performance only measured on one machine** (Apple M5, Chrome, medium quality): steady 60 FPS with 4 heroes and a pack on screen. Not yet measured on a typical Windows office laptop; use Settings → Graphics quality → Low there (no shadows/particles, 0.75× resolution). Quality changes apply after a page reload.
- **Client bundle is ~8 MB** (Babylon.js imported from the package root, not tree-shaken) and the server does not gzip. Fine on a LAN (first load ~1–2 s), slow over VPN.
- **Bots alone are strong**: four bots clear Normal in ~7.5 min with no deaths and +6 without deaths when geared to the previous level. Solo should feel like playing with a good group; if it feels too easy, push the level. Bots do not yet pre-position for frontal cones (they react when the telegraph appears) and ignore line of sight tricks.
- **Balance is first-pass**, tuned with the headless simulator at Normal. Levels above +5 have not been playtested by humans.
- **No late join**: once a run starts, the room is locked. Players who drop have 60 s to reconnect (refresh works); someone who leaves is replaced by a bot.
- **Docker**: the server prints the container's internal IP as the LAN URL; share the host machine's IP instead (`http://<host-ip>:3000`).
- **Single dungeon** (The Hollow Keep); no legendary items or seasons yet.
- **Abilities are not predicted** client-side: casts start when the server confirms (~1 tick on a LAN).
- **Firewall**: on Windows hosts, allow Node.js on private networks when prompted or teammates cannot connect.
- **Audio** starts after the first click/key press (browser autoplay rules).
