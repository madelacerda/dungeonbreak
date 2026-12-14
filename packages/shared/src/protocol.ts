import type { Item } from './data/items.ts';

export const ROOM_NAME = 'dungeon';

/**
 * A profile id is a random secret the browser keeps in localStorage (there are no accounts):
 * whoever holds it owns the profile. It is never put in the shared room state.
 */
export const isProfileId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v);

/** Display names: letters, digits, spaces and _ - . only, at most 16 characters. */
export const cleanName = (n: unknown) => String(n ?? '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) || 'Adventurer';

export interface JoinOptions {
  name: string;
  profileId: string;
  hero?: string;
  solo?: boolean;
}

/** Client → server */
export interface InputMsg { seq: number; dx: number; dz: number; rot: number }
export interface CastMsg { id: string; target?: string; x?: number; z?: number }

export type CombatEventKind = 'dmg' | 'heal' | 'absorb' | 'dodge' | 'interrupt' | 'death' | 'cast' | 'fx' | 'res' | 'cleanse' | 'taunt' | 'say';

export interface CombatEvent {
  k: CombatEventKind;
  /** source id */
  s?: string;
  /** target id */
  t?: string;
  /** ability / aura id */
  a?: string;
  v?: number;
  c?: boolean;
  x?: number;
  z?: number;
}

/** Orders a human can give the companion bots. */
export const BOT_ORDERS = ['focus', 'regroup', 'follow', 'wait', 'lead'] as const;
export type BotOrder = (typeof BOT_ORDERS)[number];

export interface Announce { text: string; kind: 'boss' | 'info' | 'warn' | 'success' }

export interface PlayerResult {
  id: string;
  name: string;
  hero: string;
  isBot: boolean;
  dmg: number;
  heal: number;
  taken: number;
  interrupts: number;
  deaths: number;
}

export interface RunResults {
  dungeon: string;
  level: number;
  time: number;
  timeLimit: number;
  timed: boolean;
  deaths: number;
  players: PlayerResult[];
  /** loot per player id (bots get nothing) */
  loot: Record<string, Item[]>;
  /** profile's new highest timed/completed level after this run, per player id */
  best: Record<string, number>;
}

export interface ProfileDTO {
  id: string;
  name: string;
  highest: number;
  runs: { dungeon: string; level: number; time: number; timed: boolean; hero: string; at: string }[];
  items: Item[];
  /** hero → slot → item id */
  equipped: Record<string, Record<string, string>>;
}
