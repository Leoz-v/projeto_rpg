import { describe, expect, it } from 'vitest';
import { publishedDefinitionSaveIntent, definitionSaveIntent, magicBaseOptions, newHomebrewDefinition, toTidyDefinition } from './tidy-definition';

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

describe('Tidy offensive consumable profiles', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_acid', 'Acid', 'save') };
  const activity = { id: 'save', type: 'save', name: 'Salvaguarda', configuration: { roll: {
    kind: 'save' as const, abilities: ['con'], dc: { calculation: 'custom', formula: '15' },
    onSave: 'none', parts: [{ formula: '3d6', types: ['fire'] }],
  } } };
  it('maps the edited save, damage and outcome', () => {
    expect(toTidyDefinition(record).activities).toMatchObject([{ type: 'save', configuration: { roll: { dc: { formula: '13' }, parts: [{ formula: '2d6', types: ['acid'] }] } } }]);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [activity] } })).toMatchObject({
      ok: true, intent: { data: { patch: { combat: { kind: 'save', dc: 15, ability: 'con', onSuccess: 'none', damage: [{ dice: '3d6', type: 'fire' }], onFailConditions: [] } } } },
    });
  });
  it('rejects invalid formulas, additional semantics and changed type', () => {
    const save = (roll: typeof activity.configuration.roll) => definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [{ ...activity, configuration: { roll } }] } });
    expect(save({ ...activity.configuration.roll, dc: { calculation: 'custom', formula: '41' } }).ok).toBe(false);
    expect(save({ ...activity.configuration.roll, parts: [{ formula: '9999d6', types: ['fire'] }] }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [{ ...activity, configuration: { ...activity.configuration, target: { affects: { type: 'creature', count: '2' } } } }] } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [{ id: 'damage', name: 'Dano', type: 'damage', configuration: { roll: { kind: 'damage', parts: [{ formula: '1d6', types: ['acid'] }] } } }] } }).ok).toBe(false);
  });
  it('projects and translates damage and fixed attack profiles', () => {
    for (const kind of ['damage', 'attack'] as const) {
      const entry = { id, revision: 1, definition: newHomebrewDefinition('homebrew_' + kind, kind, kind) };
      const activities = toTidyDefinition(entry).activities;
      if (!activities) throw new Error('missing activity');
      expect(definitionSaveIntent(entry, { itemId: id, expectedRevision: 1, patch: { activities } })).toMatchObject({ ok: true, intent: { data: { patch: { combat: { kind, damage: [{ dice: '2d6', type: 'acid' }] } } } } });
    }
  });
});

describe('Tidy passive effect composition', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_passive', 'Charm', 'passive') };
  const group = { id: 'passive', name: 'Efeitos passivos', configuration: { kind: 'base' as const, magical: true, changes: [
    { id: 'a', type: 'flat_bonus', key: 'ac', value: '2', conditions: '{"wearingArmor":false}' },
    { id: 'b', type: 'resistance', key: 'damage.fire', value: 'true' },
    { id: 'c', type: 'immunity', key: 'condition.poisoned', value: 'true' },
    { id: 'd', type: 'immunity', key: 'damage.cold', value: 'true' },
    { id: 'e', type: 'flat_bonus', key: 'initiative', value: '1' },
  ] } };
  const save = (effects: NonNullable<ReturnType<typeof toTidyDefinition>['effects']>) => definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { effects } });
  it('projects native modifiers and translates the entire group', () => {
    const projected = toTidyDefinition(record).effects;
    expect(projected).toMatchObject([{ id: 'passive', configuration: { changes: [
      { type: 'resistance', key: 'damage.fire', value: 'true' },
      { type: 'flat_bonus', key: 'ac', conditions: '{"wearingArmor":false}' },
    ] } }]);
    expect(save([group])).toMatchObject({ ok: true, intent: { data: { patch: { passiveEffects: [
      { type: 'flat_bonus', target: 'ac', value: 2, when: { wearingArmor: false } },
      { type: 'resistance', damageType: 'fire' },
      { type: 'immunity', condition: 'poisoned' },
      { type: 'immunity', damageType: 'cold' },
      { type: 'flat_bonus', target: 'initiative', value: 1 },
    ] } } } });
  });
  it('rejects conflicts, arbitrary predicates, duration and disabled effects', () => {
    expect(save([{ ...group, disabled: true }]).ok).toBe(false);
    expect(save([{ ...group, configuration: { ...group.configuration, duration: { rounds: 1 } } }]).ok).toBe(false);
    expect(save([{ ...group, configuration: { ...group.configuration, changes: [...group.configuration.changes, { id: 'f', type: 'immunity', key: 'damage.fire', value: 'true' }] } }]).ok).toBe(false);
    expect(save([{ ...group, configuration: { ...group.configuration, changes: [{ id: 'x', type: 'flat_bonus', key: 'ac', value: '1', conditions: '{"all":[{"wearingArmor":false}]}' }] } }]).ok).toBe(false);
    expect(save([{ ...group, configuration: { ...group.configuration, changes: [{ id: 'x', type: 'flat_bonus', key: 'save.all', value: '1', conditions: '{"wearingArmor":false}' }] } }]).ok).toBe(false);
  });
});

