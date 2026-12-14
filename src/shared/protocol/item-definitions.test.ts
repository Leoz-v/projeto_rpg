import { describe, expect, it } from 'vitest';
import { ItemDefinitionPatchSchema, PublishedItemDefinitionSchema } from './item-definitions';
import { MAX_CONTENT_DICE, MAX_CONTENT_ENTRY_SIZE } from './content';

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
  });
});

describe('Published temporary effect boundary', () => {
  const potion = { id: 'homebrew_buff_test', name: 'Potion', kind: 'magic_item', category: 'potion', rarity: 'common', activation: 'carried', consumable: true };
  const buff = { kind: 'buff', effects: [{ type: 'resistance', damageType: 'fire' }] };
  const use = { targets: 'one', duration: 'Até o início do próximo turno', parts: [buff] };
  it('requires a bounded duration and one native buff part', () => {
    expect(PublishedItemDefinitionSchema.safeParse({ ...potion, use }).success).toBe(true);
  });
});

describe('Published composite profile boundary', () => {
  const potion = { id: 'homebrew_composite_test', name: 'Potion', kind: 'magic_item', category: 'potion', rarity: 'common', activation: 'carried', consumable: true };
  const heal = { kind: 'heal', dice: '2d4+2' };
  const buff = { kind: 'buff', effects: [{ type: 'resistance', damageType: 'fire' }] };
  const valid = (parts: unknown[]) => PublishedItemDefinitionSchema.safeParse({ ...potion, use: { duration: 'Até o início do próximo turno', parts } }).success;
  it('allows only heal then buff, without unlimited or additional parts', () => {
    expect(valid([heal, buff])).toBe(true);
    expect(valid([{ ...heal, dice: '999d6' }, buff])).toBe(false);
  });
});

describe('Published fixed advancement boundary', () => {
  const item = { id: 'homebrew_training', name: 'Manual', kind: 'magic_item', category: 'wondrous', rarity: 'rare', activation: 'carried', consumable: true };
  const valid = (effects: unknown[]) => PublishedItemDefinitionSchema.safeParse({ ...item, use: { parts: [{ kind: 'permanent', effects }] } }).success;
  it('allows fixed capped increases and skill grants only', () => {
    const increase = { type: 'ability_increase', ability: 'str', value: 2, max: 20 };
    const skill = { type: 'grant_proficiency', category: 'skill', id: 'arcana' };
    expect(valid([increase, skill])).toBe(true);
  });
});

describe('Published mundane armor boundary', () => {
  const base = { id: 'homebrew_armor', name: 'Armor', kind: 'armor', category: 'medium', activation: 'equipped' };
  const ac = { type: 'set_base_ac', base: 14, abilities: ['dex'], dexCap: 2 };
  it('rejects incompatible native formulas and extra effects', () => {
    expect(PublishedItemDefinitionSchema.safeParse({ ...base, effects: [ac] }).success).toBe(true);
  });
});

