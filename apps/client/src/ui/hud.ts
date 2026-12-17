import {
  ABILITIES, AURAS, BASE_GCD, DUNGEONS, ENEMIES, HEROES, INTERACT_RANGE, MODIFIERS, PLAYER_RADIUS, RELEASE_DELAY, dist, inArea, levelLabel, tileToWorld,
  type Announce, type EnemyState, type GameState, type PlayerState,
} from '@dungeonbreak/shared';
import type { Game, HudHooks } from '../game/game.ts';
import { net } from '../net.ts';
import { keyLabel, settings } from '../settings.ts';
import { clear, esc, fmtNum, fmtTime, h, icon, tooltip } from './dom.ts';

const interruptByHero = new Map(Object.values(HEROES).map(hero => [
  hero.id, hero.abilities.find(({ id }) => ABILITIES[id]?.effects.some(effect => effect.type === 'interrupt'))?.id,
]));

function inDanger(st: GameState, x: number, z: number, now: number) {
  for (const zone of st.zones.values()) {
    if (!zone.hostile || zone.start > now || zone.end <= now) continue;
    // Persistent ticks test half the hitbox. Telegraph impacts use the whole hitbox.
    const radius = zone.kind === 'zone' ? PLAYER_RADIUS / 2 : PLAYER_RADIUS;
    const shape = zone.shape === 'cone' ? 'cone' : 'circle';
    if (inArea({ shape, radius: zone.radius, arc: zone.arc }, zone.x, zone.z, zone.angle, x, z, radius)) return true;
  }
  return false;
}

const SLOT_ORDER = ['1', '2', '3', '4', '5', 'Q', 'E', 'Space'];

interface Floater { el: HTMLElement; id: string; x: number; z: number; t0: number; dx: number }
interface Bubble { el: HTMLElement; id: string; until: number }

const STANCES = [
  { id: 'follow', label: 'Follow me', tip: 'Companions stay with you and fight what you fight.' },
  { id: 'lead', label: 'Lead', tip: 'The tank companion walks the route and pulls the next pack, waiting for you.' },
  { id: 'wait', label: 'Wait', tip: 'Companions hold position out of combat (they still defend themselves).' },
] as const;

const pct = (a: number, b: number) => `${b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0}%`;

function bar(cls = '') {
  const el = h(`div.bar${cls ? '.' + cls : ''}`, null, h('div.fill'), h('div.absorb'), h('div.txt'));
  return {
    el,
    set(v: number, max: number, text: string, absorb = 0) {
      (el.children[0] as HTMLElement).style.width = pct(v, max);
      const ab = el.children[1] as HTMLElement;
      if (absorb > 0) { ab.style.display = ''; ab.style.left = pct(v, max); ab.style.width = pct(Math.min(absorb, max - v), max); } else ab.style.display = 'none';
      const t = el.children[2] as HTMLElement;
      if (t.textContent !== text) t.textContent = text;
    },
  };
}

function abilityTip(id: string) {
  const a = ABILITIES[id];
  if (!a) return '';
  const meta = [a.castTime ? `${a.castTime}s cast` : 'Instant', a.cooldown ? `${a.cooldown}s cooldown` : '', a.range ? `${a.range}m range` : '', a.cost ? `${a.cost} cost` : '']
    .filter(Boolean).join(' · ');
  return `<h4>${esc(a.name)}</h4><div class="meta">${meta}${a.moveCast ? ' · usable while moving' : ''}</div>${esc(a.desc)}`;
}

