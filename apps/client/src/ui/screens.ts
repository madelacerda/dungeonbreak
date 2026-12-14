import {
  ABILITIES, DUNGEONS, HEROES, HERO_ORDER, ITEM_ICONS, MAX_LEVEL, MODIFIERS, QUALITIES, SLOTS, computeStats, levelLabel,
  type GameState, type Item, type ProfileDTO, type RunResults,
} from '@dungeonbreak/shared';
import { audio } from '../audio.ts';
import { net } from '../net.ts';
import { equipItem, fetchInfo, salvageItem, saveName, savedName } from '../profile.ts';
import { ACTIONS, keyLabel, resetBinds, saveSettings, settings } from '../settings.ts';
import { clear, esc, fmtNum, fmtTime, h, hideTooltip, icon, tooltip } from './dom.ts';

const ROLE_LABEL = { tank: 'Tank', healer: 'Healer', dps: 'Damage' } as const;
let info: ReturnType<typeof fetchInfo> | null = null;
let pendingCode = '';
const click = () => audio.play('ui_click', { volume: 0.5 });

function abilityTipShort(id: string) {
  const a = ABILITIES[id];
  return `<h4>${esc(a.name)}</h4><div class="meta">${a.castTime ? `${a.castTime}s cast` : 'Instant'}${a.cooldown ? ` · ${a.cooldown}s cd` : ''}</div>${esc(a.desc)}`;
}

export function itemTip(it: Item, compare?: Item) {
  const q = QUALITIES[it.quality];
  const s = it.stats;
  const diff = (k: keyof Item['stats']) => (compare ? s[k] - compare.stats[k] : 0);
  const line = (k: keyof Item['stats'], label: string) => s[k] ? `<div class="stat">+${s[k]} ${label}${compare && diff(k) ? ` <span style="color:${diff(k) > 0 ? '#6bff7a' : '#ff6b5a'}">(${diff(k) > 0 ? '+' : ''}${diff(k)})</span>` : ''}</div>` : '';
  return `<h4 style="color:${q.color}">${esc(it.name)}</h4><div class="meta">${q.name} ${it.slot} · item level ${it.ilvl} · ${HEROES[it.hero]?.name ?? ''}</div>` +
    line('power', HEROES[it.hero]?.power === 'sp' ? 'Spell Power' : 'Attack Power') + line('hp', 'Health') + line('armor', 'Armor') + line('crit', '% Critical Strike') + line('haste', '% Haste');
}

export function itemEl(it: Item | undefined, slotName: string, opts: { onclick?: () => void; compare?: Item; upgrade?: boolean } = {}) {
  if (!it) return h('div.item.empty', null, h('div.ic', null, icon(ITEM_ICONS[slotName as keyof typeof ITEM_ICONS] ?? 'swap-bag')), h('div', null, h('div.nm', null, `Empty ${slotName}`)));
  const q = QUALITIES[it.quality];
  const el = h(`div.item${opts.upgrade ? '.upgrade' : ''}`, { onclick: opts.onclick },
    h('div.ic', { style: `color:${q.color}` }, icon(ITEM_ICONS[it.slot])),
    h('div', null, h('div.nm', { style: `color:${q.color}` }, it.name), h('div.sub', null, `${q.name} ${it.slot} · ilvl ${it.ilvl}`)));
  tooltip(el, () => itemTip(it, opts.compare));
  return el;
}

// ------------------------------------------------------------------ main menu

export interface MenuActions {
  create(name: string): void;
  join(name: string, code: string): void;
  solo(name: string, hero: string): void;
  armory(): void;
  settings(): void;
}

