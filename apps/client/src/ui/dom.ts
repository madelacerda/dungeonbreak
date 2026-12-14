type Attrs = Record<string, unknown> & { class?: string; style?: string };

/** Tiny hyperscript helper: h('div.panel', {onclick}, children...) */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | string, attrs?: Attrs | null, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className += (el.className ? ' ' : '') + v;
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el && typeof v !== 'string') (el as any)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const icon = (name: string, cls = '') => h(`span.icon${cls ? '.' + cls : ''}`, { style: `--icon:url(/icons/${name}.svg)` });

export function clear(el: HTMLElement) { while (el.firstChild) el.removeChild(el.firstChild); }

let tip: HTMLElement | null = null;
export function tooltip(el: HTMLElement, content: () => string) {
  el.addEventListener('mouseenter', () => {
    tip?.remove();
    tip = h('div.tooltip');
    tip.innerHTML = content();
    document.body.append(tip);
    place(el);
  });
  el.addEventListener('mouseleave', () => { tip?.remove(); tip = null; });
}
function place(el: HTMLElement) {
  if (!tip) return;
  const r = el.getBoundingClientRect();
  const tr = tip.getBoundingClientRect();
  let x = r.left + r.width / 2 - tr.width / 2, y = r.top - tr.height - 8;
  if (y < 4) y = r.bottom + 8;
  x = Math.max(4, Math.min(innerWidth - tr.width - 4, x));
  tip.style.left = `${x}px`; tip.style.top = `${y}px`;
}
export const hideTooltip = () => { tip?.remove(); tip = null; };

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export const fmtNum = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
