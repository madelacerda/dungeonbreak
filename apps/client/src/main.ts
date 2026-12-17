import './style.css';
import type { Announce, CombatEvent, GameState, ProfileDTO, RunResults } from '@dungeonbreak/shared';
import { ENEMIES, HEROES } from '@dungeonbreak/shared';
import { audio } from './audio.ts';
import { Game } from './game/game.ts';
import { net } from './net.ts';
import { fetchProfile, profileId, saveName, savedName } from './profile.ts';
import { saveSettings, settings } from './settings.ts';
import { clear, h, hideTooltip } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { armoryScreen, escScreen, lobbyScreen, menuScreen, resultsScreen } from './ui/screens.ts';

const ui = document.getElementById('ui')!;
const canvas = document.getElementById('game') as HTMLCanvasElement;
const game = new Game(canvas);

type Overlay = 'none' | 'armory' | 'esc' | 'results';
let screen: HTMLElement | null = null;
let overlay: Overlay = 'none';
let overlayEl: HTMLElement | null = null;
let hud: Hud | null = null;
let profile: ProfileDTO | null = null;
let results: RunResults | null = null;
let armoryHero = localStorage.getItem('dungeonbreak.hero') ?? 'vanguard';
let loading: number | null = 0;
let menuError = '';
let lobbyKey = '';
let lastPhase = '';
let resultsHost = '';

function show(el: HTMLElement | null) {
  hideTooltip();
  screen?.remove();
  screen = el;
  if (el) ui.append(el);
  syncBlocked();
}

function setOverlay(kind: Overlay) {
  hideTooltip();
  overlayEl?.remove();
  overlayEl = null;
  overlay = kind;
  if (kind === 'armory' && profile) overlayEl = armoryScreen(profile, armoryHero, {
    close: () => setOverlay(results && net.room?.state.phase === 'complete' ? 'results' : 'none'),
    update: (p) => { profile = p; setOverlay('armory'); },
    hero: (id) => { armoryHero = id; setOverlay('armory'); },
  });
  else if (kind === 'esc') overlayEl = escScreen(!!net.room, {
    resume: () => setOverlay(results && net.room?.state.phase === 'complete' ? 'results' : 'none'),
    leave: () => leaveRoom(),
    applyQuality: () => { /* applied on reload */ toast('Graphics quality applies after reloading the page.'); },
  });
  else if (kind === 'results' && results) overlayEl = resultsScreen(results, {
    lobby: () => net.send('lobby'),
    leave: () => leaveRoom(),
    armory: async () => { profile = await fetchProfile(savedName() || 'Adventurer').catch(() => profile); setOverlay('armory'); },
  });
  if (overlayEl) ui.append(overlayEl);
  syncBlocked();
}

function syncBlocked() {
  const phase = net.room?.state.phase;
  const blocked = overlay === 'armory' || overlay === 'esc' || (!!screen && phase !== 'running');
  document.body.classList.toggle('modal-open', blocked);
}

function toast(msg: string) {
  const t = h('div.toast.panel', null, msg);
  ui.append(t);
  setTimeout(() => t.remove(), 3500);
}

// ------------------------------------------------------------------ menu

function showMenu() {
  lobbyKey = '';
  game.showMenuScene(loading === null);
  const typed = ui.querySelector<HTMLInputElement>('input[placeholder="Your name"]')?.value.trim();
  show(menuScreen(typed || savedName(), loading, {
    create: (name) => enter(() => net.create({ name, profileId: profileId(), hero: armoryHero })),
    join: (name, code) => enter(() => net.join(code, { name, profileId: profileId(), hero: armoryHero })),
    solo: (name, hero) => enter(() => net.create({ name, profileId: profileId(), hero, solo: true })),
    armory: async () => { profile = await fetchProfile(savedName() || 'Adventurer').catch(() => null); if (profile) setOverlay('armory'); else toast('Server unreachable.'); },
    settings: () => setOverlay('esc'),
  }, menuError));
}

