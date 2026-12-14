export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  quality: Quality;
  master: number;
  music: number;
  sfx: number;
  damageNumbers: boolean;
  meter: boolean;
  debug: boolean;
  /** action → KeyboardEvent.code */
  binds: Record<string, string>;
}

export const ACTIONS: { id: string; label: string }[] = [
  { id: '1', label: 'Ability 1' }, { id: '2', label: 'Ability 2' }, { id: '3', label: 'Ability 3' }, { id: '4', label: 'Ability 4' },
  { id: '5', label: 'Ability 5' }, { id: 'Q', label: 'Interrupt / utility' }, { id: 'E', label: 'Defensive / mobility' },
  { id: 'Space', label: 'Dodge roll' }, { id: 'interact', label: 'Interact / revive' }, { id: 'release', label: 'Release spirit' },
  { id: 'tab', label: 'Next enemy target' },
  { id: 'focus', label: 'Companions: attack my target' }, { id: 'regroup', label: 'Companions: come to me' }, { id: 'stance', label: 'Companions: follow / lead / wait' }, { id: 'up', label: 'Move up' }, { id: 'down', label: 'Move down' }, { id: 'left', label: 'Move left' }, { id: 'right', label: 'Move right' },
];

const DEFAULT_BINDS: Record<string, string> = {
  '1': 'Digit1', '2': 'Digit2', '3': 'Digit3', '4': 'Digit4', '5': 'Digit5', Q: 'KeyQ', E: 'KeyE', Space: 'Space',
  interact: 'KeyF', release: 'KeyR', tab: 'Tab', focus: 'KeyZ', regroup: 'KeyX', stance: 'KeyC', up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD',
};

const KEY = 'dungeonbreak.settings';

function load(): Settings {
  const base: Settings = { quality: 'medium', master: 0.8, music: 0.45, sfx: 0.8, damageNumbers: true, meter: true, debug: false, binds: { ...DEFAULT_BINDS } };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...base, ...s, binds: { ...DEFAULT_BINDS, ...(s.binds ?? {}) } };
  } catch { return base; }
}

export const settings: Settings = load();
const listeners: (() => void)[] = [];
export function saveSettings() {
  localStorage.setItem(KEY, JSON.stringify(settings));
  listeners.forEach((f) => f());
}
export const onSettings = (f: () => void) => listeners.push(f);
export const resetBinds = () => { settings.binds = { ...DEFAULT_BINDS }; saveSettings(); };

export function keyLabel(code: string) {
  if (!code) return '—';
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Numpad')) return 'N' + code.slice(6);
  return ({ Space: 'Spc', Tab: 'Tab', ShiftLeft: 'Shift', ControlLeft: 'Ctrl', Backquote: '`' } as Record<string, string>)[code] ?? code;
}