/** In-run heads-up display. Bars refresh at ~15 Hz; nameplates and floating text every frame. */
export class Hud implements HudHooks {
  root = h('div.hud');
  private st!: GameState;
  private els: Record<string, HTMLElement> = {};
  private frames = new Map<string, { el: HTMLElement; hp: ReturnType<typeof bar>; res: ReturnType<typeof bar>; auras: HTMLElement; name: HTMLElement; kick: HTMLElement }>();
  private slots: { el: HTMLElement; id: string; cd: HTMLElement; txt: HTMLElement; wasCd: boolean }[] = [];
  private plates = new Map<string, { el: HTMLElement; fill: HTMLElement; cast: HTMLElement; castFill: HTMLElement; nm: HTMLElement }>();
  private floaters: Floater[] = [];
  private bubbles: Bubble[] = [];
  private orders = h('div.orders.panel');
  private ordersKey = '';
  private pf = { hp: bar(), res: bar('res'), name: h('span'), sub: h('span.muted') };
  private tf = { hp: bar(), cast: bar('cast'), name: h('span'), sub: h('span.muted') };
  private bf = { hp: bar('boss'), cast: bar('cast'), name: h('div.name') };
  private pc = bar('cast');
  private slow = 0;
  private hero = '';
  private logLines: string[] = [];
  private hurtT = 0;
  private bossName = '';

  constructor(private game: Game, private mount: HTMLElement) {
    const E = this.els;
    const mk = (k: string, tag: string, ...c: (Node | string)[]) => (E[k] = h(tag, null, ...c));
    this.root.append(
      mk('lowhp', 'div.lowhp-vignette'), mk('wipe', 'div.wipe-vignette'),
      mk('plates', 'div.nameplates'), mk('floaters', 'div.floaters'),
      mk('run', 'div.run-info.panel', h('div.timer'), h('div.sub')),
      mk('boss', 'div.boss-frame', this.bf.name, this.bf.hp.el, this.bf.cast.el),
      h('div.party-frames', null, mk('party', 'div.plist'), this.orders),
      mk('meter', 'div.meter.panel'),
      mk('announce', 'div.announce'),
      mk('err', 'div.errmsg'),
      mk('danger', 'div.danger-alert', '⚠  MOVE OUT'),
      mk('countdown', 'div.countdown'),
      mk('death', 'div.death-overlay.panel'),
      mk('interact', 'div.interact-hint.panel'),
      mk('buffs', 'div.buffs'),
      mk('pcast', 'div.player-cast', this.pc.el),
      mk('pframe', 'div.unit-frame.player-frame', h('div.name', null, this.pf.name, this.pf.sub), this.pf.hp.el, this.pf.res.el),
      mk('tframe', 'div.unit-frame.target-frame', h('div.name', null, this.tf.name, this.tf.sub), this.tf.hp.el, h('div.cast', null, this.tf.cast.el)),
      mk('hotbar', 'div.hotbar'),
      mk('log', 'div.clog.panel'),
      mk('debug', 'div.debug'),
    );
    this.els.danger.hidden = true;
    this.els.tframe.addEventListener('mousedown', (e) => e.stopPropagation());
    mount.append(this.root);
  }

  destroy() { this.root.remove(); }

  // ---------- hooks used by Game ----------

  floatText(id: string, text: string, cls: string) {
    const p = this.game.unitPos(id);
    if (!p) return;
    if (this.floaters.length > 60) this.floaters.shift()!.el.remove();
    const el = h('div.ft.' + cls.split(' ').join('.'), null, text);
    this.els.floaters.append(el);
    this.floaters.push({ el, id, x: p.x, z: p.z, t0: performance.now(), dx: (Math.random() - 0.5) * 50 });
  }

  combatLog(line: string, cls = '') {
    this.logLines.push(`<div class="${cls}">${esc(line)}</div>`);
    if (this.logLines.length > 40) this.logLines.shift();
    if (this.els.log.style.display !== 'none') { this.els.log.innerHTML = this.logLines.join(''); this.els.log.scrollTop = 1e6; }
  }

  /** Speech bubble above a companion's head. */
  say(id: string, text: string) {
    const old = this.bubbles.find((b) => b.id === id);
    if (old) { old.el.remove(); this.bubbles = this.bubbles.filter((b) => b !== old); }
    const el = h('div.bubble', null, text);
    this.els.floaters.append(el);
    this.bubbles.push({ el, id, until: performance.now() + 3500 });
  }