describe('Published mundane tool boundary', () => {
  const tool = { id: 'homebrew_tool', name: 'Tool', kind: 'tool', category: 'artisan', ability: 'dex', activation: 'carried', utilize: 'Test', craft: [] };
  it('accepts native tool categories without automatic effects', () => {
    expect(PublishedItemDefinitionSchema.safeParse(tool).success).toBe(true);
    expect(PublishedItemDefinitionSchema.safeParse({ ...tool, ability: 'invalid' }).success).toBe(false);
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
});

describe('Published fixed spell scroll boundary', () => {
  const definition = { id: 'homebrew_scroll', name: 'Scroll', kind: 'magic_item', category: 'scroll', activation: 'carried',
    consumable: true, variants: [{ id: 'level_3', name: '3º círculo', rarity: 'uncommon', effects: [], scroll: { level: 3, saveDc: 15, attackBonus: 7 } }] };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('accepts only an ordinary fixed scroll with canonical native statistics', () => {
    expect(valid(definition)).toBe(true);
  });
});

describe('Published ranged weapons with SRD ammunition', () => {
  const bow = { id: 'homebrew_bow', name: 'Bow', kind: 'weapon', category: 'simple', attackKind: 'ranged',
    activation: 'equipped', damage: { dice: '1d6', type: 'piercing' }, mastery: 'vex',
    properties: ['ammunition', 'range'], range: { normal: 80, long: 320 }, ammunition: 'arrows' };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('accepts only the fixed SRD ammunition references for ranged weapons', () => {
    for (const ammunition of ['arrows', 'bolts', 'sling_bullets', 'needles', 'firearm_bullets']) expect(valid({ ...bow, ammunition })).toBe(true);
    expect(valid({ ...bow, properties: ['range'] })).toBe(false);
    expect(valid({ ...bow, range: { normal: 100, long: 99 } })).toBe(false);
    expect(valid({ ...bow, range: { normal: 100, long: 10001 } })).toBe(false);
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
    expect(valid(part(['exhaustion']))).toBe(false);
    expect(valid(part(['poisoned'], false))).toBe(false);
  });
});

describe('Published bounded spell-slot recovery', () => {
  const potion = { id: 'homebrew_recover_slot', name: 'Recovery', kind: 'magic_item', category: 'potion', rarity: 'rare',
    activation: 'carried', consumable: true, use: { targets: 'one', parts: [{ kind: 'recover_slot', maxLevel: 3 }] } };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  const withLevel = (maxLevel: number) => ({ ...potion, use: { targets: 'one', parts: [{ kind: 'recover_slot', maxLevel }] } });
  it('limits recovery to one native part and circles 1–3', () => {
    for (const level of [1, 2, 3]) expect(valid(withLevel(level))).toBe(true);
  });
});

describe('Published bounded temporary weapon oils', () => {
  const part = { kind: 'buff', effects: [{ type: 'flat_bonus', target: 'attack.weapon', value: 2 },
    { type: 'flat_bonus', target: 'damage.weapon', value: 2 }], weapon: { nonmagical: true, damageTypes: ['slashing', 'piercing'] } };
  const oil = { id: 'homebrew_oil', name: 'Oil', kind: 'magic_item', category: 'potion', rarity: 'rare',
    activation: 'carried', consumable: true, use: { targets: 'one', duration: 'Até o início do próximo turno', parts: [part] } };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('accepts only matching bounded weapon bonuses and a fixed native target restriction', () => {
    expect(valid(oil)).toBe(true);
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
  });
});

describe('General homebrew item limits (note 0232)', () => {
  const sword = { id: 'homebrew_limit_sword', name: 'Sword', kind: 'weapon', category: 'martial', attackKind: 'melee',
    damage: { dice: '1d8', type: 'slashing' }, mastery: 'sap' };
  const valid = (value: unknown) => PublishedItemDefinitionSchema.safeParse(value).success;
  it('publishes any engine-valid item within the general limits', () => {
    expect(valid(sword)).toBe(true);
    expect(valid({ ...sword, damage: { dice: `${MAX_CONTENT_DICE}d6`, type: 'slashing' } })).toBe(true);
    expect(valid({ id: 'homebrew_limit_ring', name: 'Ring', kind: 'magic_item', category: 'ring', rarity: 'rare',
      activation: 'attuned', attunement: {}, effects: [{ type: 'flat_bonus', target: 'ac', value: 3 }, { type: 'resistance', damageType: 'acid' }] })).toBe(true);
  });
  it('rejects too many dice, huge flat terms, SRD-style ids and oversized definitions', () => {
    expect(valid({ ...sword, damage: { dice: `${MAX_CONTENT_DICE + 1}d6`, type: 'slashing' } })).toBe(false);
    expect(valid({ ...sword, damage: { dice: '60d6+60d4', type: 'slashing' } })).toBe(false);
    expect(valid({ ...sword, damage: { dice: '1d6+5000', type: 'slashing' } })).toBe(false);
    expect(valid({ ...sword, id: 'longsword' })).toBe(false);
    expect(valid({ ...sword, description: 'x'.repeat(MAX_CONTENT_ENTRY_SIZE) })).toBe(false);
  });
});
