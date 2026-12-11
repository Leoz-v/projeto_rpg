import { describe, expect, it } from 'vitest';
import { advancementTypeChoices, advancementTypeLabel, advancementSummaryLabel, ACTIVITY_TYPE_CHOICES, activityTypeLabel, activityFieldVisibility, activityDraft, advancementDraft, parseActivity, parseAdvancement } from './definition-editing';

describe('item definition editing', () => {
  it('requires activity name and type and omits cleared optional fields', () => {
    expect(parseActivity('id', activityDraft())).toBeUndefined();
    expect(parseActivity('id', { ...activityDraft(), name: ' Strike ', type: 'attack', damage: ' 1d8 ' }))
      .toEqual({ id: 'id', name: 'Strike', type: 'attack', damage: '1d8' });
  });
  it('uses configurable activity types, preserving unknown imported types without allowing conversion', () => {
    expect(ACTIVITY_TYPE_CHOICES.map(choice => choice.value)).toEqual(['attack', 'cast', 'check', 'damage', 'enchant', 'forward', 'heal', 'save', 'summon', 'teleport', 'transform', 'utility']);
    expect(parseActivity('id', { ...activityDraft(), name: 'Order', type: 'order' })).toBeUndefined();
    expect(parseActivity('id', { ...activityDraft(), name: 'Custom', type: 'extension:custom' })).toBeUndefined();
    const custom = { id: 'id', name: 'Custom', type: 'extension:custom', damage: '1d6', vendorData: { code: 'x' } };
    const draft = { ...activityDraft(custom), name: 'Updated', damage: '' };
    expect(parseActivity('id', draft, custom)).toEqual({ id: 'id', name: 'Updated', type: 'extension:custom', vendorData: { code: 'x' } });
    expect(parseActivity('id', { ...draft, type: 'attack' }, custom)).toBeUndefined();
    expect(parseActivity('different', draft, custom)).toBeUndefined();
    expect(activityTypeLabel('extension:custom')).toBe('extension:custom');
  });
  it('shows applicable formula and save fields without hiding imported values', () => {
    const fields = (type: string) => activityFieldVisibility({ ...activityDraft(), type });
    expect(fields('heal')).toEqual({ damage: true, save: false, damageLabel: 'Fórmula de cura' });
    expect(fields('save')).toEqual({ damage: true, save: true, damageLabel: 'Fórmula de dano' });
    expect(fields('utility').damage).toBe(false);
    expect(fields('utility').save).toBe(false);
    expect(activityFieldVisibility({ ...activityDraft(), type: 'utility', damage: '1d6', save: 'DC 12' })).toEqual({ damage: true, save: true, damageLabel: 'Fórmula de dano' });
    expect(fields('extension:custom').damage).toBe(true);
    expect(fields('extension:custom').save).toBe(true);
  });
  it('validates advancement levels without silently coercing empty fields', () => {
    const draft = { ...advancementDraft(), title: 'Feature', type: 'ItemGrant' };
    for (const level of ['', ' ', '-1', '21', '1.5', 'no', '0x10', '1e1']) expect(parseAdvancement('id', { ...draft, level }, undefined, 'class')).toBeUndefined();
    expect(parseAdvancement('id', { ...draft, level: '0' }, undefined, 'class')).toEqual({ id: 'id', title: 'Feature', type: 'ItemGrant', level: 0 });
  });
  it('preserves imported advancement metadata when editing and rejects mismatched identity', () => {
    const before = { id: 'a', title: 'Old', type: 'grant', level: 1, summary: 'Old summary', vendorData: { x: 1 } };
    const draft = { ...advancementDraft(before), title: 'New', level: '2', summary: '' };
    expect(parseAdvancement('a', draft, before, 'class')).toEqual({ id: 'a', title: 'New', type: 'grant', level: 2, vendorData: { x: 1 } });
    expect(parseAdvancement('b', draft, before, 'class')).toBeUndefined();
  });
  it('restricts new advancement definitions to upstream item subtypes', () => {
    const types = (subtype: Parameters<typeof advancementTypeChoices>[0]) => advancementTypeChoices(subtype).map(choice => choice.value);
    expect(types('class')).toEqual(['AbilityScoreImprovement', 'HitPoints', 'ItemChoice', 'ItemGrant', 'ModifyItem', 'ScaleValue', 'Subclass', 'Trait']);
    expect(types('species')).toContain('Size');
    expect(types('species')).not.toContain('HitPoints');
    expect(types('subclass')).not.toContain('AbilityScoreImprovement');
    expect(types('weapon')).toEqual([]);
    const draft = { ...advancementDraft(), title: 'HP', type: 'HitPoints' };
    expect(parseAdvancement('id', draft, undefined, 'class')?.type).toBe('HitPoints');
    expect(parseAdvancement('id', draft, undefined, 'species')).toBeUndefined();
    expect(parseAdvancement('id', { ...draft, type: 'custom' }, undefined, 'class')).toBeUndefined();
    const imported = { id: 'id', title: 'Choice', type: 'choice', level: 2 };
    expect(parseAdvancement('id', advancementDraft(imported), imported, 'species')).toEqual(imported);
    expect(parseAdvancement('id', { ...advancementDraft(imported), type: 'Trait' }, imported, 'species')).toBeUndefined();
    expect(advancementTypeLabel('ability_increase')).toBe('Aumento de atributo');
    expect(advancementTypeLabel('extension:custom')).toBe('extension:custom');
    expect(advancementSummaryLabel('ScaleValue')).toBe('Valores por nível (descrição)');
  });
});