  hurt(amount: number) { this.hurtT = Math.min(1, this.hurtT + amount / 2000); }

  error(msg: string) {
    const e = this.els.err;
    e.textContent = msg;
    e.style.opacity = '1';
    clearTimeout((e as unknown as { _t: number })._t);
    (e as unknown as { _t: number })._t = window.setTimeout(() => { e.style.opacity = '0'; }, 1600);
  }

  announce(a: Announce) {
    const el = h(`div.${a.kind}`, null, a.text);
    this.els.announce.append(el);
    setTimeout(() => el.remove(), 4600);
    while (this.els.announce.children.length > 4) this.els.announce.firstChild!.remove();
  }

  toggleLog() { const l = this.els.log; l.style.display = l.style.display === 'none' ? '' : 'none'; this.combatLog(''); this.logLines.pop(); }

  pressSlot(slot: string) {
    const i = SLOT_ORDER.indexOf(slot);
    const s = this.slots.find((x) => x.el.dataset.slot === slot) ?? this.slots[i];
    if (!s) return;
    s.el.classList.add('pressed');
    setTimeout(() => s.el.classList.remove('pressed'), 110);
  }

  // ---------- building ----------

  private buildHotbar(me: PlayerState) {
    const hb = this.els.hotbar;
    clear(hb);
    this.slots = [];
    this.hero = me.hero;
    const hero = HEROES[me.hero];
    for (const slot of SLOT_ORDER) {
      const a = hero.abilities.find((x) => x.slot === slot);
      if (!a) continue;
      const ab = ABILITIES[a.id];
      const cd = h('div.cd'), txt = h('div.cdtxt');
      const el = h('div.slot', { onmousedown: (e: MouseEvent) => { e.stopPropagation(); this.game.cast(a.id); } },
        h('div.glyph', null, icon(ab.icon)), cd, txt, h('div.key', null, keyLabel(settings.binds[slot] ?? slot)));
      el.dataset.slot = slot;
      tooltip(el, () => abilityTip(a.id));
      hb.append(el);
      this.slots.push({ el, id: a.id, cd, txt, wasCd: false });
    }
  }

  private ensureFrame(id: string, p: PlayerState) {
    let f = this.frames.get(id);
    if (f) return f;
    const hp = bar(), res = bar('res'), auras = h('div.auras'), name = h('span'), kick = h('span.kick');
    const hero = HEROES[p.hero];
    const el = h('div.frame', {
      onmousedown: (e: MouseEvent) => { e.stopPropagation(); this.game.setTarget(id); },
      onmouseenter: () => { this.game.hoverAlly = id; },
      onmouseleave: () => { if (this.game.hoverAlly === id) this.game.hoverAlly = ''; },
    }, h('div.top', null, h('span.role-icon', { style: `color:${hero?.color}` }, icon(hero?.icon ?? 'person')), name, h('span.spacer'), kick), hp.el, res.el, auras);
    f = { el, hp, res, auras, name, kick };
    this.frames.set(id, f);
    this.els.party.append(el);
    return f;
  }

  private auraIcons(container: HTMLElement, p: { auras: PlayerState['auras'] }, now: number, small: boolean, onlyDebuffs = false) {
    const parts: string[] = [];
    p.auras.forEach((a) => {
      const d = AURAS[a.id];
      if (!d || (onlyDebuffs && d.kind !== 'debuff')) return;
      const left = Math.max(0, a.end - now);
      parts.push(`<div class="aura${d.kind === 'debuff' ? ' debuff' : ''}${small ? ' small' : ''}" title="${esc(d.name)}"><span class="icon" style="--icon:url(/icons/${d.icon}.svg)"></span>${small ? '' : `<span class="t">${left < 60 ? Math.ceil(left) : ''}</span>`}${a.stacks > 1 ? `<span class="s">${a.stacks}</span>` : ''}</div>`);
    });
    const html = parts.join('');
    if ((container as unknown as { _h?: string })._h !== html) { container.innerHTML = html; (container as unknown as { _h?: string })._h = html; }
  }

