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

describe('Published composite profile boundary', () => {
  const potion = { id: 'homebrew_composite_test', name: 'Potion', kind: 'magic_item', category: 'potion', rarity: 'common', activation: 'carried', consumable: true };
  const heal = { kind: 'heal', dice: '2d4+2' };
  const buff = { kind: 'buff', effects: [{ type: 'resistance', damageType: 'fire' }] };
  const valid = (parts: unknown[]) => PublishedItemDefinitionSchema.safeParse({ ...potion, use: { duration: 'Até o início do próximo turno', parts } }).success;
  it('allows only heal then buff, without unlimited or additional parts', () => {
    expect(valid([heal, buff])).toBe(true);
    expect(valid([buff, heal])).toBe(false);
    expect(valid([{ ...heal, dice: '999d6' }, buff])).toBe(false);
    expect(valid([heal, heal, buff])).toBe(false);
    expect(valid([heal, { ...buff, options: [{ label: 'option', effects: buff.effects }] }])).toBe(false);
  });
});

describe('Published fixed advancement boundary', () => {
  const item = { id: 'homebrew_training', name: 'Manual', kind: 'magic_item', category: 'wondrous', rarity: 'rare', activation: 'carried', consumable: true };
  const valid = (effects: unknown[]) => PublishedItemDefinitionSchema.safeParse({ ...item, use: { parts: [{ kind: 'permanent', effects }] } }).success;
  it('allows fixed capped increases and skill grants only', () => {
    const increase = { type: 'ability_increase', ability: 'str', value: 2, max: 20 };
    const skill = { type: 'grant_proficiency', category: 'skill', id: 'arcana' };
    expect(valid([increase, skill])).toBe(true);
    expect(valid([{ ...increase, max: 30 }])).toBe(false);
    expect(valid([increase, { ...increase, ability: 'dex' }])).toBe(false);
    expect(valid([skill, skill])).toBe(false);
    expect(valid([skill, { ...skill, id: 'history' }, { ...skill, id: 'nature' }])).toBe(false);
    expect(valid([{ ...skill, level: 'expertise' }])).toBe(false);
    expect(valid([{ type: 'grant_spell', spellId: 'fireball', ability: 'int', uses: 'at_will' }])).toBe(false);
  });
});

describe('Published mundane armor boundary', () => {
  const base = { id: 'homebrew_armor', name: 'Armor', kind: 'armor', category: 'medium', activation: 'equipped' };
  const ac = { type: 'set_base_ac', base: 14, abilities: ['dex'], dexCap: 2 };
  it('rejects incompatible native formulas and extra effects', () => {
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects: [ac] }).success).toBe(true);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects: [{ ...ac, base: 30 }] }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects: [{ ...ac, abilities: ['dex', 'con'] }] }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects: [ac, { type: 'flat_bonus', target: 'ac', value: 3 }] }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, activation: 'carried', effects: [ac] }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, category: 'heavy', effects: [ac] }).success).toBe(false);
  });
});

describe('Published mundane tool boundary', () => {
  const tool = { id: 'homebrew_tool', name: 'Tool', kind: 'tool', category: 'artisan', ability: 'dex', activation: 'carried', utilize: 'Test', craft: [] };
  it('accepts native tool categories without automatic effects', () => {
    expect(PublishedItemDefinitionSchema.safeParse(tool).success).toBe(true);
    expect(PublishedItemDefinitionSchema.safeParse({ ...tool, effects: [{ type: 'flat_bonus', target: 'ac', value: 3 }] }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...tool, ability: 'invalid' }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...tool, craft: Array.from({ length: 11 }, () => 'Item') }).success).toBe(false);
    expect(PublishedItemDefinitionSchema.safeParse({ ...tool, perPurchase: 10 }).success).toBe(false);
  });
});

