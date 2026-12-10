import { describe, expect, it } from 'vitest';
import { definitionSaveIntent, newHomebrewDefinition, toTidyDefinition } from './tidy-definition';

describe('Tidy homebrew definition adapter', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_test_sword', 'Sword', 'weapon') };
  it('projects native weapon fields without inventory or derived values', () => {
    expect(toTidyDefinition(record)).toMatchObject({ id, name: 'Sword', subtype: 'weapon', details: { weaponType: 'simpleM', damage: '1d6', damageType: 'bludgeoning', mastery: 'sap' } });
    expect(toTidyDefinition(record).quantity).toBeUndefined();
    expect(toTidyDefinition(record).details?.proficient).toBeUndefined();
  });
  it('preserves revision and translates only supported fields', () => {
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { name: 'New sword', details: { damage: '2d6' } } })).toEqual({
      ok: true, intent: { kind: 'item_definition.patch', data: { draftId: id, expectedRevision: 2, patch: { name: 'New sword', details: { damage: '2d6' } } } },
    });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'Old' } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: 'other', expectedRevision: 2, patch: { name: 'Wrong' } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { details: { proficient: true } } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [] } }).ok).toBe(false);
  });
  it('creates simple gear and rejects unsupported gear details', () => {
    const gear = { id, revision: 1, definition: newHomebrewDefinition('homebrew_rope', ' Rope ', 'gear') };
    expect(toTidyDefinition(gear)).toMatchObject({ name: 'Rope', subtype: 'equipment' });
    expect(definitionSaveIntent(gear, { itemId: id, expectedRevision: 1, patch: { details: { damage: '1d6' } } }).ok).toBe(false);
  });
});

describe('Tidy executable homebrew projections', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('maps a changed healing roll without accepting other activity semantics', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_heal', 'Potion', 'healing') };
    const activities = toTidyDefinition(record).activities;
    expect(activities).toMatchObject([{ type: 'heal', configuration: { roll: { part: { formula: '2d4+2', types: ['healing'] } } } }]);
    const activity = activities?.[0];
    if (!activity) throw new Error('missing activity');
    const edited = { ...activity, configuration: { roll: { kind: 'heal' as const, part: { formula: '3d6+5', types: ['temphp'] } } } };
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [edited] } })).toMatchObject({
      ok: true, intent: { data: { patch: { healing: { dice: '3d6+5', temporary: true } } } },
    });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [{ ...edited, configuration: { ...edited.configuration, range: { units: 'ft', value: '30' } } }] } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [{ ...edited, configuration: { roll: { kind: 'heal', part: { formula: '99999d6', types: ['healing'] } } } }] } }).ok).toBe(false);
  });
  it('maps only the native passive AC bonus', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_ring', 'Ring', 'protection') };
    const effect = toTidyDefinition(record).effects?.[0];
    if (!effect) throw new Error('missing effect');
    const edited = { ...effect, configuration: { kind: 'base' as const, magical: true, changes: [{ id: 'ac:0', key: 'ac', type: 'flat_bonus', value: '3' }] } };
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { effects: [edited] } })).toMatchObject({
      ok: true, intent: { data: { patch: { armorClassBonus: 3 } } },
    });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { effects: [{ ...edited, disabled: true }] } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { effects: [{ ...edited, configuration: { ...edited.configuration, changes: [{ id: 'ac:0', key: 'ac', type: 'flat_bonus', value: '999' }] } }] } }).ok).toBe(false);
  });
});

describe('Tidy charged casting profile', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_wand', 'Wand', 'casting') };
  const config = { special: { kind: 'cast' as const, spellId: 'hold_person' },
    consumption: [{ type: 'itemUses', value: '2' }],
    limitedUses: { max: '6', recovery: [{ period: 'dawn', type: 'formula', formula: '1d6+1' }] } };
  const activity = { id: 'cast', name: 'Conjuração', type: 'cast', configuration: config };
  it('projects the item pool without an instance balance', () => {
    expect(toTidyDefinition(record).activities).toMatchObject([{ id: 'cast', configuration: { special: { spellId: 'magic_missile' }, consumption: [{ type: 'itemUses', value: '1' }], limitedUses: { max: '5' } } }]);
    expect(toTidyDefinition(record).activities?.[0]?.uses).toBeUndefined();
  });
  it('maps exactly the canonical cast profile and rejects unsupported fields', () => {
    const save = (configuration: typeof config) => definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [{ ...activity, configuration }] } });
    expect(save(config)).toMatchObject({ ok: true, intent: { data: { patch: { chargedCasting: { spellId: 'hold_person', cost: 2, max: 6, regainDice: '1d6+1' } } } } });
    expect(save({ ...config, special: { kind: 'cast', spellId: 'unknown_spell' } }).ok).toBe(false);
    expect(save({ ...config, consumption: [{ type: 'itemUses', value: '7' }] }).ok).toBe(false);
    expect(save({ ...config, limitedUses: { max: '6', recovery: [{ period: 'dawn', type: 'formula', formula: '999d6' }] } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [{ ...activity, configuration: { ...config, consumptionScaling: { allowed: true } } }] } }).ok).toBe(false);
  });
});
