import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { generateItem, makeRng } from '@dungeonbreak/shared';
import { Store } from '../../apps/server/src/db.ts';

const dir = mkdtempSync(join(tmpdir(), 'dungeonbreak-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test('profiles, equipment and run history survive a server restart', () => {
  const file = join(dir, 'db.sqlite');
  const a = new Store(file);
  a.ensureProfile('p1', 'Ana');
  const item = generateItem(makeRng(7), 'vanguard', 3, true, 'item-1');
  a.addItem('p1', item);
  a.equip('p1', 'item-1');
  a.recordRun('p1', 'hollow_keep', 3, 700, true, 'vanguard');
  a.db.close();

  const b = new Store(file); // "restart": new connection to the same file
  const p = b.profile('p1')!;
  expect(p.name).toBe('Ana');
  expect(p.items.map((i) => i.id)).toContain('item-1');
  expect(p.equipped.vanguard?.[item.slot]).toBe('item-1');
  expect(p.highest).toBe(3);
  expect(p.runs[0]).toMatchObject({ level: 3, timed: true, hero: 'vanguard' });
  b.db.close();
});