async function enter(connect: () => Promise<unknown>) {
  audio.unlock();
  const nameEl = ui.querySelector('input.text') as HTMLInputElement | null;
  if (nameEl?.value.trim()) saveName(nameEl.value.trim().slice(0, 16));
  try {
    profile = await fetchProfile(savedName() || 'Adventurer').catch(() => null);
    await connect();
    menuError = '';
    onJoined();
  } catch (e) {
    menuError = /locked|not found|full|started/i.test(String((e as Error)?.message)) ? 'That party is full, already running, or does not exist.' : `Could not join: ${(e as Error)?.message ?? e}`;
    showMenu();
  }
}

// ------------------------------------------------------------------ room

function clearResults() {
  results = null;
  resultsHost = '';
  if (overlay === 'results') setOverlay('none');
}

// A live broadcast can arrive before the phase patch. Reveal once both have arrived.
function revealResults() {
  const room = net.room;
  const payload = results;
  if (!room || !payload || room.state.phase !== 'complete') return;
  setTimeout(() => {
    if (room === net.room && room.state.phase === 'complete' && results === payload && overlay === 'none') {
      setOverlay('results');
    }
  }, 1500);
}

function onJoined() {
  const room = net.room!;
  game.showMenuScene(false);
  game.resetLocal();
  clearResults();
  lastPhase = '';
  room.onMessage('ev', (ev: CombatEvent[]) => game.handleEvents(ev));
  room.onMessage('announce', (a: Announce) => { hud?.announce(a); if (a.kind === 'boss') audio.play('boss_warn', { volume: 0.5 }); });
  room.onMessage('err', (m: string) => {
    game.cancelPrediction();
    if (m === 'Already casting') return; /* pressing keys mid-cast is normal */
    hud?.error(m); audio.play('ui_error', { volume: 0.4, throttle: 300 }); if (!hud) toast(m);
  });
  room.onMessage('results', (r: RunResults) => {
    if (room !== net.room || results || (room.state.phase !== 'running' && room.state.phase !== 'complete')) return;
    results = r;
    audio.play('victory', { volume: 0.9 });
    fetchProfile(savedName() || 'Adventurer').then((p) => {
      if (room === net.room && results === r) profile = p;
    }).catch(() => {});
    revealResults();
  });
  room.onStateChange((s: GameState) => {
    if (room !== net.room) return;
    const me = s.players.get(net.sessionId);
    if (me) game.controller.reconcile(me);
    onPhase(s);
  });
  onPhase(room.state);
}

function onPhase(s: GameState) {
  const phase = s.phase;
  if (phase === 'lobby') {
    if (!/^[A-Z]{4}$/.test(s.code) || !s.players.has(net.sessionId)) return;
    const key = JSON.stringify({ c: s.code, l: s.level, m: s.maxLevel, f: s.fillBots, h: s.hostId, p: [...s.players.values()].map((p) => [p.id, p.hero, p.ready, p.name, p.isBot, p.ilvl]) });
    if (key !== lobbyKey || lastPhase !== 'lobby') {
      lobbyKey = key;
      show(lobbyScreen(s, profile, { leave: () => leaveRoom(), armory: () => setOverlay('armory') }));
    }
    if (lastPhase !== 'lobby') { hud?.destroy(); hud = null; game.hud = undefined; clearResults(); audio.playMusic('menu'); }
  } else if (lastPhase === 'lobby' || lastPhase === '' || !hud) {
    lobbyKey = '';
    show(null);
    if (!hud) { hud = new Hud(game, ui); game.hud = hud; }
    audio.playMusic('ambient');
  }
  if (phase === 'complete') {
    if (lastPhase !== 'complete') {
      if (results) revealResults();
      else net.send('requestResults');
    }
    if (resultsHost !== s.hostId && overlay === 'results') setOverlay('results');
    resultsHost = s.hostId;
  }
  if (phase === 'running') {
    let boss = false;
    s.enemies.forEach((e) => { if (e.engaged && e.alive && ENEMIES[e.kind]?.boss) boss = true; });
    audio.playMusic(boss ? 'boss' : 'ambient');
  }
  lastPhase = phase;
  syncBlocked();
}