describe('Tidy linked temporary effect', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_buff', 'Potion', 'buff') };
  const activity = { id: 'buff', type: 'utility', name: 'Efeito temporário', configuration: {
    target: { affects: { type: 'self' } },
    duration: { units: 'spec', special: 'Até o fim do próximo turno' },
    appliedEffects: [{ effectId: 'passive' }],
  } };
  const group = { id: 'passive', name: 'Efeitos passivos', configuration: { kind: 'base' as const, magical: true,
    changes: [{ id: 'a', type: 'resistance', key: 'damage.fire', value: 'true' }] } };
  it('projects the link and combines edits atomically', () => {
    expect(toTidyDefinition(record).activities).toMatchObject([{ id: 'buff', configuration: { appliedEffects: [{ effectId: 'passive' }] } }]);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [activity], effects: [group] } })).toMatchObject({
      ok: true, intent: { data: { patch: { timedBuff: { duration: 'Até o fim do próximo turno', effects: [{ type: 'resistance', damageType: 'fire' }] } } } },
    });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { effects: [group] } })).toMatchObject({
      ok: true, intent: { data: { patch: { timedBuff: { duration: 'Até o início do próximo turno' } } } },
    });
  });
  it('rejects missing or foreign links and non-native duration or target', () => {
    const save = (configuration: typeof activity.configuration) => definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [{ ...activity, configuration }] } });
    expect(save({ ...activity.configuration, appliedEffects: [] }).ok).toBe(false);
    expect(save({ ...activity.configuration, appliedEffects: [{ effectId: 'other' }] }).ok).toBe(false);
    expect(save({ ...activity.configuration, duration: { units: 'hour', special: '1' } }).ok).toBe(false);
    expect(save({ ...activity.configuration, target: { affects: { type: 'creature' } } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { effects: [] } }).ok).toBe(false);
  });
});

describe('Composite homebrew activities', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('maps a healing roll with a linked timed effect in one activity', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_composite', 'Potion', 'composite') };
    const projected = toTidyDefinition(record);
    expect(projected.activities).toMatchObject([{ type: 'heal', configuration: { roll: { kind: 'heal', part: { formula: '2d4+2' } }, appliedEffects: [{ effectId: 'passive' }] } }]);
    const row = projected.activities?.[0];
    if (!row?.configuration) throw new Error('missing composite activity');
    const edited = { ...row, configuration: { ...row.configuration, roll: { kind: 'heal' as const, part: { formula: '3d4', types: ['healing'] } } } };
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [edited] } })).toMatchObject({
      ok: true, intent: { data: { patch: { timedBuff: { healing: { dice: '3d4', temporary: false }, effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] } } } },
    });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [{ ...edited, type: 'utility' }] } })).toMatchObject({ ok: false });
  });
  it('maps multiple damage types and rejects a fourth part', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_mix', 'Mix', 'save') };
    const row = toTidyDefinition(record).activities?.[0];
    const roll = row?.configuration?.roll;
    if (!row?.configuration || roll?.kind !== 'save') throw new Error('missing save activity');
    const parts = [{ formula: '2d6', types: ['acid'] }, { formula: '1d4', types: ['fire'] }, { formula: '1d4', types: ['cold'] }];
    const save = (next: typeof parts) => definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [{ ...row, configuration: { ...row.configuration, roll: { ...roll, parts: next } } }] } });
    expect(save(parts)).toMatchObject({ ok: true, intent: { data: { patch: { combat: { damage: [{ dice: '2d6', type: 'acid' }, { dice: '1d4', type: 'fire' }, { dice: '1d4', type: 'cold' }] } } } } });
    expect(save([...parts, { formula: '1d4', types: ['force'] }])).toMatchObject({ ok: false });
  });
});

