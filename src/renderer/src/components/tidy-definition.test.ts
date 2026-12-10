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
