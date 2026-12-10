import { describe, expect, it } from 'vitest';
import { ItemDefinitionPatchSchema, PublishedItemDefinitionSchema } from './item-definitions';

const base = { id: 'homebrew_test_charm', name: 'Charm', kind: 'magic_item', category: 'wondrous',
  rarity: 'uncommon', activation: 'attuned', attunement: {} };
const effects = [
  { type: 'flat_bonus', target: 'ac', value: 2, when: { wieldingShield: false } },
  { type: 'flat_bonus', target: 'initiative', value: 1 },
  { type: 'flat_bonus', target: 'save.all', value: 1 },
  { type: 'resistance', damageType: 'fire' },
  { type: 'immunity', damageType: 'cold' },
  { type: 'immunity', condition: 'frightened' },
];
describe('Published homebrew passive effect boundary', () => {
  it('accepts the same bounded set in the patch and publication schemas', () => {
    expect(ItemDefinitionPatchSchema.safeParse({ passiveEffects: effects }).success).toBe(true);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects }).success).toBe(true);
  });
  it.each([
    [],
    [...effects, { type: 'resistance', damageType: 'acid' }],
    [{ type: 'flat_bonus', target: 'ac', value: 4 }],
    [{ type: 'flat_bonus', target: 'save.all', value: 1, when: { wearingArmor: true } }],
    [{ type: 'flat_bonus', target: 'ac', value: 1, when: { not: { wearingArmor: true } } }],
    [{ type: 'resistance', damageType: 'fire' }, { type: 'immunity', damageType: 'fire' }],
    [{ type: 'immunity', condition: 'exhaustion' }],
    [{ type: 'immunity', damageType: 'fire', condition: 'frightened' }],
    [{ type: 'grant_spell', spellId: 'fireball', ability: 'int', uses: 'at_will' }],
  ].map(value => ({ value })))('rejects unsupported native definitions: $value', ({ value }) => {
    expect(ItemDefinitionPatchSchema.safeParse({ passiveEffects: value }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects: value }).success).toBe(false);
  });
  it('does not allow passive effects to bypass unrelated restrictions', () => {
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects, charges: { max: 5 } }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects, attunement: { spellcaster: true } }).success).toBe(false);
  });
});

describe('Published temporary effect boundary', () => {
  const potion = { id: 'homebrew_buff_test', name: 'Potion', kind: 'magic_item', category: 'potion', rarity: 'common', activation: 'carried', consumable: true };
  const buff = { kind: 'buff', effects: [{ type: 'resistance', damageType: 'fire' }] };
  const use = { targets: 'one', duration: 'Até o início do próximo turno', parts: [buff] };
  it('requires a bounded duration and one native buff part', () => {
    expect(PublishedItemDefinitionSchema.safeParse({ ...potion, use }).success).toBe(true);
    expect(PublishedItemDefinitionSchema.safeParse({ ...potion, use: { ...use, duration: '1 hour' } }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...potion, use: { ...use, targets: 'many' } }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...potion, use: { ...use, parts: [buff, buff] } }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...potion, use: { ...use, parts: [{ ...buff, options: [{ label: 'extra', effects: buff.effects }] }] } }).success).toBe(false);
  });
});
