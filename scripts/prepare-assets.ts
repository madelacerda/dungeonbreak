/**
 * Reproducible asset pipeline. Downloads every third-party asset from its original source
 * (pinned commits / URLs listed in docs/ASSETS.md), trims what the game does not use and
 * writes the results into ./assets (served as the client's public directory).
 *
 *   pnpm assets            # download into .asset-cache (first run) and rebuild ./assets
 *
 * Requires git and ffmpeg on PATH. Downloads are data only: nothing from them is executed.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup, resample } from '@gltf-transform/functions';
import { ABILITIES, AURAS, HEROES, ITEM_ICONS, MODIFIERS } from '@dungeonbreak/shared';

const root = resolve(import.meta.dirname, '..');
const cache = join(root, '.asset-cache');
const out = join(root, 'assets');

const KAYKIT = {
  adventurers: ['KayKit-Character-Pack-Adventures-1.0', '672074b73ba276876a19e8816ecdc5241817ab47', 'kaykit_character_pack_adventures'],
  skeletons: ['KayKit-Character-Pack-Skeletons-1.0', '15b62b9bad122f72926c10fb14d622c73819fa54', 'kaykit_character_pack_skeletons'],
  dungeon: ['KayKit-Dungeon-Remastered-1.0', 'b0ca9bd96a8072ab36a3a5464f00ed1e06a16d07', 'kaykit_dungeon_remastered'],
} as const;
const KENNEY_MIRROR = ['https://github.com/ismetcabbar9-oss/kenney-audio-assets.git', 'b7729283e47d38f203d85560cfda5b2c1fd6fc7e'];
const GAME_ICONS = ['https://github.com/game-icons/icons.git', '82d948812bfe3f269ef8f731dcdb07b08160edc4'];
const OGA = {
  sfx: 'https://opengameart.org/sites/default/files/80-CC0-RPG-SFX_0.zip',
  music: {
    'dungeon002.ogg': 'https://opengameart.org/sites/default/files/dungeon002.ogg',
    'dark_cavern_ambient_002.ogg': 'https://opengameart.org/sites/default/files/dark_cavern_ambient_002.ogg',
    'evil_temple.ogg': 'https://opengameart.org/sites/default/files/evil_temple.ogg',
  },
};

const run = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString();

function sparse(url: string, commit: string, dir: string, paths: string[]) {
  if (existsSync(dir)) return;
  run('git', ['clone', '-q', '--filter=blob:none', '--no-checkout', '--sparse', url, dir]);
  run('git', ['sparse-checkout', 'set', '--no-cone', ...paths], dir);
  run('git', ['checkout', '-q', commit], dir);
}

function download() {
  mkdirSync(cache, { recursive: true });
  for (const [repo, commit] of Object.values(KAYKIT)) {
    sparse(`https://github.com/KayKit-Game-Assets/${repo}.git`, commit, join(cache, repo), ['/LICENSE.txt', '/addons/*/Characters/gltf/*', '/addons/*/Assets/gltf/*']);
  }
  sparse(KENNEY_MIRROR[0], KENNEY_MIRROR[1], join(cache, 'kenney'), ['/LICENSE.md', '/Audio (295 files)/RPG sounds (50 sounds)/*', '/Audio (295 files)/UI sounds (50 sounds)/*', '/Audio (295 files)/Jingle sounds (85 sounds)/jingles_HIT/*']);
  sparse(GAME_ICONS[0], GAME_ICONS[1], join(cache, 'game-icons'), ['/license.txt', '/lorc/*', '/delapouite/*', '/skoll/*', '/sbed/*']);
  const oga = join(cache, 'oga');
  if (!existsSync(oga)) {
    mkdirSync(join(oga, 'sfx'), { recursive: true });
    run('curl', ['-sSL', '-o', join(oga, 'sfx.zip'), OGA.sfx]);
    run('unzip', ['-q', '-o', join(oga, 'sfx.zip'), '-d', join(oga, 'sfx')]);
    for (const [f, url] of Object.entries(OGA.music)) run('curl', ['-sSL', '-o', join(oga, f), url]);
  }
}

// ------------------------------------------------------------------ models
const HERO_ANIMS = ['Idle', 'Running_A', 'Walking_Backwards', 'Running_Strafe_Left', 'Running_Strafe_Right', '1H_Melee_Attack_Chop',
  '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Stab', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Spin', 'Block', 'Block_Attack', 'Blocking',
  'Cheer', 'Death_A', 'Death_A_Pose', 'Dodge_Forward', 'Dualwield_Melee_Attack_Stab', 'Dualwield_Melee_Attack_Slice', 'Hit_A', 'Interact',
  'Spellcast_Long', 'Spellcast_Raise', 'Spellcast_Shoot', 'Spellcasting', 'Unarmed_Melee_Attack_Kick', 'Lie_StandUp'];
const ENEMY_ANIMS = ['Idle', 'Idle_Combat', 'Running_A', 'Walking_A', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '2H_Melee_Attack_Chop',
  '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spin', '1H_Ranged_Shoot', '1H_Ranged_Aiming', 'Spellcast_Shoot', 'Spellcasting', 'Spellcast_Summon',
  'Spellcast_Long', 'Spellcast_Raise', 'Hit_A', 'Death_A', 'Death_A_Pose', 'Death_C_Skeletons', 'Death_C_Pose', 'Spawn_Ground_Skeletons', 'Taunt',
  'Skeletons_Awaken_Standing', 'Block'];

const DUNGEON_PIECES = ['floor_tile_large', 'floor_tile_large_rocks', 'floor_tile_small_broken_A', 'floor_tile_big_grate', 'wall', 'wall_broken', 'wall_cracked',
  'wall_corner', 'wall_arched', 'pillar', 'pillar_decorated', 'column', 'torch_mounted', 'torch_lit', 'banner_patternA_red', 'banner_shield_red',
  'banner_triple_red', 'barrel_large', 'barrel_small_stack', 'box_stacked', 'crates_stacked', 'keg_decorated', 'table_long_broken', 'table_medium_decorated_A',
  'candle_triple', 'rubble_large', 'rubble_half', 'sword_shield_broken', 'shelves', 'trunk_large_A', 'coin_stack_large', 'floor_tile_grate',
  'chest_gold', 'chest', 'bed_floor', 'stairs'];

async function models() {
  const io = new NodeIO();
  const dst = join(out, 'models');
  mkdirSync(dst, { recursive: true });
  const charDir = (k: keyof typeof KAYKIT) => join(cache, KAYKIT[k][0], 'addons', KAYKIT[k][2], 'Characters', 'gltf');
  const assetDir = (k: keyof typeof KAYKIT) => join(cache, KAYKIT[k][0], 'addons', KAYKIT[k][2], 'Assets', 'gltf');
  const trim = async (src: string, file: string, keep: string[]) => {
    const doc = await io.read(src);
    for (const a of doc.getRoot().listAnimations()) if (!keep.includes(a.getName())) a.dispose();
    await doc.transform(resample({ tolerance: 1e-3 }), dedup(), prune());
    await io.write(join(dst, file), doc);
  };
  for (const m of ['Knight', 'Mage', 'Rogue_Hooded']) await trim(join(charDir('adventurers'), `${m}.glb`), `${m}.glb`, HERO_ANIMS);
  for (const m of ['Skeleton_Minion', 'Skeleton_Rogue', 'Skeleton_Mage', 'Skeleton_Warrior']) await trim(join(charDir('skeletons'), `${m}.glb`), `${m}.glb`, ENEMY_ANIMS);
  for (const w of ['Skeleton_Blade', 'Skeleton_Staff', 'Skeleton_Crossbow', 'Skeleton_Axe', 'Skeleton_Shield_Large_A']) {
    const doc = await io.read(join(assetDir('skeletons'), `${w}.gltf`));
    await io.write(join(dst, `${w}.glb`), doc);
  }
  const dd = join(dst, 'dungeon');
  mkdirSync(dd, { recursive: true });
  const files = readdirSync(assetDir('dungeon'));
  for (const p of DUNGEON_PIECES) {
    const f = files.find((x) => x === `${p}.gltf.glb` || x === `${p}.glb`);
    if (!f) { console.warn(`  (skip) dungeon piece not found: ${p}`); continue; }
    copyFileSync(join(assetDir('dungeon'), f), join(dd, `${p}.glb`));
  }
}

// ------------------------------------------------------------------ audio
/** game sound id → [source file, gain dB] */
const SFX: Record<string, [string, number]> = {
  hit_heavy: ['oga/sfx/metal_02.ogg', 0], swing: ['oga/sfx/blade_01.ogg', 0], slam: ['oga/sfx/stones_02.ogg', 0], shout: ['oga/sfx/creature_roar_02.ogg', -4],
  bash: ['oga/sfx/metal_01.ogg', 0], shield: ['oga/sfx/metal_03.ogg', -3], heal: ['oga/sfx/spell_01.ogg', -2], heal_big: ['oga/sfx/spell_02.ogg', -1],
  holy: ['oga/sfx/spell_01.ogg', -4], fire_cast: ['oga/sfx/spell_fire_02.ogg', -2], fire_burst: ['oga/sfx/spell_fire_05.ogg', -1], fire_impact: ['oga/sfx/spell_fire_07.ogg', 0],
  counter: ['oga/sfx/spell_fire_01.ogg', -2], blink: ['oga/sfx/misc_02.ogg', -2], stab: ['kenney/Audio (295 files)/RPG sounds (50 sounds)/knifeSlice.ogg', 0],
  roll: ['kenney/Audio (295 files)/RPG sounds (50 sounds)/cloth3.ogg', 0], volley: ['oga/sfx/wood_02.ogg', 0], dark_heal: ['oga/sfx/creature_misc_03.ogg', -2],
  quake: ['oga/sfx/stones_04.ogg', 0], roar: ['oga/sfx/creature_roar_01.ogg', 0], summon: ['oga/sfx/creature_monster_02.ogg', -2], pyro: ['oga/sfx/spell_fire_06.ogg', 0],
  hit: ['kenney/Audio (295 files)/RPG sounds (50 sounds)/chop.ogg', -2], enemy_death: ['oga/sfx/creature_die_01.ogg', -3], player_hurt: ['oga/sfx/creature_hurt_01.ogg', -6],
  loot: ['oga/sfx/item_coins_02.ogg', 0], chest: ['kenney/Audio (295 files)/RPG sounds (50 sounds)/doorOpen_1.ogg', 0], gem: ['oga/sfx/item_gem_01.ogg', 0],
  ui_click: ['kenney/Audio (295 files)/UI sounds (50 sounds)/click3.ogg', -4], ui_hover: ['kenney/Audio (295 files)/UI sounds (50 sounds)/rollover2.ogg', -10],
  ui_error: ['kenney/Audio (295 files)/UI sounds (50 sounds)/switch21.ogg', -6], interrupt: ['oga/sfx/chain_02.ogg', 0], death: ['oga/sfx/creature_die_01.ogg', -1],
  victory: ['kenney/Audio (295 files)/Jingle sounds (85 sounds)/jingles_HIT/jingles_HIT14.ogg', 0], defeat: ['kenney/Audio (295 files)/Jingle sounds (85 sounds)/jingles_HIT/jingles_HIT05.ogg', 0],
  footstep: ['kenney/Audio (295 files)/RPG sounds (50 sounds)/footstep04.ogg', -10], boss_warn: ['oga/sfx/creature_roar_03.ogg', 0],
};
const MUSIC: Record<string, string> = { ambient: 'oga/dark_cavern_ambient_002.ogg', menu: 'oga/dungeon002.ogg', boss: 'oga/evil_temple.ogg' };