describe('Published fixed magic equipment boundary', () => {
  const weapon = { id: 'homebrew_magic_weapon', name: 'Sword', kind: 'magic_item', category: 'weapon',
    rarity: 'rare', activation: 'equipped', base: { kind: 'weapon', ids: ['longsword'] },
    effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 }, { type: 'flat_bonus', target: 'damage.weapon', value: 2 }] };
  const armor = { ...weapon, id: 'homebrew_magic_armor', category: 'armor',
    base: { kind: 'armor', ids: ['chain_mail'] }, effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }] };
  const valid = (definition: unknown) => PublishedItemDefinitionSchema.safeParse(definition).success;
  it('accepts fixed SRD weapons, armor and shields without variants', () => {
    expect(valid(weapon)).toBe(true);
    expect(valid(armor)).toBe(true);
    expect(valid({ ...armor, base: { kind: 'armor', ids: ['shield'] } })).toBe(true);
  });
  it('rejects unbounded bonuses, unrelated effects and ambiguous bases', () => {
    expect(valid({ ...weapon, effects: [{ ...weapon.effects[0], value: 3 }, weapon.effects[1]] })).toBe(false);
    expect(valid({ ...weapon, effects: [...weapon.effects, { type: 'flat_bonus', target: 'ac', value: 1 }] })).toBe(false);
    expect(valid({ ...armor, effects: [{ ...armor.effects[0], value: 4 }] })).toBe(false);
    expect(valid({ ...armor, effects: [{ ...armor.effects[0], when: { wearingArmor: true } }] })).toBe(false);
    expect(valid({ ...weapon, base: { kind: 'weapon', ids: ['homebrew_other'] } })).toBe(false);
    expect(valid({ ...weapon, base: { kind: 'weapon', ids: ['chain_mail'] } })).toBe(false);
    expect(valid({ ...weapon, base: { kind: 'armor', ids: ['chain_mail'] } })).toBe(false);
    expect(valid({ ...weapon, base: { kind: 'weapon', ids: ['longsword', 'handaxe'] } })).toBe(false);
    expect(valid({ ...weapon, base: { kind: 'weapon', ids: ['longsword'], categories: ['simple'] } })).toBe(false);
    expect(valid({ ...weapon, activation: 'carried' })).toBe(false);
    expect(valid({ ...weapon, activation: 'attuned', attunement: {} })).toBe(false);
    expect(valid({ ...weapon, charges: { max: 5 } })).toBe(false);
    expect(valid({ ...weapon, consumable: true })).toBe(false);
  });
});

describe('Published fixed spell scroll boundary', () => {
  const definition = { id: 'homebrew_scroll', name: 'Scroll', kind: 'magic_item', category: 'scroll', activation: 'carried',
    consumable: true, variants: [{ id: 'level_3', name: '3º círculo', rarity: 'uncommon', effects: [], scroll: { level: 3, saveDc: 15, attackBonus: 7 } }] };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('accepts only an ordinary fixed scroll with canonical native statistics', () => {
    expect(valid(definition)).toBe(true);
    const variant = definition.variants[0];
    expect(valid({ ...definition, variants: [{ ...variant, scroll: { level: 3, saveDc: 40, attackBonus: 7 } }] })).toBe(false);
    expect(valid({ ...definition, variants: [{ ...variant, rarity: 'legendary' }] })).toBe(false);
    expect(valid({ ...definition, variants: [{ ...variant, id: 'level_4' }] })).toBe(false);
    expect(valid({ ...definition, variants: [{ ...variant, effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] }] })).toBe(false);
    expect(valid({ ...definition, variants: [...definition.variants, { ...variant, id: 'another' }] })).toBe(false);
    expect(valid({ ...definition, consumable: false })).toBe(false);
    expect(valid({ ...definition, activation: 'equipped' })).toBe(false);
    expect(valid({ ...definition, casting: { spells: [{ spellId: 'fireball', charges: 0 }] } })).toBe(false);
    expect(valid({ ...definition, use: { parts: [{ kind: 'heal', dice: '1d4' }] } })).toBe(false);
  });
});

