# First four-human LAN playtest — checklist

Goal: one full Normal run of The Hollow Keep with four people on the office network, both bosses, the
chest and the loot screen, and a second run started from the same lobby. Budget 45 minutes: 10 setup,
20 for the run, 15 for notes.

Pass (the stage 2 gate): the run is completed with no restart, no one is stuck, frozen or kicked, and
every player can say what killed them each time they died.

## 1. Before people arrive (host, 10 min)

- [ ] Host machine plugged in, sleep disabled, on wired Ethernet if possible.
- [ ] `git pull`, then `pnpm install` and `pnpm host`. Note the commit: `git log -1 --oneline`.
- [ ] The console prints the LAN address, e.g. `http://10.10.13.134:3000`. Open it from a second machine **before** the session.
- [ ] Windows host: allow Node.js on *private* networks when the firewall asks. macOS: accept incoming connections.
- [ ] `curl http://<host-ip>:3000/api/health` from another machine answers `{"ok":true}`.
- [ ] Decide who plays what: one tank (Iron Vanguard), one healer (Dawnkeeper), two damage (Emberweaver, Shadowblade).
- [ ] Everyone uses Chrome or Edge. On a Windows office laptop set **Settings → Graphics quality → Low** and reload.
- [ ] Everyone turns on the debug overlay (**F8**) for the session: it shows FPS, ping, pending inputs and corrections.

## 2. Joining (5 min)

- [ ] Host: **Create party**, read the 4-letter code aloud. Others: type it, **Join**.
- [ ] Everyone sees four names in the lobby; heroes are the planned ones.
- [ ] One player opens the game in a second tab and tries to join again: it must be refused with "already in this party".
- [ ] Everyone presses **Ready**; the host presses **Enter the Keep**.

## 3. During the run — what each player records

Write down at three moments: first pack, Hollow Warden, Ashbound Sorcerer.

| Measure | Where to read it | Good | Investigate |
|---|---|---|---|
| FPS while fighting | F8 overlay | ≥ 50 | < 30 |
| Ping | F8 overlay | < 20 ms on LAN | > 60 ms or spikes |
| Corrections | F8 overlay, should barely move | +0–2 per minute | climbing steadily (rubber-banding) |
| Pending inputs | F8 overlay | 0–3 | > 8 (the server is behind) |

Also note, with the time on the run timer:

- [ ] Any moment someone "teleports", slides or snaps back.
- [ ] A cast that started and then vanished, or a hit that looked like it landed but did no damage.
- [ ] Any death: what killed you, and did you see it coming (red telegraph, boss warning)?
- [ ] Tank: did you notice when an enemy was hitting someone else?
- [ ] Healer: did a heal ever go to the wrong person, or a Radiant Circle land in the wrong place?
- [ ] Anything you did not understand without asking (controls, camera, what to do next).

**Expected hard spot: the Ashbound Sorcerer.** In automated runs a low-damage party wipes here
repeatedly: his fire pools stack up the longer the fight lasts, and at 60% health he shields himself
while three Ember Acolytes cast *Feed the Flame*, which makes him stronger for good unless interrupted (Q).
Before the fight, say it aloud: drop pools at the edges, kill the acolytes, interrupt Feed the Flame. Count the attempts and deaths here separately.

## 4. Deliberate interruptions (do each once, mid-run, outside boss fights)

- [ ] **Reload**: one damage player presses F5. They must come back in the same seat, same hero, within ~10 s, not as a bot.
- [ ] **Network blip**: one player turns Wi-Fi off for 10 s, then on. Same expectation. (While away the hero stands still; that is known.)
- [ ] **Leave for good**: after the first boss, one player clicks Leave. A companion bot must take over their hero ("(bot)" after the name) and the run continues.
  The leaver can rejoin only after the run (the room is locked while running).
- [ ] **Interrupt check**: someone uses their interrupt (Q) on a casting enemy; the cast bar must stop for everyone.

## 5. Finish and replay

- [ ] Both bosses down, the chest opens (F next to it), every human gets the results screen with loot.
- [ ] Armory: each player's new item is there and equipped if it was better.
- [ ] Host: **Back to lobby**, everyone **Ready**, **Enter the Keep**: a fresh dungeon starts. Then stop.

## 6. Right after (15 min, while it is fresh)

Each player answers in one line:

1. The one moment that felt best.
2. The one moment that felt worst or unfair.
3. Did combat feel responsive? (yes / mostly / no, and when not)
4. Did you always know where to go and what to do next?
5. Would you play another run tomorrow at lunch?

Host collects: commit, run time, deaths, the FPS/ping table above, the interruption results, and the
answers. File each problem as one line in `docs/KNOWN_ISSUES.md` or the roadmap backlog.

## What is automated already (so the session can focus on people)

- `pnpm test`: rules, bots, persistence, multiplayer room, profile hardening (unit + integration).
- `pnpm test:e2e`: four browsers form a party, start, see each other move, reload and resume.
- `pnpm test:e2e:full`: one browser plays a full solo run with companions (both bosses, chest, loot, replay), about 15 minutes.

None of these measures real Wi-Fi, four GPUs at once, or whether the run is fun. That is this session.