async function leaveRoom() {
  setOverlay('none');
  hud?.destroy(); hud = null; game.hud = undefined;
  await net.leave();
  for (const v of game.views.values()) v.dispose();
  game.views.clear();
  clearResults();
  audio.playMusic('menu');
  showMenu();
}

net.onStatus = (s, code) => {
  if (s === 'dropped') toast('Connection lost — reconnecting…');
  if (s === 'reconnected') {
    toast('Reconnected.');
    game.resetLocal();
    if (net.room?.state.phase === 'complete' && !results) net.send('requestResults');
  }
  if (s === 'left' && code !== 4000 && code !== 1000 && net.room === undefined) { /* intentional leave */ }
  if (s === 'left' && net.room) { net.room = undefined; clearResults(); hud?.destroy(); hud = null; game.hud = undefined; menuError = 'Disconnected from the party.'; showMenu(); }
};

// ------------------------------------------------------------------ input

game.controller.onAction = (action, e) => {
  audio.unlock();
  if (action === 'F8') { settings.debug = !settings.debug; saveSettings(); return; }
  if (e.code === 'Escape') {
    if (overlay !== 'none' && overlay !== 'results') { setOverlay(results && net.room?.state.phase === 'complete' ? 'results' : 'none'); return; }
    if (net.me?.targetId) { game.setTarget(''); return; }
    setOverlay('esc');
    return;
  }
  const st = net.room?.state;
  if (!st || st.phase !== 'running' || document.body.classList.contains('modal-open')) return;
  if (/^F[1-4]$/.test(e.code)) { game.partyTarget(Number(e.code[1]) - 1); return; }
  if (e.code === 'KeyL' && action === 'KeyL') { hud?.toggleLog(); return; }
  switch (action) {
    case 'tab': game.cycleTarget(); return;
    case 'interact': net.send('interact'); return;
    case 'release': net.send('release'); return;
    case 'focus': case 'regroup': net.send('order', { kind: action }); return;
    case 'stance': { const order = ['follow', 'lead', 'wait']; net.send('order', { kind: order[(order.indexOf(st.botStance) + 1) % order.length] }); return; }
  }
  const id = game.heroAbility(action);
  if (id) { game.cast(id); hud?.pressSlot(action); }
};

canvas.addEventListener('pointerdown', () => { audio.unlock(); canvas.focus(); });
// a left click (not a camera drag) targets what is under the cursor
canvas.addEventListener('pointerup', (e) => { if (e.button === 0 && !game.rig.dragged && net.room?.state.phase === 'running') game.clickTarget(); });
game.scene.onBeforeRenderObservable.add(() => hud?.update(game.engine.getDeltaTime() / 1000));
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
document.addEventListener('mouseover', (e) => { if ((e.target as HTMLElement)?.closest?.('.btn,.card,.tab')) audio.play('ui_hover', { volume: 0.15, throttle: 60 }); });

// ------------------------------------------------------------------ boot

showMenu();
game.load((f) => {
  loading = f;
  // update the progress bar in place so anything the player is typing is kept
  const bar = ui.querySelector<HTMLElement>('.loading-bar > div'), txt = ui.querySelector('.loading-text');
  if (bar) bar.style.width = `${f * 100}%`;
  if (txt) txt.textContent = `Loading the Keep… ${Math.round(f * 100)}%`;
}).then(async () => {
  loading = null;
  if (await net.tryResume()) { onJoined(); toast('Rejoined your party.'); }
  else if (screen?.querySelector('.menu .loading-bar')) {
    // finish the menu in place: re-rendering it would replace the name field mid-typing and drop the keystrokes
    screen.querySelectorAll<HTMLButtonElement>('button[disabled]').forEach((b) => { b.disabled = false; });
    screen.querySelector('.loading-bar')?.parentElement?.remove();
    game.showMenuScene(true);
  } else showMenu();
}).catch((err) => {
  console.error(err);
  ui.append(h('div.screen', null, h('div.menu.panel', null, h('h2', null, 'Failed to load'), h('p.muted', null, String(err)))));
});

// small helpers exposed for debugging and e2e tests
(window as unknown as Record<string, unknown>).__db = { game, net, heroes: HEROES };
void clear;
