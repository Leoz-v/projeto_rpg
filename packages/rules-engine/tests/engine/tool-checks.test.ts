import { describe, expect, it } from 'vitest';
import { deriveSheet } from '../../src/engine/sheet';
import { sheetD20 } from '../../src/engine/sheet-roll';
import { rollD20 } from '../../src/engine/d20';
import { CharacterSchema, GmAdjustmentSchema } from '../../src/schemas/character';
import { InventorySchema, type InventoryInput } from '../../src/schemas/inventory';
import type { Effect } from '../../src/schemas/effect';
import type { ToolCheckTarget } from '../../src/engine/types';
import { loadSrdCompendium } from '../../src/srd';
import { ItemSchema } from '../../src/schemas/item';
import { monsterToolBreakdown } from '../../src/engine/math';
import halflingBard from '../fixtures/halfling-bard-6.json';

const compendium = loadSrdCompendium();
const thieves = { kind: 'tool', toolId: 'thieves_tools' } as const;
const flute = { kind: 'tool', toolId: 'musical_instrument_flute' } as const;
const trained = { type: 'grant_proficiency', category: 'tool', id: thieves.toolId } as const;
const skilled = { type: 'grant_proficiency', category: 'skill', id: 'sleight_of_hand' } as const;
const derive = (target?: ToolCheckTarget, effects: Effect[] = [], options: { owned?: boolean; poisoned?: boolean; exhaustion?: number; extra?: InventoryInput['items']; bonus?: number } = {}) =>
  deriveSheet({
    character: CharacterSchema.parse(halflingBard.character),
    inventory: InventorySchema.parse({ items: [
      ...halflingBard.inventory.items,
      ...(options.owned === false ? [] : [{ instanceId: 'tools', itemId: thieves.toolId }]),
      ...(options.extra ?? []),
    ] }),
    adjustments: effects.length ? [GmAdjustmentSchema.parse({ id: 'test_adjustment', name: 'Teste', effects })] : [],
    compendium: options.bonus === undefined ? compendium : { ...compendium, items: compendium.items.map(item => item.id === thieves.toolId && item.kind === 'tool' ? { ...item, checkBonus: options.bonus } : item) },
    conditions: { active: options.poisoned ? [{ condition: 'poisoned' }] : [], exhaustion: options.exhaustion ?? 0 },
  }, target);