export function menuScreen(name: string, loading: number | null, a: MenuActions, error = '') {
  const nameIn = h('input.text', { placeholder: 'Your name', maxlength: 16, value: name }) as HTMLInputElement;
  const codeIn = h('input.text', { placeholder: 'CODE', maxlength: 4, value: pendingCode }) as HTMLInputElement;
  nameIn.addEventListener('input', () => saveName(nameIn.value.trim().slice(0, 16)));
  codeIn.addEventListener('input', () => { pendingCode = codeIn.value.toUpperCase(); });
  // the menu can be re-rendered while typing (assets finishing); the saved name covers that gap
  const getName = () => (nameIn.value.trim() || savedName()).slice(0, 16) || 'Adventurer';
  const lan = h('div.menu-foot.muted');
  (info ??= fetchInfo().catch(() => { info = null; return { lan: [], tickRate: 0 }; })).then((i) => { lan.innerHTML = i.lan.length ? `Friends on your network can open<br><b>${i.lan.map(esc).join('<br>')}</b>` : ''; }).catch(() => {});
  const disabled = loading !== null;
  const heroSel = h('select', null, ...HERO_ORDER.map((id) => h('option', { value: id }, `${HEROES[id].name} (${ROLE_LABEL[HEROES[id].role]})`))) as HTMLSelectElement;
  heroSel.value = localStorage.getItem('dungeonbreak.hero') ?? 'emberweaver';
  codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && codeIn.value.length === 4) { click(); a.join(getName(), codeIn.value); } });
  return h('div.screen', null, h('div.menu.panel', null,
    h('div.logo', null, 'DUNGEONBREAK'),
    h('div.tagline', null, 'A cooperative dungeon for the lunch break'),
    h('div.col', null,
      nameIn,
      h('button.btn.primary', { disabled, onclick: () => { click(); a.create(getName()); } }, 'Create party'),
      h('div.join-row', null, codeIn, h('button.btn', { disabled, onclick: () => { click(); if (codeIn.value.trim().length === 4) a.join(getName(), codeIn.value); } }, 'Join')),
      h('div.join-row', null, heroSel, h('button.btn', { disabled, onclick: () => { click(); localStorage.setItem('dungeonbreak.hero', heroSel.value); a.solo(getName(), heroSel.value); } }, 'Solo practice')),
      h('div.row', null, h('button.btn.small.ghost', { disabled, onclick: () => { click(); a.armory(); }, style: 'flex:1' }, 'Armory'), h('button.btn.small.ghost', { onclick: () => { click(); a.settings(); }, style: 'flex:1' }, 'Settings')),
      error ? h('div', { style: 'color:#ff7a5a;font-size:13px' }, error) : null,
      loading !== null ? h('div', null, h('div.muted.loading-text', { style: 'font-size:12px' }, `Loading the Keep… ${Math.round(loading * 100)}%`), h('div.loading-bar', null, h('div', { style: `width:${loading * 100}%` }))) : null,
    ),
    lan,
  ));
}

// ------------------------------------------------------------------ lobby

const lockedHint = (max: number) => `${levelLabel(max + 1)} unlocks when you finish ${levelLabel(max)} within the timer.`;