  // ---------- per-frame ----------

  update(dt: number) {
    const st = net.room?.state as GameState | undefined;
    if (!st) return;
    this.st = st;
    const me = st.players.get(net.sessionId);
    if (!me) return;
    if (me.hero !== this.hero) this.buildHotbar(me);
    const now = net.serverNow();
    this.updatePlates(st, me, now);
    this.updateFloaters();
    this.updateBubbles();
    this.hurtT = Math.max(0, this.hurtT - dt * 1.5);
    this.slow -= dt;
    if (this.slow > 0) return;
    this.slow = 1 / 15;
    this.updateSlow(st, me, now);
  }

  private updateSlow(st: GameState, me: PlayerState, now: number) {
    const E = this.els;
    const running = st.phase === 'running' || st.phase === 'complete';
    this.els.danger.hidden = !me.alive || st.phase !== 'running' ||
      !inDanger(st, this.game.controller.x, this.game.controller.z, now);
    // run info
    const elapsed = st.runStart ? (st.runEnd || now) - st.runStart + st.deaths * 5 : 0;
    const timer = E.run.children[0] as HTMLElement;
    timer.textContent = st.phase === 'countdown' ? fmtTime(st.timeLimit) : `${fmtTime(elapsed)} / ${fmtTime(st.timeLimit)}`;
    timer.classList.toggle('over', elapsed > st.timeLimit);
    const mods = st.modifiers ? st.modifiers.split(',').filter(Boolean) : [];
    const sub = `${DUNGEONS[st.dungeon]?.name ?? ''} · <b>${levelLabel(st.level)}</b> · ☠ ${st.deaths} · Packs ${Math.max(0, st.packsLeft)} · Bosses ${st.bossesDown ? st.bossesDown.split(',').length : 0}/${DUNGEONS[st.dungeon]?.bosses.length ?? 2}` +
      mods.map((m) => { const d = MODIFIERS.find((x) => x.id === m); return d ? ` · <span class="icon" style="--icon:url(/icons/${d.icon}.svg)" title="${esc(d.name)}: ${esc(d.desc)}"></span>` : ''; }).join('');
    const subEl = E.run.children[1] as HTMLElement;
    if ((subEl as unknown as { _h?: string })._h !== sub) { subEl.innerHTML = sub; (subEl as unknown as { _h?: string })._h = sub; }

    // countdown
    const cd = st.phase === 'countdown' ? Math.ceil(st.countdownEnd - now) : 0;
    E.countdown.style.display = cd > 0 ? '' : 'none';
    if (cd > 0) E.countdown.textContent = String(cd);

    // party frames
    const ids = [net.sessionId, ...[...st.players.keys()].filter((k) => k !== net.sessionId)];
    for (const [id, f] of this.frames) if (!st.players.has(id)) { f.el.remove(); this.frames.delete(id); }
    ids.forEach((id, i) => {
      const p = st.players.get(id)!;
      const f = this.ensureFrame(id, p);
      if (f.el.parentElement && f.el !== this.els.party.children[i]) this.els.party.insertBefore(f.el, this.els.party.children[i] ?? null);
      f.name.textContent = p.name + (p.isBot ? ' (bot)' : '');
      const interrupt = interruptByHero.get(p.hero);
      const remaining = interrupt ? Math.ceil((p.cds.get(interrupt) ?? 0) - now) : 0;
      const status = !p.connected ? 'offline' : !p.alive ? 'dead' : !interrupt ? '—'
        : remaining > 0 ? `↯ ${remaining}s` : '↯ READY';
      if (f.kick.textContent !== status) {
        f.kick.textContent = status;
        f.kick.classList.toggle('ready', !!interrupt && remaining <= 0 && p.alive && p.connected);
        f.kick.title = interrupt ? `Interrupt · ${ABILITIES[interrupt].name}` : 'No interrupt';
      }
      const critical = p.alive && p.hp < p.maxHp * 0.3;
      f.el.classList.toggle('critical', critical);
      f.hp.set(p.hp, p.maxHp, p.alive ? `${critical ? '! ' : ''}${fmtNum(p.hp)}` : 'Dead', p.absorb);
      f.res.set(p.res, p.maxRes, '');
      (f.res.el.children[0] as HTMLElement).style.background = HEROES[p.hero]?.resource.color ?? '';
      f.el.classList.toggle('dead', !p.alive);
      f.el.classList.toggle('targeted', me.targetId === id);
      this.auraIcons(f.auras, p, now, true, true);
    });

    this.updateOrders(st);

    // player frame
    const hero = HEROES[me.hero];
    this.pf.name.textContent = me.name;
    this.pf.sub.textContent = `${hero.name} · ilvl ${me.ilvl}`;
    this.pf.hp.set(me.hp, me.maxHp, `${fmtNum(me.hp)} / ${fmtNum(me.maxHp)}`, me.absorb);
    this.pf.res.set(me.res, me.maxRes, `${Math.floor(me.res)} ${hero.resource.name}`);
    (this.pf.res.el.children[0] as HTMLElement).style.background = hero.resource.color;
    this.auraIcons(E.buffs, me, now, false);
    E.lowhp.style.display = me.alive && me.hp < me.maxHp * 0.3 ? '' : 'none';
    E.wipe.style.opacity = String(Math.max(this.hurtT * 0.8, st.wipeUntil > now ? 1 : 0));

    // player cast bar
    const mc = this.game.myCast(me); // includes a cast predicted on the key press
    E.pcast.style.display = mc ? '' : 'none';
    if (mc) this.pc.set(now - mc.start, mc.end - mc.start, `${ABILITIES[mc.id].name}  ${Math.max(0, mc.end - now).toFixed(1)}`);

    // target frame
    const tid = me.targetId;
    const te = tid ? st.enemies.get(tid) : undefined;
    const tp = tid ? st.players.get(tid) : undefined;
    E.tframe.style.display = (te && te.alive) || tp ? '' : 'none';
    if (te) {
      const def = ENEMIES[te.kind];
      this.tf.name.textContent = def?.name ?? te.kind;
      const onWho = te.engaged && te.targetId ? (te.targetId === net.sessionId ? 'you' : st.players.get(te.targetId)?.name) : '';
      this.tf.sub.textContent = [def?.boss ? 'Boss' : def?.role ?? '', onWho && `on ${onWho}`].filter(Boolean).join(' · ');
      this.tf.hp.set(te.hp, te.maxHp, `${fmtNum(te.hp)} (${Math.ceil((te.hp / Math.max(1, te.maxHp)) * 100)}%)`);
      this.castBar(this.tf.cast, te, now);
    } else if (tp) {
      this.tf.name.textContent = tp.name;
      this.tf.sub.textContent = HEROES[tp.hero]?.name ?? '';
      this.tf.hp.set(tp.hp, tp.maxHp, tp.alive ? `${fmtNum(tp.hp)} / ${fmtNum(tp.maxHp)}` : 'Dead', tp.absorb);
      this.tf.cast.el.style.display = 'none';
    }

    // boss frame: the engaged living boss
    let boss: EnemyState | undefined;
    st.enemies.forEach((e) => { if (e.alive && e.engaged && ENEMIES[e.kind]?.boss) boss = e; });
    E.boss.style.display = boss ? '' : 'none';
    if (boss) {
      const b = boss as EnemyState;
      const nm = ENEMIES[b.kind].name;
      if (this.bossName !== nm) { this.bossName = nm; this.bf.name.textContent = nm; }
      this.bf.hp.set(b.hp, b.maxHp, `${Math.ceil((b.hp / Math.max(1, b.maxHp)) * 100)}%`);
      this.castBar(this.bf.cast, b, now);
    }

    // hotbar
    const tPos = te ? { x: te.x, z: te.z } : tp ? { x: tp.x, z: tp.z } : undefined;
    const myX = this.game.controller.x, myZ = this.game.controller.z;
    for (const s of this.slots) {
      const ab = ABILITIES[s.id];
      const cdEnd = Math.max(me.cds.get(s.id) ?? 0, ab.gcd === false ? 0 : me.gcdEnd);
      const left = cdEnd - now;
      const total = (me.cds.get(s.id) ?? 0) > me.gcdEnd || ab.gcd === false ? ab.cooldown : BASE_GCD;
      s.cd.style.setProperty('--p', left > 0 ? `${Math.min(100, (left / Math.max(0.1, total)) * 100)}%` : '0%');
      s.txt.textContent = left > 1.5 ? (left >= 60 ? `${Math.ceil(left / 60)}m` : String(Math.ceil(left))) : '';
      if (s.wasCd && left <= 0 && ab.cooldown >= 4) { s.el.classList.remove('ready-flash'); void s.el.offsetWidth; s.el.classList.add('ready-flash'); }
      s.wasCd = left > 0.05;
      s.el.classList.toggle('nores', !!ab.cost && me.res < ab.cost);
      const oor = ab.target === 'enemy' && ab.range > 0 && !!tPos && !!te && dist(myX, myZ, tPos.x, tPos.z) > ab.range + (ENEMIES[te.kind]?.radius ?? 0.6);
      s.el.classList.toggle('oor', oor);
      s.el.classList.toggle('casting', mc?.id === s.id);
    }

    // death / release
    const sinceDeath = now - me.diedAt;
    E.death.style.display = !me.alive && running ? '' : 'none';
    if (!me.alive) {
      const canRelease = sinceDeath >= RELEASE_DELAY;
      const html = `<h2>You have fallen</h2><p class="muted">An ally can revive you out of combat (${keyLabel(settings.binds.interact)} near your body).</p>` +
        (canRelease ? `<p>Press <span class="kbd">${keyLabel(settings.binds.release)}</span> to release and return to the checkpoint.</p>` : `<p class="muted">Release available in ${Math.ceil(RELEASE_DELAY - sinceDeath)}…</p>`);
      if ((E.death as unknown as { _h?: string })._h !== html) { E.death.innerHTML = html; (E.death as unknown as { _h?: string })._h = html; }
    }

    // interact hint
    let hint = '';
    if (me.alive && st.phase === 'running') {
      const d = DUNGEONS[st.dungeon];
      const c = tileToWorld(d.map, ...d.chest);
      if (st.chestReady && dist(myX, myZ, c.x, c.z) < INTERACT_RANGE + 1.5) hint = `<span class="kbd">${keyLabel(settings.binds.interact)}</span> Claim the Keep’s treasure`;
      else st.players.forEach((p) => { if (!p.alive && !hint && dist(myX, myZ, p.x, p.z) < INTERACT_RANGE + 1) hint = `<span class="kbd">${keyLabel(settings.binds.interact)}</span> Revive ${esc(p.name)}`; });
    }
    E.interact.style.display = hint ? '' : 'none';
    if (hint && E.interact.innerHTML !== hint) E.interact.innerHTML = hint;

    // meter
    E.meter.style.display = settings.meter && running ? '' : 'none';
    if (settings.meter) this.updateMeter(st, elapsed);

    // debug
    E.debug.style.display = settings.debug ? '' : 'none';
    if (settings.debug) {
      const g = this.game;
      E.debug.textContent = `FPS ${g.fps.toFixed(0)}  ping ${net.ping} ms\n` +
        `entities ${st.players.size + st.enemies.size}  zones ${st.zones.size}\n` +
        `active meshes ${g.scene.getActiveMeshes().length}  quality ${g.quality}\n` +
        `pending inputs ${g.controller.pending.length}  corrections ${g.controller.corrections}\n` +
        `pos ${myX.toFixed(1)}, ${myZ.toFixed(1)}  srv ${me.x.toFixed(1)}, ${me.z.toFixed(1)}`;
    }
  }

