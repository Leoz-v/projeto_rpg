import { describe, expect, it } from 'vitest';
import type { Inventory, InventoryEntry } from 'rules-engine';
import { npcInventoryDrop, npcInventorySections, type NpcInventoryDrag } from './npc-inventory-presentation';

const entry = (instanceId: string, itemId = instanceId, quantity = 1): InventoryEntry => ({ instanceId, itemId, quantity, equipped: false, attuned: false });
const coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
const rope = entry('rope-instance', 'rope', 2);
const weapon = { ...entry('dagger-instance', 'dagger'), equipped: true };
const ring = { ...entry('ring-instance', 'ring'), attuned: true };
const bag = { shell: entry('bag', 'backpack'), parentId: null, items: [], currency: coins };
const sack = { shell: entry('sack'), parentId: 'bag', items: [], currency: coins };
const inventory: Inventory = { items: [rope, weapon, ring], currency: coins, containers: [bag, sack] };
const controls = { search: '', sort: 'original' as const, emptyGlobalSections: [], customSections: { assignments: { 'item:rope-instance': 'Expedition' } } };
const group = (filter: 'all' | 'equipped' | 'attuned', search = '') => npcInventorySections(inventory.items, row => row.itemId === 'dagger' ? 'weapon' : row.itemId === 'ring' ? 'magic_item' : undefined, row => row.itemId, { ...controls, search }, filter);
const drag: NpcInventoryDrag = { tokenId: 'npc', revision: 4, instanceId: rope.instanceId, sourceId: null, quantity: 2, kind: 'item' };

describe('NPC inventory presentation', () => {
  it('uses instance identities for local sections and filters only actual equipped or attuned items', () => {
    expect(group('all').find(section => section.key === 'custom:inventory:Expedition')?.rows).toEqual([rope]);
    expect(group('equipped').flatMap(section => section.rows)).toEqual([weapon]);
    expect(group('attuned').flatMap(section => section.rows)).toEqual([ring]);
    expect(group('all', 'Expedition').flatMap(section => section.rows)).toEqual([rope]);
    expect(group('all', 'absent')).toEqual([]);
  });
  it('rejects stale, foreign, protected or nonexistent root stacks and destinations', () => {
    expect(npcInventoryDrop(inventory, drag, 'npc', 4, 'bag')).toEqual({kind:'container.transfer', instanceId: rope.instanceId, quantity:2, expectedQuantity:2, sourceId:null, destinationId:'bag'});
    expect(npcInventoryDrop(inventory, drag, 'other', 4, 'bag')).toBeUndefined();
    expect(npcInventoryDrop(inventory, drag, 'npc', 5, 'bag')).toBeUndefined();
    expect(npcInventoryDrop(inventory, {...drag, quantity:1}, 'npc', 4, 'bag')).toBeUndefined();
    expect(npcInventoryDrop(inventory, {...drag, instanceId:weapon.instanceId, quantity:1}, 'npc', 4, 'bag')).toBeUndefined();
    expect(npcInventoryDrop(inventory, {...drag, instanceId:ring.instanceId, quantity:1}, 'npc', 4, 'bag')).toBeUndefined();
    expect(npcInventoryDrop(inventory, drag, 'npc', 4, 'missing')).toBeUndefined();
  });
  it('allows a stored stack to be moved to root or a different container, not returned to the same source', () => {
    const stored = {...inventory, items:[weapon, ring], containers:[{...bag, items:[rope]}, sack]};
    const fromBag = {...drag, sourceId:'bag'};
    expect(npcInventoryDrop(stored, fromBag, 'npc', 4, null)).toEqual({kind:'container.transfer',instanceId:rope.instanceId,quantity:2,expectedQuantity:2,sourceId:'bag',destinationId:null});
    expect(npcInventoryDrop(stored, fromBag, 'npc', 4, 'bag')).toBeUndefined();
    expect(npcInventoryDrop(stored, fromBag, 'npc', 4, 'sack')).toMatchObject({kind:'container.transfer',sourceId:'bag',destinationId:'sack'});
  });
  it('moves nested containers to root without permitting cycles', () => {
    const containerDrag = {...drag, instanceId:'bag', kind:'container' as const, quantity:1};
    expect(npcInventoryDrop(inventory, containerDrag, 'npc', 4, 'sack')).toBeUndefined();
    expect(npcInventoryDrop(inventory, {...containerDrag, instanceId:'sack', sourceId:'bag'}, 'npc', 4, null)).toEqual({kind:'container.move',containerId:'sack',destinationId:null});
  });
});