export function lobbyScreen(st: GameState, profile: ProfileDTO | null, a: { leave(): void; armory(): void }) {
  const me = st.players.get(net.sessionId);
  const isHost = st.hostId === net.sessionId;
  const d = DUNGEONS[st.dungeon];
  const heroes = h('div.heroes', null, ...HERO_ORDER.map((id) => {
    const hd = HEROES[id];
    const taken = [...st.players.values()].filter((p) => p.hero === id && p.id !== net.sessionId).map((p) => p.name);
    const card = h(`div.card${me?.hero === id ? '.selected' : ''}`, { onclick: () => { click(); net.send('hero', { hero: id }); localStorage.setItem('dungeonbreak.hero', id); } },
      h('div.portrait', { style: `--c:${hd.color}` }, icon(hd.icon)),
      h('h3', null, hd.name),
      h(`div.role.${hd.role}`, null, `${ROLE_LABEL[hd.role]} · ${hd.title}`),
      h('p', null, hd.blurb),
      h('div.abil-row', null, ...hd.abilities.filter((x) => x.slot !== 'Space').map((x) => { const el = h('div.abil-mini', null, icon(ABILITIES[x.id].icon)); tooltip(el, () => abilityTipShort(x.id)); return el; })),
      taken.length ? h('div.muted', { style: 'font-size:11px;margin-top:6px' }, `Also picked by ${taken.join(', ')}`) : null);
    return card;
  }));
  const slots = [...st.players.values()];
  const party = h('div.party', null, ...Array.from({ length: 4 }, (_, i) => {
    const p = slots[i];
    if (!p) return h('div.pslot.empty', null, st.fillBots || st.solo ? 'A bot will fill this slot' : 'Waiting for adventurer…');
    const hd = HEROES[p.hero];
    return h('div.pslot', null, h('div.picon', { style: `color:${hd?.color}` }, icon(hd?.icon ?? 'person')),
      h('div', null, h('div', { style: 'font-weight:700' }, `${p.name}${p.id === st.hostId ? ' ★' : ''}${p.isBot ? ' (bot)' : ''}`), h('div.muted', { style: 'font-size:12px' }, `${hd?.name ?? ''} · ilvl ${p.ilvl}`)),
      h('span.spacer'), p.isBot ? null : h(`span.ready-tag${p.ready ? '' : '.no'}`, null, p.ready ? 'Ready' : 'Not ready'));
  }));
  const mods = MODIFIERS.filter((m) => st.level >= m.fromLevel);
  const levelBox = h('div.box', null, h('h3', null, 'Difficulty'),
    h('div.level-picker', null,
      isHost ? h('button.btn.small', { disabled: st.level <= 0, onclick: () => { click(); net.send('level', { level: st.level - 1 }); } }, '−') : null,
      h('div.lvl', null, levelLabel(st.level)),
      isHost ? h('button.btn.small', { disabled: st.level >= st.maxLevel, title: st.level >= st.maxLevel && st.maxLevel < MAX_LEVEL ? lockedHint(st.maxLevel) : '', onclick: () => { click(); net.send('level', { level: st.level + 1 }); } }, '+') : null),
    h('div.muted', { style: 'font-size:12px;margin-top:6px' }, st.level > 0 ? `Enemies +${Math.round((1.1 ** st.level - 1) * 100)}% health, +${Math.round((1.08 ** st.level - 1) * 100)}% damage.` : 'The base dungeon. Learn the fights.'),
    h('div.muted', { style: 'font-size:12px' }, `Timer ${fmtTime(d.timeLimit)} · each death costs 5s.`),
    st.maxLevel < MAX_LEVEL ? h('div.lock-hint', null, `🔒 ${lockedHint(st.maxLevel)}`) : null,
    mods.length ? h('div.mods', null, ...mods.map((m) => { const el = h('div.mod', null, icon(m.icon), m.name); tooltip(el, () => `<h4>${m.name}</h4>${esc(m.desc)}`); return el; })) : null,
    profile ? h('div.muted', { style: 'font-size:12px;margin-top:6px' }, `Your best: ${profile.highest >= 0 ? levelLabel(profile.highest) : 'none yet'}`) : null);
  const allReady = slots.filter((p) => !p.isBot).every((p) => p.ready);
  const fill = h('label.check', null, h('input', { type: 'checkbox', checked: st.fillBots || st.solo, disabled: !isHost || st.solo, onchange: (e: Event) => net.send('fillBots', { on: (e.target as HTMLInputElement).checked }) }), 'Fill empty roles with bots');
  return h('div.screen', null, h('div.lobby.panel', null,
    h('header', null,
      h('div', null, h('h2', null, d.name), h('div.muted', null, d.subtitle)),
      h('span.spacer'),
      st.solo ? h('div.muted', null, 'Solo practice') : h('div', { style: 'text-align:right' }, h('div.muted', { style: 'font-size:11px' }, 'PARTY CODE (click to copy)'),
        h('div.code', { onclick: () => { navigator.clipboard?.writeText(st.code).catch(() => {}); click(); } }, st.code))),
    heroes,
    h('div.side', null, h('div.box', null, h('h3', null, 'Party'), party), levelBox, h('div.box', null, fill)),
    h('footer', null,
      h('button.btn', { onclick: () => { click(); a.leave(); } }, 'Leave'),
      h('button.btn', { onclick: () => { click(); a.armory(); } }, 'Armory'),
      h('span.spacer'),
      h('span.muted', { style: 'font-size:12px' }, isHost ? (allReady ? 'Everyone is ready.' : 'Waiting for everyone to ready up.') : 'The host starts the run.'),
      me ? h(`button.btn${me.ready ? '' : '.primary'}`, { onclick: () => { click(); net.send('ready', { ready: !me.ready }); } }, me.ready ? 'Not ready' : 'Ready') : null,
      isHost ? h('button.btn.primary', { disabled: !allReady, onclick: () => { click(); net.send('start'); } }, 'Enter the Keep') : null),
  ));
}

// ------------------------------------------------------------------ armory