describe('Tidy fixed advancement manual', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_manual', 'Manual', 'advancement') };
  const rows = [{ id: 'ability', level: 0, title: 'Aumentos fixos', type: 'AbilityScoreImprovement',
    configuration: { kind: 'AbilityScoreImprovement' as const, points: 0, cap: 2, max: 20, fixed: { dex: 2 } } },
    { id: 'skill', level: 0, title: 'Proficiências fixas', type: 'Trait',
      configuration: { kind: 'Trait' as const, mode: 'default', grants: ['arcana', 'history'], choices: [] } }];
  const save = (advancements: NonNullable<ReturnType<typeof toTidyDefinition>['advancements']>) => definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { advancements } });
  it('projects and translates fixed advancements', () => {
    expect(toTidyDefinition(record).advancements).toMatchObject([{ type: 'AbilityScoreImprovement', configuration: { fixed: { str: 1 } } }, { type: 'Trait', configuration: { grants: ['arcana'] } }]);
    expect(save(rows)).toMatchObject({ ok: true, intent: { data: { patch: { advancement: [
      { type: 'ability_increase', ability: 'dex', value: 2, max: 20 },
      { type: 'grant_proficiency', category: 'skill', id: 'arcana' },
      { type: 'grant_proficiency', category: 'skill', id: 'history' },
    ] } } } });
  });
  it('rejects unsupported advancement rows and changes', () => {
    expect(save(rows.map(row => ({ ...row, level: 1 })))).toMatchObject({ ok: false });
    expect(save(rows.map(row => row.configuration.kind === 'AbilityScoreImprovement' ? { ...row, configuration: { ...row.configuration, max: 30 } } : row))).toMatchObject({ ok: false });
    expect(save(rows.map(row => row.configuration.kind === 'Trait' ? { ...row, configuration: { ...row.configuration, grants: ['invalid_skill'] } } : row))).toMatchObject({ ok: false });
  });
});

describe('Published definition text revision', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_wand', 'Wand', 'casting') };
  it('maps only metadata and checks the current revision', () => {
    expect(publishedDefinitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { name: 'Updated', description: '' } })).toMatchObject({
      ok: true, intent: { kind: 'item_definition.revise', data: { publishedId: id, expectedRevision: 2, patch: { name: 'Updated', description: '' } } },
    });
    expect(publishedDefinitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'Stale' } })).toMatchObject({ ok: false });
    expect(publishedDefinitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { activities: [] } })).toMatchObject({ ok: false });
    expect(publishedDefinitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { weight: 4 } })).toMatchObject({ ok: false });
  });
});

describe('Native mundane armor definitions', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects all four native categories', () => {
    for (const [kind, category, baseAc] of [['armor-light', 'light', 12], ['armor-medium', 'medium', 14], ['armor-heavy', 'heavy', 16], ['shield', 'shield', 2]] as const) {
      const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_armor', 'Armor', kind) };
      expect(toTidyDefinition(record).details).toMatchObject({ armorType: category, baseAc });
    }
  });
  it('translates bounded armor details and rejects unsupported fields', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_armor', 'Armor', 'armor-medium') };
    const save = (details: NonNullable<ReturnType<typeof toTidyDefinition>['details']>) => definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details } });
    expect(save({ baseAc: 15, maxDex: 3, stealthDisadvantage: true })).toMatchObject({ ok: true, intent: { data: { patch: { armor: { category: 'medium', baseAc: 15, maxDex: 3, stealthDisadvantage: true } } } } });
    expect(save({ armorType: 'heavy' }).ok).toBe(false);
    expect(save({ baseAc: 30 }).ok).toBe(false);
    expect(save({ strengthReq: 12 }).ok).toBe(false);
    expect(save({ magicalBonus: 1 }).ok).toBe(false);
  });
});

describe('Native tool definitions', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_tool', 'Tool', 'tool') };
  const save = (details: NonNullable<ReturnType<typeof toTidyDefinition>['details']>) => definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details } });
  it('projects and translates Tidy categories to native tool categories', () => {
    expect(toTidyDefinition(record)).toMatchObject({ subtype: 'tool', details: { toolType: 'artisan', ability: 'dex' } });
    expect(save({ toolType: 'music', ability: 'CHA' })).toMatchObject({ ok: true, intent: { data: { patch: { tool: { category: 'musical_instrument', ability: 'cha' } } } } });
    expect(save({ toolType: 'game' })).toMatchObject({ ok: true, intent: { data: { patch: { tool: { category: 'gaming_set', ability: 'dex' } } } } });
    expect(save({ ability: 'invalid' }).ok).toBe(false);
    expect(save({ bonus: '+99' }).ok).toBe(false);
    expect(save({ bonus: 21 }).ok).toBe(false);
    expect(save({ bonus: 2.5 }).ok).toBe(false);
    expect(save({ bonus: -2 })).toMatchObject({ ok: true, intent: { data: { patch: { tool: { checkBonus: -2 } } } } });
    expect(toTidyDefinition({ ...record, definition: { ...record.definition, checkBonus: 3 } } as typeof record)).toMatchObject({ details: { bonus: 3 } });
  });
});