describe('SRD 5.2.1 tool checks', () => {
  it('derives an untrained owned tool and a proficient tool not in the inventory', () => {
    const sheet = derive();
    expect(sheet.toolChecks.find(t => t.toolId === thieves.toolId)).toMatchObject({ name: "Thieves' Tools", ability: 'dex', toolProficiency: 'none', total: 2 });
    expect(sheetD20(sheet, thieves)?.input).toMatchObject({ modifier: 2, mode: 'normal' });
    expect(sheetD20(sheet, flute)?.input).toMatchObject({ modifier: 7, mode: 'normal' });
    expect(sheetD20(derive(undefined, [], { owned: false }), thieves)).toBeUndefined();
    expect(sheetD20(sheet, { kind: 'tool', toolId: 'dagger' })).toBeUndefined();
    expect(sheetD20(sheet, { kind: 'tool', toolId: 'unknown' })).toBeUndefined();
  });

  it('uses the declared tool bonus only on checks with that tool, once even with an associated skill', () => {
    const target = { ...thieves, instanceId: 'tools', skill: 'sleight_of_hand' } as const;
    const sheet = derive(target, [trained, skilled], { bonus: 3 });
    const roll = sheetD20(sheet, target);
    expect(roll?.input).toMatchObject({ modifier: 8, mode: 'advantage' });
    expect(roll?.parts.filter(part => part.label === 'Bônus da ferramenta')).toEqual([{ label: 'Bônus da ferramenta', value: 3 }]);
    expect(sheetD20(sheet, flute)?.input.modifier).toBe(7);
    expect(sheetD20(derive(undefined, [], { bonus: -2 }), thieves)?.input.modifier).toBe(0);
    const tool = compendium.items.find(item => item.id === thieves.toolId);
    expect(ItemSchema.safeParse({ ...tool, checkBonus: 21 }).success).toBe(false);
    expect(ItemSchema.safeParse({ ...tool, checkBonus: 1.5 }).success).toBe(false);
    expect(monsterToolBreakdown({ cr: 1, abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } },
      { id: thieves.toolId, ability: 'dex', checkBonus: 3 })).toMatchObject({ checkBonus: 3, total: 5 });
  });

  it('uses an explicitly declared reach in the PC attack calculation and leaves unarmed reach unchanged', () => {
    const weapon = compendium.items.find(item => item.id === 'glaive');
    if (!weapon || weapon.kind !== 'weapon') throw new Error('missing weapon');
    const sheet = deriveSheet({
      character: CharacterSchema.parse(halflingBard.character),
      inventory: InventorySchema.parse({ items: [{ instanceId: 'customReach', itemId: weapon.id, equipped: true }] }),
      adjustments: [],
      compendium: { ...compendium, items: compendium.items.map(item => item.id === weapon.id ? { ...weapon, reach: 15 } : item) },
    });
    expect(sheet.attacks.find(attack => attack.instanceId === 'customReach')?.reach).toBe(15);
    expect(sheet.attacks.find(attack => attack.itemId === 'unarmed_strike')?.reach).toBe(5);
  });

  it('uses the exact owned tool override, without stacking or granting general training', () => {
    const options = { owned: false, extra: [
      { instanceId: 'plain', itemId: thieves.toolId, toolProficiencyOverride: 'none' as const },
      { instanceId: 'expert', itemId: thieves.toolId, toolProficiencyOverride: 'expertise' as const },
      { instanceId: 'half', itemId: thieves.toolId, toolProficiencyOverride: 'half' as const },
      { instanceId: 'concealed', itemId: thieves.toolId, identification: { identified: false, name: 'Kit', description: '' } },
    ] };
    const sheet = derive(undefined, [trained], options);
    expect(sheetD20(sheet, thieves)?.input.modifier).toBe(2);
    expect(sheetD20(sheet, { ...thieves, instanceId: 'plain' })?.input.modifier).toBe(2);
    expect(sheetD20(sheet, { ...thieves, instanceId: 'expert' })?.input.modifier).toBe(8);
    expect(sheetD20(sheet, { ...thieves, instanceId: 'half' })?.input.modifier).toBe(3);
    expect(sheetD20(sheet, { ...thieves, instanceId: 'concealed' })).toBeUndefined();
    expect(sheetD20(sheet, { ...thieves, instanceId: 'missing' })).toBeUndefined();
    expect(sheetD20(sheet, { ...flute, instanceId: 'expert' })).toBeUndefined();
    const target = { ...thieves, instanceId: 'expert', skill: 'sleight_of_hand' } as const;
    expect(sheetD20(derive(target, [trained, skilled], options), target)?.input).toMatchObject({ modifier: 8, mode: 'advantage' });
    const half = { ...target, instanceId: 'half' };
    expect(sheetD20(derive(half, [trained, skilled], options), half)?.input).toMatchObject({ modifier: 5, mode: 'normal' });
  });

  it('uses the highest applicable proficiency once and gains advantage only with both', () => {
    const target = { ...thieves, skill: 'sleight_of_hand' } as const;
    expect(sheetD20(derive(target), target)?.input).toMatchObject({ modifier: 3, mode: 'normal' }); // Jack of All Trades, because a skill is relevant.
    expect(sheetD20(derive(target, [trained]), target)?.input).toMatchObject({ modifier: 5, mode: 'normal' });
    expect(sheetD20(derive(target, [skilled]), target)?.input).toMatchObject({ modifier: 5, mode: 'normal' });
    expect(sheetD20(derive(target, [trained, skilled]), target)?.input).toMatchObject({ modifier: 5, mode: 'advantage' });
    const expert = sheetD20(derive(target, [trained, { ...skilled, level: 'expertise' }]), target);
    expect(expert?.input).toMatchObject({ modifier: 8, mode: 'advantage' });
    expect(expert?.parts.filter(p => p.label === 'Especialização')).toEqual([{ label: 'Especialização', value: 6 }]);
    expect(sheetD20(derive(target, [{ ...trained, level: 'expertise' }, { ...skilled, level: 'expertise' }]), target)?.input.modifier).toBe(8);
  });

  it('uses a selected ability, skill effects, general d20 effects, and exhaustion', () => {
    const target = { ...thieves, ability: 'int', skill: 'sleight_of_hand' } as const;
    const sheet = derive(target, [
      trained, skilled,
      { type: 'flat_bonus', target: 'check.int', value: 2 },
      { type: 'flat_bonus', target: 'skill.sleight_of_hand', value: 1 },
      { type: 'd20_rule', rule: 'minimum_die', value: 10, target: 'check.proficient' },
      { type: 'd20_bonus', dice: '1d4', target: 'check.all' },
    ], { poisoned: true, exhaustion: 1 });
    const roll = sheetD20(sheet, target);
    expect(roll?.input).toMatchObject({ modifier: 4, mode: 'normal' });
    expect(roll?.advantage).toContain('Proficiência em ferramenta e perícia');
    expect(roll?.disadvantage).toContain('Envenenado');
    expect(roll?.input.rules).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'minimum_die', value: 10 })]));
    expect(roll?.input.bonusDice).toEqual(expect.arrayContaining([expect.objectContaining({ dice: '1d4' })]));
    expect(roll?.parts.reduce((sum, part) => sum + part.value, 0)).toBe(roll?.input.modifier);
    if (!roll) throw new Error('sem teste de ferramenta');
    const result = rollD20({ ...roll.input, dc: 15 }, { roll: sides => sides === 20 ? 7 : 2 });
    expect(result.total).toBe(16);
    expect(result.success).toBe(true);
    expect(sheetD20(sheet, { ...thieves, ability: 'wis' })).toBeUndefined();
    expect(sheetD20(sheet, thieves)?.input.modifier).toBe(3); // DES + proficiência − exaustão.
  });

  it('uses Reliable Talent for tool-only proficiency, without adding Jack of All Trades', () => {
    const effect = { type: 'd20_rule', rule: 'minimum_die', value: 10, target: 'check.proficient' } as const;
    const sheet = derive(undefined, [trained, effect]);
    const roll = sheetD20(sheet, thieves, { disadvantage: true });
    expect(roll?.input).toMatchObject({ modifier: 5, mode: 'disadvantage' });
    expect(roll?.input.rules).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'minimum_die', value: 10 })]));
    expect(sheetD20(derive(undefined, [effect]), thieves)?.input.rules).not.toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'minimum_die' })]));
  });

  it('accepts an alternative ability and a proficient skill with an existing instrument', () => {
    const target = { ...flute, ability: 'dex', skill: 'performance' } as const;
    expect(sheetD20(derive(target), target)?.input).toMatchObject({ modifier: 8, mode: 'advantage' });
  });
});