export function armoryScreen(profile: ProfileDTO, hero: string, a: { close(): void; update(p: ProfileDTO): void; hero(id: string): void }) {
  const items = profile.items.filter((i) => i.hero === hero);
  const eq = profile.equipped[hero] ?? {};
  const equipped = SLOTS.map((s) => items.find((i) => i.id === eq[s]));
  const stats = computeStats(hero, equipped.filter(Boolean) as Item[]);
  const hd = HEROES[hero];
  const bag = items.filter((i) => !Object.values(eq).includes(i.id)).sort((x, y) => y.ilvl - x.ilvl || y.quality - x.quality);
  const score = (i?: Item) => (i ? i.stats.power * 2 + i.stats.hp * 0.1 + i.stats.armor * (hd.role === 'tank' ? 0.1 : 0.03) + (i.stats.crit + i.stats.haste) * 8 : 0);
  return h('div.screen', null, h('div.armory.panel', null,
    h('header', null, h('h2', null, 'Armory'),
      h('div.tabs', null, ...HERO_ORDER.map((id) => h(`div.tab${id === hero ? '.on' : ''}`, { onclick: () => { click(); a.hero(id); } }, HEROES[id].name))),
      h('span.spacer'), h('button.btn.small', { onclick: () => { click(); hideTooltip(); a.close(); } }, 'Close')),
    h('div.col', null,
      h('div.equip', null, ...SLOTS.map((s, i) => itemEl(equipped[i], s))),
      h('div.box.stats', null,
        h('div', null, h('b', null, hd.power === 'sp' ? 'Spell Power ' : 'Attack Power '), String(stats.power)),
        h('div', null, h('b', null, 'Health '), fmtNum(stats.maxHp)), h('div', null, h('b', null, 'Armor '), String(stats.armor)),
        h('div', null, h('b', null, 'Critical Strike '), `${stats.crit.toFixed(1)}%`), h('div', null, h('b', null, 'Haste '), `${stats.haste.toFixed(1)}%`),
        h('div', null, h('b', null, 'Item level '), String(stats.ilvl)))),
    h('div.col', { style: 'min-height:0' },
      h('div.muted', { style: 'font-size:12px' }, bag.length ? 'Click an item to equip it. Shift-click to salvage it.' : 'No spare items yet. Clear the Keep to earn loot.'),
      h('div.bag', null, ...bag.map((it) => {
        const cur = equipped[SLOTS.indexOf(it.slot)];
        return itemEl(it, it.slot, {
          compare: cur, upgrade: score(it) > score(cur),
          onclick: async () => {
            hideTooltip();
            const ev = window.event as MouseEvent | undefined;
            audio.play(ev?.shiftKey ? 'ui_error' : 'gem', { volume: 0.6 });
            a.update(ev?.shiftKey ? await salvageItem(it.id) : await equipItem(it.id));
          },
        });
      }))),
  ));
}

// ------------------------------------------------------------------ results

export function resultsScreen(r: RunResults, a: { lobby(): void; leave(): void; armory(): void }) {
  const isHost = net.room?.state.hostId === net.sessionId;
  const myLoot = r.loot[net.sessionId] ?? [];
  const best = r.best[net.sessionId];
  const maxD = Math.max(...r.players.map((p) => p.dmg)), maxH = Math.max(...r.players.map((p) => p.heal));
  return h('div.screen.dim', null, h('div.results.panel', null,
    h(`div.banner${r.timed ? '.timed' : ''}`, null,
      h('h1', null, r.timed ? 'Keep Broken — In Time!' : 'Keep Broken'),
      h('div.muted', null, `${DUNGEONS[r.dungeon]?.name} ${levelLabel(r.level)} · ${fmtTime(r.time)} / ${fmtTime(r.timeLimit)} · ${r.deaths} death${r.deaths === 1 ? '' : 's'}`),
      best !== undefined ? h('div', { style: 'margin-top:6px;color:var(--gold)' }, r.timed ? `New level unlocked: ${levelLabel(Math.min(MAX_LEVEL, best + 1))}` : 'Complete the timer to unlock the next level.') : null),
    h('table', null,
      h('tr', null, ...['Adventurer', 'Damage', 'Healing', 'Taken', 'Interrupts', 'Deaths'].map((t) => h('th', null, t))),
      ...r.players.map((p) => h('tr', null,
        h('td', null, h('span', { style: `color:${HEROES[p.hero]?.color}` }, icon(HEROES[p.hero]?.icon ?? 'person')), ` ${p.name}${p.isBot ? ' (bot)' : ''}`),
        h(`td${p.dmg === maxD ? '.best' : ''}`, null, fmtNum(p.dmg)), h(`td${p.heal === maxH && maxH > 0 ? '.best' : ''}`, null, fmtNum(p.heal)),
        h('td', null, fmtNum(p.taken)), h('td', null, String(p.interrupts)), h('td', null, String(p.deaths))))),
    myLoot.length ? h('div', null, h('h3', { style: 'text-align:center;margin-bottom:10px' }, 'Your loot'), h('div.loot', null, ...myLoot.map((it, i) => { const el = itemEl(it, it.slot); el.style.animationDelay = `${0.3 + i * 0.4}s`; return el; }))) : null,
    h('div.row', { style: 'justify-content:center' },
      h('button.btn', { onclick: () => { click(); a.leave(); } }, 'Leave party'),
      h('button.btn', { onclick: () => { click(); a.armory(); } }, 'Armory'),
      isHost ? h('button.btn.primary', { onclick: () => { click(); a.lobby(); } }, 'Back to lobby') : h('span.muted', null, 'Waiting for the host…')),
  ));
}