describe('Native fixed magic equipment editor', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('creates weapons, armor and shields only from the corresponding SRD base list', () => {
    expect(magicBaseOptions('magic-weapon')).toContain('longsword');
    expect(magicBaseOptions('magic-weapon')).not.toContain('shield');
    expect(magicBaseOptions('magic-armor')).toContain('shield');
    expect(magicBaseOptions('gear')).toEqual([]);
    expect(() => newHomebrewDefinition('homebrew_invalid', 'Invalid', 'magic-weapon', 'shield')).toThrow();
    expect(() => newHomebrewDefinition('homebrew_invalid', 'Invalid', 'magic-armor', 'homebrew_other')).toThrow();
    for (const [kind, baseItemId, subtype] of [['magic-weapon', 'longsword', 'weapon'], ['magic-armor', 'chain_mail', 'equipment'], ['magic-armor', 'shield', 'equipment']] as const) {
      const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_magic', 'Magic', kind, baseItemId) };
      expect(toTidyDefinition(record)).toMatchObject({ subtype, details: { baseItemId, magicalBonus: 1 } });
      expect(toTidyDefinition(record).details?.proficient).toBeUndefined();
      expect(toTidyDefinition(record).details?.damage).toBeUndefined();
      expect(toTidyDefinition(record).details?.baseAc).toBeUndefined();
    }
  });
  it('translates the full staged details into a bounded native replacement with the same revision and identity', () => {
    const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_magic', 'Magic', 'magic-weapon', 'rapier') };
    const projected = toTidyDefinition(record);
    const result = definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: {
      name: 'Updated', details: { ...projected.details, magicalBonus: 3 },
    } });
    expect(result).toMatchObject({ ok: true, intent: { kind: 'item_definition.replace', data: {
      draftId: id, expectedRevision: 2, definition: { id: 'homebrew_magic', name: 'Updated',
        base: { kind: 'weapon', ids: ['rapier'] }, effects: [
          { type: 'flat_bonus', target: 'attack.weapon', value: 3 },
          { type: 'flat_bonus', target: 'damage.weapon', value: 3 },
        ] },
    } } });
    expect(record.definition.effects).toMatchObject([{ value: 1 }, { value: 1 }]);
    const shield = { id, revision: 2, definition: newHomebrewDefinition('homebrew_shield', 'Shield', 'magic-armor', 'shield') };
    expect(definitionSaveIntent(shield, { itemId: id, expectedRevision: 2, patch: { details: { magicalBonus: 2 } } })).toMatchObject({
      ok: true, intent: { data: { definition: { base: { ids: ['shield'] }, effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }] } } },
    });
  });
  it('rejects stale revisions, invalid bonuses, base changes and unsupported simultaneous edits', () => {
    const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_magic', 'Magic', 'magic-weapon', 'rapier') };
    const save = (details: NonNullable<ReturnType<typeof toTidyDefinition>['details']>) =>
      definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { details } });
    for (const magicalBonus of [0, 4, 1.5, '2']) expect(save({ magicalBonus }).ok).toBe(false);
    expect(save({ magicalBonus: 2, baseItemId: 'longsword' }).ok).toBe(false);
    expect(save({ magicalBonus: 2, damage: '9d12' }).ok).toBe(false);
    expect(save({ magicalBonus: 2, proficient: true }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { magicalBonus: 2 } } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { details: { magicalBonus: 2 }, effects: [] } }).ok).toBe(false);
    expect(publishedDefinitionSaveIntent(record, { itemId: id, expectedRevision: 2, patch: { details: { magicalBonus: 2 } } }).ok).toBe(false);
  });
});

describe('Native homebrew scroll definitions', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects fixed level, DC and attack bonus without an instance spell or uses', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_scroll', 'Scroll', 'scroll', undefined, 3) };
    expect(toTidyDefinition(record)).toMatchObject({ subtype: 'consumable', rarity: 'uncommon', details: {
      consumableType: 'scroll', 'Círculo': 3, 'CD': 15, 'Bônus de ataque': 7,
    } });
    expect(toTidyDefinition(record).quantity).toBeUndefined();
    expect(toTidyDefinition(record).activities).toBeUndefined();
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { 'CD': 40 } } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'New scroll' } }).ok).toBe(true);
    expect(() => newHomebrewDefinition('homebrew_scroll', 'Scroll', 'scroll', undefined, 10)).toThrow();
    expect(() => newHomebrewDefinition('homebrew_scroll', 'Scroll', 'scroll', undefined, -1)).toThrow();
  });
});