describe('Published ranged weapons with SRD ammunition', () => {
  const bow = { id: 'homebrew_bow', name: 'Bow', kind: 'weapon', category: 'simple', attackKind: 'ranged',
    activation: 'equipped', damage: { dice: '1d6', type: 'piercing' }, mastery: 'vex',
    properties: ['ammunition', 'range'], range: { normal: 80, long: 320 }, ammunition: 'arrows' };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('accepts only the fixed SRD ammunition references for ranged weapons', () => {
    for (const ammunition of ['arrows', 'bolts', 'sling_bullets', 'needles', 'firearm_bullets']) expect(valid({ ...bow, ammunition })).toBe(true);
    expect(valid({ ...bow, ammunition: 'homebrew_arrows' })).toBe(false);
    expect(valid({ ...bow, ammunition: 'rope' })).toBe(false);
    expect(valid({ ...bow, attackKind: 'melee' })).toBe(false);
    expect(valid({ ...bow, properties: ['range'] })).toBe(false);
    expect(valid({ ...bow, properties: ['ammunition'], range: undefined })).toBe(false);
    expect(valid({ ...bow, range: { normal: 100, long: 99 } })).toBe(false);
    expect(valid({ ...bow, range: { normal: 100, long: 10001 } })).toBe(false);
    expect(valid({ ...bow, activation: 'carried' })).toBe(false);
  });
});

describe('Published bounded restoration potions', () => {
  const potion = { id: 'homebrew_restore', name: 'Restoration', kind: 'magic_item', category: 'potion', rarity: 'rare',
    activation: 'carried', consumable: true, use: { targets: 'one', parts: [{ kind: 'restore', conditions: ['poisoned', 'blinded'] }] } };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  const part = (conditions: string[], exhaustion?: boolean) => ({ ...potion, use: { targets: 'one',
    parts: [{ kind: 'restore', conditions, ...(exhaustion === undefined ? {} : { exhaustion }) }] } });
  it('accepts only distinct supported conditions or exhaustion', () => {
    expect(valid(potion)).toBe(true);
    expect(valid(part([], true))).toBe(true);
    expect(valid(part(['poisoned'], true))).toBe(true);
    expect(valid(part(['blinded', 'deafened', 'paralyzed', 'poisoned']))).toBe(true);
    expect(valid(part([]))).toBe(false);
    expect(valid(part(['poisoned', 'poisoned']))).toBe(false);
    expect(valid(part(['unconscious']))).toBe(false);
    expect(valid(part(['exhaustion']))).toBe(false);
    expect(valid(part(['poisoned'], false))).toBe(false);
    expect(valid({ ...potion, use: { ...potion.use, targets: 'many' } })).toBe(false);
    expect(valid({ ...potion, use: { ...potion.use, parts: [...potion.use.parts, { kind: 'heal', dice: '1d4' }] } })).toBe(false);
    expect(valid({ ...potion, activation: 'equipped' })).toBe(false);
    expect(valid({ ...potion, charges: { max: 2 } })).toBe(false);
  });
});

describe('Published bounded spell-slot recovery', () => {
  const potion = { id: 'homebrew_recover_slot', name: 'Recovery', kind: 'magic_item', category: 'potion', rarity: 'rare',
    activation: 'carried', consumable: true, use: { targets: 'one', parts: [{ kind: 'recover_slot', maxLevel: 3 }] } };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  const withLevel = (maxLevel: number) => ({ ...potion, use: { targets: 'one', parts: [{ kind: 'recover_slot', maxLevel }] } });
  it('limits recovery to one native part and circles 1–3', () => {
    for (const level of [1, 2, 3]) expect(valid(withLevel(level))).toBe(true);
    for (const level of [0, 4, 9, 1.5]) expect(valid(withLevel(level))).toBe(false);
    expect(valid({ ...potion, consumable: false })).toBe(false);
    expect(valid({ ...potion, activation: 'equipped' })).toBe(false);
    expect(valid({ ...potion, use: { ...potion.use, targets: 'many' } })).toBe(false);
    expect(valid({ ...potion, use: { ...potion.use, parts: [...potion.use.parts, ...potion.use.parts] } })).toBe(false);
    expect(valid({ ...potion, use: { ...potion.use, charges: 1 } })).toBe(false);
    expect(valid({ ...potion, effects: [{ type: 'flat_bonus', target: 'ac', value: 1 }] })).toBe(false);
  });
});