function audio() {
  const dst = join(out, 'audio');
  mkdirSync(dst, { recursive: true });
  const conv = (src: string, file: string, gain: number, kbps: number) =>
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(cache, src), '-af', `volume=${gain}dB`, '-ac', kbps > 100 ? '2' : '1', '-b:a', `${kbps}k`, join(dst, file)]);
  for (const [id, [src, gain]] of Object.entries(SFX)) conv(src, `${id}.mp3`, gain, 96);
  for (const [id, src] of Object.entries(MUSIC)) conv(src, `music_${id}.mp3`, -3, 112);
}

// ------------------------------------------------------------------ icons
function icons() {
  const dst = join(out, 'icons');
  mkdirSync(dst, { recursive: true });
  const names = new Set<string>([
    ...Object.values(ABILITIES).map((a) => a.icon), ...Object.values(AURAS).map((a) => a.icon), ...Object.values(HEROES).map((h) => h.icon),
    ...Object.values(ITEM_ICONS), ...MODIFIERS.map((m) => m.icon), 'skull-crossed-bones', 'open-treasure-chest', 'hourglass', 'tombstone', 'crossed-swords', 'backpack',
  ]);
  const dirs = ['lorc', 'delapouite', 'skoll', 'sbed'];
  const credits: Record<string, string> = {};
  for (const n of names) {
    const dir = dirs.find((d) => existsSync(join(cache, 'game-icons', d, `${n}.svg`)));
    if (!dir) { console.warn(`  (missing icon) ${n}`); continue; }
    // drop the black background square so the glyph can be used as a CSS mask
    const svg = readFileSync(join(cache, 'game-icons', dir, `${n}.svg`), 'utf8').replace(/<path d="M0 0h512v512H0z"\s*\/>/, '').replace(/fill="#fff"/g, 'fill="#000"');
    writeFileSync(join(dst, `${n}.svg`), svg);
    credits[n] = dir;
  }
  writeFileSync(join(dst, 'credits.json'), JSON.stringify(credits, null, 1));
}

download();
console.log('assets: models');
await models();
console.log('assets: audio');
audio();
console.log('assets: icons');
icons();
console.log(`assets written to ${out}`);
