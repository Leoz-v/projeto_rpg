import { describe, expect, it } from 'vitest';
import { magicBaseOptions, newHomebrewDefinition, toTidyDefinition } from './tidy-definition';

describe('Tidy homebrew definition adapter', () => {
  const id = '123e4567-e89b-42d3-a456-426614174000';
  const record = { id, revision: 2, definition: newHomebrewDefinition('homebrew_test_sword', 'Sword', 'weapon') };

  it('projects native weapon fields without inventory or derived values', () => {
    expect(toTidyDefinition(record)).toMatchObject({ id, name: 'Sword', subtype: 'weapon', details: { weaponType: 'simpleM', damage: '1d6', damageType: 'bludgeoning', mastery: 'sap' } });
    expect(toTidyDefinition(record).quantity).toBeUndefined();
    expect(toTidyDefinition(record).details?.proficient).toBeUndefined();
  });

  it('creates simple gear', () => {
    const gear = { id, revision: 1, definition: newHomebrewDefinition('homebrew_rope', ' Rope ', 'gear') };
    expect(toTidyDefinition(gear)).toMatchObject({ name: 'Rope', subtype: 'equipment' });
  });

  it('projects healing, protection, casting, combat, passive, buff, composite, and advancement profiles', () => {
    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_heal', 'Potion', 'healing') }).activities)
      .toMatchObject([{ type: 'heal', configuration: { roll: { part: { formula: '2d4+2', types: ['healing'] } } } }]);
    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_ring', 'Ring', 'protection') }).effects)
      .toMatchObject([{ id: 'ac', configuration: { changes: [{ key: 'ac', type: 'flat_bonus', value: '1' }] } }]);
    const wand = toTidyDefinition({ id, revision: 2, definition: newHomebrewDefinition('homebrew_wand', 'Wand', 'casting') });
    expect(wand.activities).toMatchObject([{ id: 'cast', configuration: { special: { spellId: 'magic_missile' }, consumption: [{ type: 'itemUses', value: '1' }], limitedUses: { max: '5' } } }]);
    expect(wand.activities?.[0]?.uses).toBeUndefined();
    expect(toTidyDefinition({ id, revision: 2, definition: newHomebrewDefinition('homebrew_acid', 'Acid', 'save') }).activities)
      .toMatchObject([{ type: 'save', configuration: { roll: { dc: { formula: '13' }, parts: [{ formula: '2d6', types: ['acid'] }] } } }]);
    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_passive', 'Charm', 'passive') }).effects)
      .toMatchObject([{ id: 'passive', configuration: { changes: [
        { type: 'resistance', key: 'damage.fire', value: 'true' },
        { type: 'flat_bonus', key: 'ac', conditions: '{"wearingArmor":false}' },
      ] } }]);
    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_buff', 'Potion', 'buff') }).activities)
      .toMatchObject([{ id: 'buff', configuration: { appliedEffects: [{ effectId: 'passive' }] } }]);
    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_composite', 'Potion', 'composite') }).activities)
      .toMatchObject([{ type: 'heal', configuration: { roll: { kind: 'heal', part: { formula: '2d4+2' } }, appliedEffects: [{ effectId: 'passive' }] } }]);
    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_manual', 'Manual', 'advancement') }).advancements)
      .toMatchObject([{ type: 'AbilityScoreImprovement', configuration: { fixed: { str: 1 } } }, { type: 'Trait', configuration: { grants: ['arcana'] } }]);
  });

  it('projects mundane armor, tools, fixed magic equipment, scrolls, ranged weapons, and specialized consumables', () => {
    for (const [kind, category, baseAc] of [['armor-light', 'light', 12], ['armor-medium', 'medium', 14], ['armor-heavy', 'heavy', 16], ['shield', 'shield', 2]] as const) {
      expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_armor', 'Armor', kind) }).details)
        .toMatchObject({ armorType: category, baseAc });
    }
    const tool = { id, revision: 1, definition: newHomebrewDefinition('homebrew_tool', 'Tool', 'tool') };
    expect(toTidyDefinition(tool)).toMatchObject({ subtype: 'tool', details: { toolType: 'artisan', ability: 'dex' } });
    expect(toTidyDefinition({ ...tool, definition: { ...tool.definition, checkBonus: 3 } } as typeof tool)).toMatchObject({ details: { bonus: 3 } });

    expect(magicBaseOptions('magic-weapon')).toContain('longsword');
    expect(magicBaseOptions('magic-weapon')).not.toContain('shield');
    expect(magicBaseOptions('magic-armor')).toContain('shield');
    expect(magicBaseOptions('gear')).toEqual([]);
    expect(() => newHomebrewDefinition('homebrew_invalid', 'Invalid', 'magic-weapon', 'shield')).toThrow();
    expect(() => newHomebrewDefinition('homebrew_invalid', 'Invalid', 'magic-armor', 'homebrew_other')).toThrow();
    for (const [kind, baseItemId, subtype] of [['magic-weapon', 'longsword', 'weapon'], ['magic-armor', 'chain_mail', 'equipment'], ['magic-armor', 'shield', 'equipment']] as const) {
      const projected = toTidyDefinition({ id, revision: 2, definition: newHomebrewDefinition('homebrew_magic', 'Magic', kind, baseItemId) });
      expect(projected).toMatchObject({ subtype, details: { baseItemId, magicalBonus: 1 } });
      expect(projected.details?.proficient).toBeUndefined();
      expect(projected.details?.damage).toBeUndefined();
      expect(projected.details?.baseAc).toBeUndefined();
    }

    const scroll = toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_scroll', 'Scroll', 'scroll', undefined, 3) });
    expect(scroll).toMatchObject({ subtype: 'consumable', rarity: 'uncommon', details: { consumableType: 'scroll', 'Círculo': 3, 'CD': 15, 'Bônus de ataque': 7 } });
    expect(scroll.quantity).toBeUndefined();
    expect(scroll.activities).toBeUndefined();
    expect(() => newHomebrewDefinition('homebrew_scroll', 'Scroll', 'scroll', undefined, 10)).toThrow();
    expect(() => newHomebrewDefinition('homebrew_scroll', 'Scroll', 'scroll', undefined, -1)).toThrow();

    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_bow', 'Bow', 'ranged-weapon', 'bolts') }))
      .toMatchObject({ subtype: 'weapon', details: { weaponType: 'simpleR', ammunition: 'bolts', rangeNormal: 80, rangeLong: 320 } });
    expect(() => newHomebrewDefinition('homebrew_bow', 'Bow', 'ranged-weapon', 'homebrew_arrows')).toThrow();

    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_restore', 'Restore', 'restoration', undefined, 1, { kind: 'restore', conditions: ['blinded', 'poisoned'], exhaustion: true }) }))
      .toMatchObject({ subtype: 'consumable', details: { consumableType: 'potion', 'Condições removidas': 'blinded, poisoned', 'Remove Exaustão': true }, activities: [{ id: 'restore', type: 'utility', description: 'blinded, poisoned, exhaustion' }] });
    expect(() => newHomebrewDefinition('homebrew_restore', 'Restore', 'restoration', undefined, 1, { kind: 'restore', conditions: [] })).toThrow();

    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_recover', 'Recovery', 'slot-recovery', undefined, 1, undefined, 2) }))
      .toMatchObject({ subtype: 'consumable', details: { consumableType: 'potion', 'Círculo máximo recuperado': 2 }, activities: [{ id: 'recover-slot', type: 'utility' }] });
    expect(() => newHomebrewDefinition('homebrew_recover', 'Recovery', 'slot-recovery', undefined, 1, undefined, 4)).toThrow();

    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_oil', 'Oil', 'weapon-oil', undefined, 1, undefined, 3, 2) }))
      .toMatchObject({ subtype: 'consumable', details: { consumableType: 'potion', 'Bônus de ataque e dano': 2 }, activities: [{ id: 'weapon-oil', type: 'utility' }] });
    expect(() => newHomebrewDefinition('homebrew_oil', 'Oil', 'weapon-oil', undefined, 1, undefined, 3, 4)).toThrow();

    expect(toTidyDefinition({ id, revision: 1, definition: newHomebrewDefinition('homebrew_summon', 'Charm', 'summon', 'owl') }))
      .toMatchObject({ subtype: 'consumable', details: { 'Criatura invocada': 'owl', 'Alcance (ft)': 30, 'Máximo ativo': 1 }, activities: [{ id: 'summon', type: 'summon' }] });
    expect(() => newHomebrewDefinition('homebrew_summon', 'Charm', 'summon', 'adult_red_dragon')).toThrow();
  });
});