describe('Published bounded temporary weapon oils', () => {
  const part = { kind: 'buff', effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 },
    { type: 'flat_bonus', target: 'damage.weapon', value: 2 }], weapon: { nonmagical: true, damageTypes: ['slashing', 'piercing'] } };
  const oil = { id: 'homebrew_oil', name: 'Oil', kind: 'magic_item', category: 'potion', rarity: 'rare',
    activation: 'carried', consumable: true, use: { targets: 'one', duration: 'Até o início do próximo turno', parts: [part] } };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  const withPart = (value: unknown) => ({ ...oil, use: { ...oil.use, parts: [value] } });
  it('accepts only matching bounded weapon bonuses and a fixed native target restriction', () => {
    expect(valid(oil)).toBe(true);
    expect(valid(withPart({ ...part, effects: [{ ...part.effects[0], value: 4 }, part.effects[1]] }))).toBe(false);
    expect(valid(withPart({ ...part, effects: [{ ...part.effects[0], value: 1 }, part.effects[1]] }))).toBe(false);
    expect(valid(withPart({ ...part, weapon: { ...part.weapon, ranged: true } }))).toBe(false);
    expect(valid(withPart({ ...part, weapon: { damageTypes: ['slashing', 'piercing'] } }))).toBe(false);
    expect(valid(withPart({ ...part, weapon: { ...part.weapon, damageTypes: ['bludgeoning'] } }))).toBe(false);
    expect(valid({ ...oil, use: { ...oil.use, duration: undefined } })).toBe(false);
    expect(valid({ ...oil, use: { ...oil.use, targets: 'many' } })).toBe(false);
    expect(valid({ ...oil, consumable: false })).toBe(false);
  });
});

describe('Published bounded fixed summoning items', () => {
  const summon = { options: [{ monsterId: 'owl', count: 1 }], range: 30, initiative: 'after',
    vanish: true, withSummoner: true, maxActive: 1, duration: '1 hora (mestre acompanha)' };
  const item = { id: 'homebrew_summon', name: 'Charm', kind: 'magic_item', category: 'wondrous',
    rarity: 'rare', activation: 'carried', consumable: true, summon };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('accepts only a fixed bounded SRD creature and rejects expanded capabilities', () => {
    expect(valid(item)).toBe(true);
    expect(valid({ ...item, summon: { ...summon, options: [{ monsterId: 'wolf', count: 1 }] } })).toBe(true);
    expect(valid({ ...item, summon: { ...summon, options: [{ monsterId: 'adult_red_dragon', count: 1 }] } })).toBe(false);
    expect(valid({ ...item, summon: { ...summon, options: [{ monsterId: 'owl', count: 2 }] } })).toBe(false);
    expect(valid({ ...item, summon: { ...summon, maxActive: 2 } })).toBe(false);
    expect(valid({ ...item, summon: { ...summon, range: 60 } })).toBe(false);
    expect(valid({ ...item, summon: { ...summon, withSummoner: undefined } })).toBe(false);
    expect(valid({ ...item, summon: { ...summon, concentration: true } })).toBe(false);
    expect(valid({ ...item, consumable: false })).toBe(false);
    expect(valid({ ...item, charges: { max: 1 } })).toBe(false);
  });
});