// ------------------------------------------------------------------ settings / escape menu

export function escScreen(inRun: boolean, a: { resume(): void; leave(): void; applyQuality(): void }) {
  const wrap = h('div.screen.dim');
  const render = () => {
    clear(wrap);
    let listening = '';
    const binds = h('div.binds', null, ...ACTIONS.flatMap((ac) => {
      const k = h('div.bindkey', {
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          listening = ac.id;
          k.classList.add('listening');
          k.textContent = 'press a key…';
          const onKey = (ev: KeyboardEvent) => {
            ev.preventDefault(); ev.stopPropagation();
            window.removeEventListener('keydown', onKey, true);
            if (ev.code !== 'Escape' && listening === ac.id) {
              for (const [other, code] of Object.entries(settings.binds)) if (code === ev.code && other !== ac.id) settings.binds[other] = '';
              settings.binds[ac.id] = ev.code;
              saveSettings();
            }
            render();
          };
          window.addEventListener('keydown', onKey, true);
        },
      }, keyLabel(settings.binds[ac.id]));
      return [h('div', null, ac.label), k];
    }));
    const range = (key: 'master' | 'music' | 'sfx') => h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: settings[key], oninput: (e: Event) => { settings[key] = Number((e.target as HTMLInputElement).value); saveSettings(); } });
    const check = (key: 'damageNumbers' | 'meter' | 'debug', label: string) => h('label.check', null, h('input', { type: 'checkbox', checked: settings[key], onchange: (e: Event) => { settings[key] = (e.target as HTMLInputElement).checked; saveSettings(); } }), label);
    const quality = h('select', { onchange: (e: Event) => { settings.quality = (e.target as HTMLSelectElement).value as typeof settings.quality; saveSettings(); a.applyQuality(); } },
      ...(['low', 'medium', 'high'] as const).map((q) => h('option', { value: q, selected: settings.quality === q }, q[0].toUpperCase() + q.slice(1))));
    wrap.append(h('div.esc.panel', { onclick: (e: Event) => e.stopPropagation() },
      h('h2', null, inRun ? 'Paused (the run continues!)' : 'Settings'),
      h('div.grid', null,
        h('div', null, 'Graphics quality'), quality,
        h('div', null, 'Master volume'), range('master'), h('div', null, 'Music'), range('music'), h('div', null, 'Effects'), range('sfx'),
        h('div', null, 'Combat text'), check('damageNumbers', 'Show party damage numbers'),
        h('div', null, 'Meter'), check('meter', 'Show damage meter'),
        h('div', null, 'Debug'), check('debug', 'Show FPS / network overlay (F8)')),
      h('h3', { style: 'font-size:14px;margin:8px 0' }, 'Key bindings'), binds,
      h('div.help', { style: 'margin-top:10px;font-size:11px' }, 'Credits: 3D art by Kay Lousberg (KayKit, CC0). Icons by Lorc, Delapouite, Skoll and sbed from game-icons.net (CC BY 3.0). Audio by Kenney, rubberduck, yd, Paul Wortmann and haeldb (CC0). Cinzel font by Natanael Gama (OFL). Full list in docs/ASSETS.md.'),
      h('div.help', { style: 'margin-top:10px' }, 'Mouse: aim and click enemies to target. Tab cycles targets, F1–F4 target party members, hover a party frame to heal that ally. L toggles the combat log. Mouse wheel zooms. Esc clears target / opens this menu.'),
      h('div.row', { style: 'margin-top:14px' },
        h('button.btn.small', { onclick: () => { resetBinds(); render(); } }, 'Reset keys'),
        h('span.spacer'),
        inRun ? h('button.btn.small.danger', { onclick: () => { click(); a.leave(); } }, 'Leave party') : null,
        h('button.btn.small.primary', { onclick: () => { click(); a.resume(); } }, inRun ? 'Resume' : 'Done'))));
  };
  wrap.addEventListener('click', () => a.resume());
  render();
  return wrap;
}
