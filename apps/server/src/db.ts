import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SLOTS, computeStats, type HeroStats, type Item, type ProfileDTO, type Slot } from '@dungeonbreak/shared';

/** Tiny persistence layer on Node's built-in SQLite (no native build step, works on Windows and macOS). */
export class Store {
  db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, highest INTEGER NOT NULL DEFAULT -1, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS items_profile ON items(profile_id);
      CREATE TABLE IF NOT EXISTS equipped (profile_id TEXT NOT NULL, hero TEXT NOT NULL, slot TEXT NOT NULL, item_id TEXT NOT NULL, PRIMARY KEY (profile_id, hero, slot));
      CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id TEXT NOT NULL, dungeon TEXT NOT NULL, level INTEGER NOT NULL,
        time REAL NOT NULL, timed INTEGER NOT NULL, hero TEXT NOT NULL, at TEXT NOT NULL);
    `);
  }

  ensureProfile(id: string, name: string) {
    const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO profiles (id, name, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name`).run(id, name, now);
  }

  profile(id: string): ProfileDTO | null {
    const p = this.db.prepare('SELECT id, name, highest FROM profiles WHERE id = ?').get(id) as { id: string; name: string; highest: number } | undefined;
    if (!p) return null;
    const items = (this.db.prepare('SELECT data FROM items WHERE profile_id = ? ORDER BY created_at DESC').all(id) as { data: string }[]).map((r) => JSON.parse(r.data) as Item);
    const equipped: ProfileDTO['equipped'] = {};
    for (const r of this.db.prepare('SELECT hero, slot, item_id FROM equipped WHERE profile_id = ?').all(id) as { hero: string; slot: string; item_id: string }[]) {
      (equipped[r.hero] ??= {})[r.slot] = r.item_id;
    }
    const runs = (this.db.prepare('SELECT dungeon, level, time, timed, hero, at FROM runs WHERE profile_id = ? ORDER BY id DESC LIMIT 20').all(id) as any[])
      .map((r) => ({ dungeon: r.dungeon, level: r.level, time: r.time, timed: !!r.timed, hero: r.hero, at: r.at }));
    return { id: p.id, name: p.name, highest: p.highest, items, equipped, runs };
  }

  equippedItems(profileId: string, hero: string): Item[] {
    const rows = this.db.prepare(`SELECT i.data FROM equipped e JOIN items i ON i.id = e.item_id WHERE e.profile_id = ? AND e.hero = ?`).all(profileId, hero) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as Item);
  }

  heroStats(profileId: string, hero: string): HeroStats {
    return computeStats(hero, profileId ? this.equippedItems(profileId, hero) : []);
  }

  /** Stores a new item and auto-equips it when the slot is empty or the new item has a higher item level. */
  addItem(profileId: string, item: Item): boolean {
    this.db.prepare('INSERT INTO items (id, profile_id, data, created_at) VALUES (?, ?, ?, ?)').run(item.id, profileId, JSON.stringify(item), new Date().toISOString());
    const cur = this.equippedItems(profileId, item.hero).find((i) => i.slot === item.slot);
    if (!cur || cur.ilvl < item.ilvl || (cur.ilvl === item.ilvl && cur.quality < item.quality)) {
      this.equip(profileId, item.id);
      return true;
    }
    return false;
  }

  equip(profileId: string, itemId: string): boolean {
    const row = this.db.prepare('SELECT data FROM items WHERE id = ? AND profile_id = ?').get(itemId, profileId) as { data: string } | undefined;
    if (!row) return false;
    const it = JSON.parse(row.data) as Item;
    if (!SLOTS.includes(it.slot as Slot)) return false;
    this.db.prepare(`INSERT INTO equipped (profile_id, hero, slot, item_id) VALUES (?, ?, ?, ?)
      ON CONFLICT(profile_id, hero, slot) DO UPDATE SET item_id = excluded.item_id`).run(profileId, it.hero, it.slot, it.id);
    return true;
  }

  salvage(profileId: string, itemId: string): boolean {
    const used = this.db.prepare('SELECT 1 FROM equipped WHERE profile_id = ? AND item_id = ?').get(profileId, itemId);
    if (used) return false;
    return Number(this.db.prepare('DELETE FROM items WHERE id = ? AND profile_id = ?').run(itemId, profileId).changes) > 0;
  }

  recordRun(profileId: string, dungeon: string, level: number, time: number, timed: boolean, hero: string): number {
    this.db.prepare('INSERT INTO runs (profile_id, dungeon, level, time, timed, hero, at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(profileId, dungeon, level, time, timed ? 1 : 0, hero, new Date().toISOString());
    // "highest" = highest level completed in time (a +0 completion always counts)
    const credit = timed || level === 0 ? level : -1;
    this.db.prepare('UPDATE profiles SET highest = MAX(highest, ?) WHERE id = ?').run(credit, profileId);
    const p = this.db.prepare('SELECT highest FROM profiles WHERE id = ?').get(profileId) as { highest: number };
    return p.highest;
  }

  highest(profileId: string): number {
    const p = this.db.prepare('SELECT highest FROM profiles WHERE id = ?').get(profileId) as { highest: number } | undefined;
    return p?.highest ?? -1;
  }
}

export const newItemId = () => randomUUID();