  private updateOrders(st: GameState) {
    let bots = 0;
    st.players.forEach((p) => { if (p.isBot) bots++; });
    const key = `${bots}|${st.botStance}|${st.botFocus}|${st.phase}`;
    if (key === this.ordersKey) return;
    this.ordersKey = key;
    clear(this.orders);
    this.orders.style.display = bots && st.phase === 'running' ? '' : 'none';
    if (!bots) return;
    const send = (kind: string) => (e: MouseEvent) => { e.stopPropagation(); net.send('order', { kind }); };
    const k = (a: string) => h('span.kbd', null, keyLabel(settings.binds[a]));
    const focus = st.botFocus ? st.enemies.get(st.botFocus) : undefined;
    this.orders.append(
      h('div.otitle', null, 'Companions', h('span.spacer'), h('span.muted', null, focus ? `focus: ${ENEMIES[focus.kind]?.name ?? ''}` : '')),
      h('div.orow', null, ...STANCES.map((s) => {
        const b = h(`button.obtn${st.botStance === s.id ? '.on' : ''}`, { onmousedown: send(s.id) }, s.label);
        tooltip(b, () => `<h4>${s.label}</h4>${s.tip}<div class="meta">${keyLabel(settings.binds.stance)} cycles</div>`);
        return b;
      })),
      h('div.orow', null,
        h('button.obtn', { onmousedown: send('focus'), title: 'Companions attack your current target' }, k('focus'), ' Attack my target'),
        h('button.obtn', { onmousedown: send('regroup'), title: 'Companions run to you' }, k('regroup'), ' To me')));
  }

