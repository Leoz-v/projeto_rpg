import { describe, expect, it } from 'vitest';
import type { InventoryLine } from 'rules-engine';
import { ItemSchema } from 'rules-engine/schemas';
import { toTidyItemSheetData } from './tidy-item';

const line: InventoryLine = {
  instanceId: 'one', itemId: 'sword', name: 'Sword', kind: 'weapon',
  quantity: 2, equipped: true, attuned: false, requiresAttunement: true, active: false,
};

describe('Tidy inventory item inspection', () => {
  it('uses per-character, per-instance identity and current inventory state', () => {
    const item = toTidyItemSheetData('a', line, undefined, undefined);
    expect(item).toMatchObject({ name: 'Sword', subtype: 'weapon', quantity: 2, equipped: true, attunement: 'required' });
    expect(item.id).not.toBe(toTidyItemSheetData('b', line, undefined, undefined).id);
    expect(item.id).not.toBe(toTidyItemSheetData('a', { ...line, instanceId: 'two' }, undefined, undefined).id);
    expect(item.description).toContain('indisponíveis');
    expect(item.weight).toBeUndefined();
  });
  it('uses only the alternate description and does not show hidden mechanics', () => {
    const item = toTidyItemSheetData('a', { ...line, name: 'Espada antiga', unidentifiedDescription: 'Um punho de prata.' }, undefined, undefined);
    expect(item).toMatchObject({ name: 'Espada antiga', description: 'Um punho de prata.', identified: false });
    expect(item.activities).toBeUndefined();
    expect(item.effects).toBeUndefined();
    expect(item.rarity).toBeUndefined();
  });
  it('projects owned loot while suppressing the true category and rarity for unidentified copies', () => {
    const definition = ItemSchema.parse({ id: 'gem', name: 'Ágata', kind: 'gear', lootType: 'gem', lootSubtype: 'Lapidada', rarity: 'rare', cost: { amount: 10, coin: 'gp' } });
    const owned = { ...line, itemId: definition.id, name: definition.name, kind: 'gear' as const };
    expect(toTidyItemSheetData('a', owned, { definition }, undefined)).toMatchObject({
      subtype: 'loot', rarity: 'rare', quantity: 2, details: { lootType: 'gem', lootSubtype: 'Lapidada', magicalLoot: false },
    });
    const concealed = toTidyItemSheetData('a', { ...owned, name: 'Pedra', unidentifiedDescription: 'Uma pedra.' }, { definition }, undefined);
    expect(concealed.subtype).toBe('equipment');
    expect(concealed.details).toBeUndefined();
    expect(concealed.rarity).toBeUndefined();
  });
  it('uses the actual scroll and charges when present', () => {
    const item = toTidyItemSheetData('a', { ...line, kind: 'magic_item', scroll: { spell: 'Shield' }, charges: { max: 5, available: 2, spells: [] } }, undefined, undefined);
    expect(item.subtype).toBe('consumable');
    expect(item.details).toMatchObject({ consumableType: 'scroll', usesValue: 2, usesMax: 5 });
    expect(item.description).toContain('Shield');
  });
});


describe('Tidy authoritative item activities', () => {
  it('publishes executable uses and spell costs from derived instance data, not prose', () => {
    const derived: InventoryLine = { ...line, use: { targets: 'one', options: ['Heal'], charges: 1 }, charges: {
      max: 5, available: 2, spells: [{ spellId: 'shield', name: 'Shield', level: 1, costs: [{ charges: 1, level: 1 }] }],
    } };
    const item = toTidyItemSheetData('a', derived, undefined, undefined);
    expect(item.activities).toMatchObject([{ id: 'use', type: 'utility' }, { id: 'spell:shield', type: 'cast', name: 'Shield' }]);
    expect(item.activities?.[1]?.description).toContain('1 carga(s)');
    expect(toTidyItemSheetData('a', line, undefined, undefined).activities).toEqual([]);
  });
  it('exposes scroll problems and supports zero-charge spells', () => {
    const item = toTidyItemSheetData('a', { ...line, scroll: { spell: 'Shield', problem: 'Fora da lista' },
      spells: [{ spellId: 'light', name: 'Light', level: 0, costs: [{ charges: 0, level: 0 }] }] }, undefined, undefined);
    expect(item.activities).toMatchObject([{ id: 'scroll', description: 'Fora da lista' }, { id: 'spell:light', name: 'Light' }]);
  });
});
