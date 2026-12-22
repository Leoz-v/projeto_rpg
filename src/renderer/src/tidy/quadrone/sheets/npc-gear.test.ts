import { describe, expect, it } from 'vitest';
import { npcGearRows } from './npc-gear';

describe('NPC statblock inventory browsing', () => {
  const gear = [{ name: 'Sword', quantity: 3 }, { name: 'Armor' }, { name: 'Sword', quantity: 1 }];
  it('sorts and filters without mutating the source or dropping duplicate equipment', () => {
    expect(npcGearRows(gear, '', 'original').map(row => row.index)).toEqual([0, 1, 2]);
    expect(npcGearRows(gear, '', 'name').map(row => row.index)).toEqual([1, 0, 2]);
    expect(npcGearRows(gear, ' SWORD ', 'quantity').map(row => row.index)).toEqual([0, 2]);
    expect(gear.map(item => item.name)).toEqual(['Sword', 'Armor', 'Sword']);
  });
  it('sorts missing quantities as one and handles empty search results', () => {
    expect(npcGearRows(gear, '', 'quantity').map(row => row.index)).toEqual([0, 1, 2]);
    expect(npcGearRows(gear, 'wand', 'name')).toEqual([]);
  });
});