  private updateBubbles() {
    const t = performance.now();
    this.bubbles = this.bubbles.filter((b) => {
      const v = this.game.views.get(b.id);
      if (t > b.until || !v) { b.el.remove(); return false; }
      const p = this.game.project(v.x, v.height + 0.9, v.z);
      b.el.style.display = p.visible ? '' : 'none';
      b.el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - 30).toFixed(1)}px) translate(-50%, -100%)`;
      b.el.style.opacity = String(Math.min(1, (b.until - t) / 400));
      return true;
    });
  }

  private castBar(b: ReturnType<typeof bar>, e: EnemyState, now: number) {
    const ab = e.castId ? ABILITIES[e.castId] : undefined;
    const on = !!ab && e.castEnd > now && ab.castTime > 0;
    b.el.style.display = on ? '' : 'none';
    if (!on) return;
    b.el.classList.toggle('interruptible', !!ab!.interruptible);
    b.el.classList.toggle('shield', !ab!.interruptible);
    b.set(now - e.castStart, e.castEnd - e.castStart, `${ab!.interruptible ? 'Interrupt' : 'Protected'} · ${ab!.name} · ${(Math.ceil((e.castEnd - now) * 10) / 10).toFixed(1)}s`);
  }

  private updateMeter(st: GameState, elapsed: number) {
    const rows: { name: string; v: number; color: string }[] = [];
    let healTotal = 0;
    st.players.forEach((p) => { rows.push({ name: p.name, v: p.dmg, color: HEROES[p.hero]?.color ?? '#888' }); healTotal += p.heal; });
    rows.sort((a, b) => b.v - a.v);
    const max = Math.max(1, rows[0]?.v ?? 1);
    const secs = Math.max(1, elapsed);
    const html = `<h4><span>Damage</span><span class="muted">heal ${fmtNum(healTotal)}</span></h4>` + rows.map((r) =>
      `<div class="mrow"><div style="width:${(r.v / max) * 100}%;background:${r.color}"></div><span><b>${esc(r.name)}</b><span>${fmtNum(r.v)} (${fmtNum(Math.round(r.v / secs))}/s)</span></span></div>`).join('');
    if ((this.els.meter as unknown as { _h?: string })._h !== html) { this.els.meter.innerHTML = html; (this.els.meter as unknown as { _h?: string })._h = html; }
  }

  private updatePlates(st: GameState, me: PlayerState, now: number) {
    const seen = new Set<string>();
    const g = this.game;
    const mx = g.controller.x, mz = g.controller.z;
    const iTank = HEROES[me.hero]?.role === 'tank';
    st.enemies.forEach((e, id) => {
      if (!e.alive) return;
      const v = g.views.get(id);
      if (!v || dist(mx, mz, v.x, v.z) > 34) return;
      const def = ENEMIES[e.kind];
      if (def?.boss && e.engaged) return; // boss frame covers it
      const p = g.project(v.x, v.height + 0.5, v.z);
      if (!p.visible) return;
      seen.add(id);
      let pl = this.plates.get(id);
      if (!pl) {
        const fill = h('div.fill'), castFill = h('div.fill'), nm = h('div.nm', null, def?.name ?? e.kind);
        const cast = h('div.bar.cast.interruptible', null, castFill);
        const el = h('div.np', null, nm, h('div.bar', null, fill), cast);
        this.els.plates.append(el);
        pl = { el, fill, cast, castFill, nm };
        this.plates.set(id, pl);
      }
      pl.el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - 26).toFixed(1)}px)`;
      pl.fill.style.width = pct(e.hp, e.maxHp);
      pl.el.classList.toggle('target', me.targetId === id);
      pl.el.classList.toggle('idle', !e.engaged);
      // threat: a tank sees which enemies are loose (hitting someone else); everyone else sees what is hitting them
      const onMe = e.engaged && e.targetId === net.sessionId;
      pl.el.classList.toggle('loose', iTank && e.engaged && !!e.targetId && !onMe);
      pl.el.classList.toggle('aggro', !iTank && onMe);
      const ab = e.castId ? ABILITIES[e.castId] : undefined;
      const casting = !!ab && ab.castTime > 0 && e.castEnd > now;
      pl.cast.style.display = casting ? '' : 'none';
      if (casting) {
        pl.castFill.style.width = pct(now - e.castStart, e.castEnd - e.castStart);
        pl.cast.classList.toggle('interruptible', !!ab!.interruptible);
        pl.cast.classList.toggle('shield', !ab!.interruptible);
      }
    });
    st.players.forEach((p, id) => {
      if (id === net.sessionId) return;
      const v = g.views.get(id);
      if (!v) return;
      const pr = g.project(v.x, 2.9, v.z);
      if (!pr.visible) return;
      seen.add(id);
      let pl = this.plates.get(id);
      if (!pl) {
        const fill = h('div.fill'), nm = h('div.nm', null, p.name);
        const el = h('div.np.ally', null, nm, h('div.bar', null, fill));
        this.els.plates.append(el);
        pl = { el, fill, cast: h('div'), castFill: h('div'), nm };
        this.plates.set(id, pl);
      }
      pl.el.style.transform = `translate(${pr.x.toFixed(1)}px, ${(pr.y - 22).toFixed(1)}px)`;
      pl.fill.style.width = pct(p.hp, p.maxHp);
      pl.nm.textContent = p.alive ? p.name : `${p.name} (dead)`;
      pl.el.classList.toggle('target', me.targetId === id);
    });
    for (const [id, pl] of this.plates) if (!seen.has(id)) { pl.el.remove(); this.plates.delete(id); }
  }

  private updateFloaters() {
    const t = performance.now();
    const g = this.game;
    this.floaters = this.floaters.filter((f) => {
      const k = (t - f.t0) / 1100;
      if (k >= 1) { f.el.remove(); return false; }
      const pos = g.unitPos(f.id);
      if (pos) { f.x = pos.x; f.z = pos.z; }
      const p = g.project(f.x, 2.6, f.z);
      const ease = 1 - (1 - k) * (1 - k);
      f.el.style.transform = `translate(${(p.x + f.dx * ease).toFixed(1)}px, ${(p.y - 20 - ease * 60).toFixed(1)}px) translate(-50%, 0) scale(${k < 0.12 ? 1 + (0.12 - k) * 4 : 1})`;
      f.el.style.opacity = String(k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1);
      return true;
    });
  }
}