describe('Native ranged homebrew weapon editor', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects fixed ammunition and translates native ranged details', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_bow', 'Bow', 'ranged-weapon', 'bolts') };
    const projected = toTidyDefinition(record);
    expect(projected).toMatchObject({ subtype: 'weapon', details: { weaponType: 'simpleR', ammunition: 'bolts', rangeNormal: 80, rangeLong: 320 } });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { ...projected.details, damage: '1d8', rangeLong: 400 } } })).toMatchObject({
      ok: true, intent: { kind: 'item_definition.patch', data: { patch: { details: { damage: '1d8', ammunition: 'bolts', rangeLong: 400 } } } },
    });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { ammunition: 'arrows' } } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { weaponType: 'martialM' } } }).ok).toBe(false);
    expect(() => newHomebrewDefinition('homebrew_bow', 'Bow', 'ranged-weapon', 'homebrew_arrows')).toThrow();
  });
});

describe('Native restoration potion editor', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects the fixed restoration profile and rejects unmapped edits', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_restore', 'Restore', 'restoration',
      undefined, 1, { kind: 'restore', conditions: ['blinded', 'poisoned'], exhaustion: true }) };
    const item = toTidyDefinition(record);
    expect(item).toMatchObject({ subtype: 'consumable', details: {
      consumableType: 'potion', 'Condições removidas': 'blinded, poisoned', 'Remove Exaustão': true,
    }, activities: [{ id: 'restore', type: 'utility', description: 'blinded, poisoned, exhaustion' }] });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'Updated' } }).ok).toBe(true);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [] } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { 'Remove Exaustão': false } } }).ok).toBe(false);
    expect(() => newHomebrewDefinition('homebrew_restore', 'Restore', 'restoration', undefined, 1,
      { kind: 'restore', conditions: [] })).toThrow();
  });
});

describe('Native spell-slot recovery definition editor', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects only the native fixed bound and rejects arbitrary edits', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_recover', 'Recovery', 'slot-recovery', undefined, 1, undefined, 2) };
    expect(toTidyDefinition(record)).toMatchObject({ subtype: 'consumable', details: {
      consumableType: 'potion', 'Círculo máximo recuperado': 2,
    }, activities: [{ id: 'recover-slot', type: 'utility' }] });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'Updated' } }).ok).toBe(true);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { 'Círculo máximo recuperado': 9 } } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [] } }).ok).toBe(false);
    expect(() => newHomebrewDefinition('homebrew_recover', 'Recovery', 'slot-recovery', undefined, 1, undefined, 4)).toThrow();
  });
});

describe('Native temporary weapon oil definition editor', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects fixed bonuses and refuses arbitrary activity edits', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_oil', 'Oil', 'weapon-oil', undefined, 1, undefined, 3, 2) };
    expect(toTidyDefinition(record)).toMatchObject({ subtype: 'consumable', details: {
      consumableType: 'potion', 'Bônus de ataque e dano': 2,
    }, activities: [{ id: 'weapon-oil', type: 'utility' }] });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'Updated' } }).ok).toBe(true);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [] } }).ok).toBe(false);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { details: { 'Bônus de ataque e dano': 4 } } }).ok).toBe(false);
    expect(() => newHomebrewDefinition('homebrew_oil', 'Oil', 'weapon-oil', undefined, 1, undefined, 3, 4)).toThrow();
  });
});

describe('Native fixed summon definition editor', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  it('projects fixed summon details without executing them in the editor', () => {
    const record = { id, revision: 1, definition: newHomebrewDefinition('homebrew_summon', 'Charm', 'summon', 'owl') };
    expect(toTidyDefinition(record)).toMatchObject({ subtype: 'consumable', details: {
      'Criatura invocada': 'owl', 'Alcance (ft)': 30, 'Máximo ativo': 1,
    }, activities: [{ id: 'summon', type: 'summon' }] });
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { name: 'Updated' } }).ok).toBe(true);
    expect(definitionSaveIntent(record, { itemId: id, expectedRevision: 1, patch: { activities: [] } }).ok).toBe(false);
    expect(() => newHomebrewDefinition('homebrew_summon', 'Charm', 'summon', 'adult_red_dragon')).toThrow();
  });
});
