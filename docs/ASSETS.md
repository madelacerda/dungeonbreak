# Asset manifest

Every third-party file in `assets/` is listed here. All of it is free to use; nothing was purchased.
`pnpm assets` rebuilds `assets/` from the original sources below (pinned commits / URLs) into `.asset-cache/`;
the processed results are committed so a fresh clone runs without network access.

Downloads are treated as data only: the pipeline reads glTF/OGG/SVG files and never executes anything from them.

## 3D models — KayKit by Kay Lousberg (CC0 1.0)

| Pack | Source (pinned) | Used files | Local path | Modifications |
|---|---|---|---|---|
| KayKit Character Pack: Adventurers 1.0 | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 @ `672074b7` | `Knight.glb`, `Mage.glb`, `Rogue_Hooded.glb` | `assets/models/` | Animations trimmed to the 27 clips the game uses, keyframes resampled, unused data pruned (gltf-transform). Mage is tinted gold (Dawnkeeper) or ember (Emberweaver) at runtime; per-hero props are toggled on/off. |
| KayKit Character Pack: Skeletons 1.0 | https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 @ `15b62b9b` | `Skeleton_Minion/Rogue/Mage/Warrior.glb`, weapons `Skeleton_Blade/Staff/Crossbow/Axe/Shield_Large_A` | `assets/models/` | Animations trimmed to 25 clips; weapon `.gltf` repacked as `.glb`. Runtime tints and scale per enemy type; bosses get an emissive tint. |
| KayKit Dungeon Remastered 1.0 | https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 @ `b0ca9bd9` | 35 modular pieces (floors, walls, pillars, torches, banners, barrels, crates, chest, rubble…) | `assets/models/dungeon/` | Copied unchanged; placed with thin instances by `apps/client/src/game/level.ts`. |

License: CC0 1.0 Universal (each repository's `License.txt`). Attribution not required; credited anyway: **Kay Lousberg — www.kaylousberg.com**.

## Icons — game-icons.net (CC BY 3.0)

Source: https://github.com/game-icons/icons @ `82d94881` · License: https://creativecommons.org/licenses/by/3.0/
Local path: `assets/icons/*.svg` (46 icons; `assets/icons/credits.json` maps each icon to its author).
Modifications: black background square removed and fill set to black so the icon works as a CSS mask (recoloured in the UI).

**Attribution (required):** icons by **Lorc** (34), **Delapouite** (9), **Skoll** (1) and **sbed** (1), from https://game-icons.net, licensed CC BY 3.0.
The credit is also shown in the game's Settings screen footer and in the README.

## Sound effects

| Pack | Author | Source | License | Used for |
|---|---|---|---|---|
| 80 CC0 RPG SFX | rubberduck | https://opengameart.org/sites/default/files/80-CC0-RPG-SFX_0.zip (OpenGameArt entry “80 CC0 RPG SFX”) | CC0 | hits, spells, fire, creatures, coins, gems, chains |
| Kenney audio (RPG, UI, Jingles packs) | Kenney (www.kenney.nl) | Original: https://kenney.nl/assets — fetched from the CC0 mirror https://github.com/ismetcabbar9-oss/kenney-audio-assets @ `b7729283` because kenney.nl was blocked by the corporate network filter | CC0 | knife slice, cloth, chop, door, UI clicks, victory/defeat jingles, footstep |

Local path: `assets/audio/<id>.mp3`. Modifications: converted OGG → MP3 (ffmpeg, 96 kbps mono), gain adjusted per sound. The id → source file map is `SFX` in `scripts/prepare-assets.ts`.

## Music (OpenGameArt)

| Local file | Title | Author | Source (file URL, as downloaded) | License |
|---|---|---|---|---|
| `music_menu.mp3` | Dungeon Ambience (`dungeon002.ogg`) | yd (creomoto) | https://opengameart.org/sites/default/files/dungeon002.ogg | CC0 |
| `music_ambient.mp3` | Dark Cavern Ambient (`dark_cavern_ambient_002.ogg`) | Paul Wortmann | https://opengameart.org/sites/default/files/dark_cavern_ambient_002.ogg | CC0 |
| `music_boss.mp3` | Evil Temple (`evil_temple.ogg`) | haeldb (submitted by qubodup) | https://opengameart.org/sites/default/files/evil_temple.ogg | CC0 / OGA-BY 3.0 (dual; we use it under CC0 and credit anyway) |

Modifications: converted to MP3 112 kbps, −3 dB.

## Font

| File | Name | Author | Source | License |
|---|---|---|---|---|
| `assets/fonts/Cinzel.ttf` | Cinzel (variable) | Natanael Gama | https://github.com/google/fonts/tree/main/ofl/cinzel @ `97b86ff6` | SIL Open Font License 1.1 (`assets/fonts/OFL-Cinzel.txt`) |

Unmodified. (Downloaded once by hand; not part of `pnpm assets`.)

## Original work

Everything else — the dungeon layout, names (Dungeonbreak, The Hollow Keep, heroes, enemies, abilities, items), UI, shaders/particles
(procedurally generated textures in `apps/client/src/game/fx.ts`) and code — was written for this project.
No characters, maps, textures, sounds or names from Fellowship, World of Warcraft or any other game were used.
