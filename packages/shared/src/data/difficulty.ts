export interface ModifierDef { id: string; name: string; desc: string; fromLevel: number; icon: string }

export const MODIFIERS: ModifierDef[] = [
  { id: 'smoldering', name: 'Smoldering', fromLevel: 2, icon: 'fire-silhouette', desc: 'Slain enemies leave a pool of smouldering ash for a few seconds.' },
  { id: 'frenzied', name: 'Frenzied', fromLevel: 4, icon: 'shouting', desc: 'Non-boss enemies below 30% health attack and cast 30% faster.' },
  { id: 'rallying', name: 'Rallying', fromLevel: 6, icon: 'crossed-swords', desc: 'When a non-boss enemy dies, nearby allies are empowered for 8 seconds.' },
];

export const MAX_LEVEL = 20;

export function difficultyScaling(level: number) {
  return {
    hp: Math.pow(1.1, level),
    dmg: Math.pow(1.08, level),
    modifiers: MODIFIERS.filter((m) => level >= m.fromLevel).map((m) => m.id),
  };
}

export const levelLabel = (level: number) => (level <= 0 ? 'Normal' : `+${level}`);
