import { describe, expect, it } from 'vitest';
import { checkSummonPicks, limbSevered, severedLimbOf, smallerSize, sortWithFollowers, splitHalves, splitTriggered, summonChoices } from '../../src/engine';
import { SummonSchema } from '../../src/schemas';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

const compendium = loadSrdCompendium();
const spell = (id: string) => {
  const s = compendium.spells.find((x) => x.id === id);
  if (!s?.summon) throw new Error(`sem invocação: ${id}`);
  return { ...s, summon: s.summon };
};
const item = (id: string) => {
  const i = compendium.items.find((x) => x.id === id);
  if (i?.kind !== 'magic_item') throw new Error(`sem item: ${id}`);
  return i;
};

describe('summons (note 0119)', () => {
  it('every summoned creature exists in the compendium', () => {
    const summons = [
      ...compendium.spells.flatMap((s) => (s.summon ? [s.summon] : [])),
      ...compendium.items.flatMap((i) => (i.kind === 'magic_item' ? [i.summon, ...i.variants.map((v) => v.summon)].flatMap((s) => (s ? [s] : [])) : [])),
    ];
    // 29 do compêndio e os 4 blocos dentro das magias (nota 0126).
    expect(summons.length).toBe(33);
    expect(summons.filter((s) => s.block).length).toBe(4);
    for (const s of summons) for (const o of s.options) expect(compendium.creatures.some((c) => c.id === o.monsterId), o.monsterId).toBe(true);
  });

  it('Find Familiar offers the CR 0 Beasts, one familiar at a time, vanishing at 0 HP', () => {
    const { summon } = spell('find_familiar');
    const ids = summon.options.map((o) => o.monsterId);
    expect(ids).toEqual(expect.arrayContaining(['bat', 'cat', 'frog', 'hawk', 'lizard', 'octopus', 'owl', 'rat', 'raven', 'spider', 'weasel']));
    for (const id of ids) expect(compendium.creatures.find((c) => c.id === id)).toMatchObject({ type: 'beast', cr: 0 });
    expect(summon).toMatchObject({ range: 10, initiative: 'own', vanish: true, unique: true });
    expect(checkSummonPicks(summonChoices(summon, 1, 1), ['cat'])).toEqual({ ok: true });
    expect(checkSummonPicks(summonChoices(summon, 1, 1), ['cat', 'owl'])).toMatchObject({ ok: false });
  });

  it('Animate Dead: one Skeleton or Zombie, two more per slot level above 3, mixed', () => {
    const { summon, level } = spell('animate_dead');
    expect(summonChoices(summon, 3, level)).toEqual([
      { monsterId: 'skeleton', count: 1 },
      { monsterId: 'zombie', count: 1 },
    ]);
    const at5 = summonChoices(summon, 5, level);
    expect(at5.map((c) => c.count)).toEqual([5, 5]);
    expect(checkSummonPicks(at5, ['skeleton', 'skeleton', 'zombie', 'zombie', 'zombie'])).toEqual({ ok: true });
    expect(checkSummonPicks(at5, ['skeleton', 'skeleton', 'zombie', 'zombie', 'zombie', 'zombie'])).toEqual({ ok: false, error: 'No máximo 5 criatura(s) com estas escolhas' });
  });

  it('Create Undead: Ghouls by slot, Ghasts and Wights from level 8, Mummies at 9', () => {
    const { summon, level } = spell('create_undead');
    expect(summonChoices(summon, 6, level)).toEqual([{ monsterId: 'ghoul', count: 3 }]);
    expect(summonChoices(summon, 7, level)).toEqual([{ monsterId: 'ghoul', count: 4 }]);
    expect(summonChoices(summon, 8, level)).toEqual([
      { monsterId: 'ghoul', count: 5 },
      { monsterId: 'ghast', count: 2 },
      { monsterId: 'wight', count: 2 },
    ]);
    const at9 = summonChoices(summon, 9, level);
    expect(at9).toEqual([
      { monsterId: 'ghoul', count: 6 },
      { monsterId: 'ghast', count: 3 },
      { monsterId: 'wight', count: 3 },
      { monsterId: 'mummy', count: 2 },
    ]);
    // Ghasts e Wights juntos, até três; com uma Mummy, até duas.
    expect(checkSummonPicks(at9, ['ghast', 'wight', 'wight'])).toEqual({ ok: true });
    expect(checkSummonPicks(at9, ['ghast', 'mummy', 'wight'])).toMatchObject({ ok: false });
    expect(checkSummonPicks(at9, ['lich'])).toEqual({ ok: false, error: 'Criatura fora das opções desta invocação' });
    expect(checkSummonPicks(at9, [])).toMatchObject({ ok: false });
  });

  it('items: the Figurines by variant, the Bag of Tricks by its color, uses by dawn as charges', () => {
    const figurine = item('figurine_of_wondrous_power');
    expect(figurine.variants.find((v) => v.id === 'golden_lions')?.summon).toMatchObject({ options: [{ monsterId: 'lion', count: 2 }], initiative: 'after', range: 60 });
    // A Ebony Fly usa um bloco que está no texto do item (21d).
    expect(figurine.variants.find((v) => v.id === 'ebony_fly')?.summon).toBeUndefined();
    const bag = item('bag_of_tricks');
    expect(bag.variants.map((v) => v.id)).toEqual(['gray', 'rust', 'tan']);
    expect(bag.variants[0]?.summon).toMatchObject({ random: true, range: 20 });
    expect(bag.charges).toMatchObject({ max: 3, regainDice: '3' });
    expect(item('elemental_gem')).toMatchObject({ consumable: true });
    expect(item('ring_of_djinni_summoning').summon).toMatchObject({ concentration: true, range: 120, options: [{ monsterId: 'djinni', count: 1 }] });
    expect(item('horn_of_valhalla').variants.map((v) => v.summon?.options[0]?.count)).toEqual([2, 3, 4, 5]);
  });

  it('rejects a random summon with counts and a repeated creature', () => {
    expect(SummonSchema.safeParse({ options: [{ monsterId: 'cat', count: 2 }], random: true, range: 10, initiative: 'own' }).success).toBe(false);
    expect(SummonSchema.safeParse({ options: [{ monsterId: 'cat', count: 1 }, { monsterId: 'cat', count: 1 }], range: 10, initiative: 'own' }).success).toBe(false);
  });

  it('Wild Companion: Find Familiar with a slot or a use of Wild Shape', () => {
    const druid = derive({
      steps: [
        { kind: 'species', speciesId: 'human' },
        { kind: 'background', backgroundId: 'sage', abilityIncreases: { wis: 2, con: 1 } },
        { kind: 'class_level', classId: 'druid' },
        { kind: 'class_level', classId: 'druid' },
      ],
    });
    const familiar = druid.spellcasting.castable.find((c) => c.spellId === 'find_familiar');
    expect(familiar).toMatchObject({ slots: true, free: { resourceId: 'wild_shape' } });
    // Só o Find Familiar: o Speak with Animals do Druidic segue pedindo espaço.
    expect(druid.spellcasting.castable.find((c) => c.spellId === 'speak_with_animals')?.free).toBeUndefined();
  });
});

describe('initiative with followers (note 0119)', () => {
  it('puts a follower right after its leader, in order of entry', () => {
    const order = sortWithFollowers([
      { tokenId: 'goblin', initiative: 12, modifier: 2 },
      { tokenId: 'lion', initiative: 15, modifier: 3, follows: 'wizard' },
      { tokenId: 'wizard', initiative: 15, modifier: 3 },
      { tokenId: 'orc', initiative: 15, modifier: 1 },
      { tokenId: 'lion2', initiative: 15, modifier: 3, follows: 'wizard' },
      { tokenId: 'snake', initiative: 1, modifier: 0, follows: 'lion' },
    ]);
    expect(order.map((c) => c.tokenId)).toEqual(['wizard', 'lion', 'snake', 'lion2', 'orc', 'goblin']);
  });

  it('a follower whose leader left goes by its own initiative; a cycle still enters', () => {
    expect(sortWithFollowers([{ tokenId: 'a', initiative: 5, modifier: 0, follows: 'gone' }, { tokenId: 'b', initiative: 10, modifier: 0 }]).map((c) => c.tokenId)).toEqual(['b', 'a']);
    expect(sortWithFollowers([{ tokenId: 'a', initiative: 5, modifier: 0, follows: 'b' }, { tokenId: 'b', initiative: 10, modifier: 0, follows: 'a' }]).map((c) => c.tokenId)).toEqual(['b', 'a']);
  });
});

describe('monsters that create creatures (note 0120)', () => {
  const split = { sizes: ['large' as const, 'medium' as const], minHp: 10, damageTypes: ['lightning' as const, 'slashing' as const] };

  it('Split: the type even when zeroed, or becoming Bloodied; 10+ HP and Large or Medium', () => {
    expect(splitTriggered(split, 'large', { max: 68, damage: 0 }, { max: 68, damage: 0 }, [{ type: 'slashing', amount: 0 }])).toBe(true);
    expect(splitTriggered(split, 'large', { max: 68, damage: 0 }, { max: 68, damage: 40 }, [{ type: 'fire', amount: 40 }])).toBe(true);
    expect(splitTriggered(split, 'large', { max: 68, damage: 40 }, { max: 68, damage: 45 }, [{ type: 'fire', amount: 5 }])).toBe(false);
    expect(splitTriggered(split, 'small', { max: 68, damage: 0 }, { max: 68, damage: 0 }, [{ type: 'slashing', amount: 0 }])).toBe(false);
    expect(splitTriggered(split, 'medium', { max: 68, damage: 50 }, { max: 68, damage: 60 }, [{ type: 'lightning', amount: 10 }])).toBe(false);
    expect(splitHalves('large', { max: 68, damage: 1 })).toEqual({ size: 'medium', hp: 33 });
    expect(splitHalves('tiny', { max: 10, damage: 0 })).toBeUndefined();
    expect(smallerSize('huge')).toBe('large');
  });

  it('Loathsome Limbs: Bloodied with 15+ of the type in the turn', () => {
    const traits = compendium.creatures.find((c) => c.id === 'troll')?.traits.map((t) => ({ name: t.name, effects: t.effects })) ?? [];
    const limb = severedLimbOf(traits);
    expect(limb).toMatchObject({ name: 'Loathsome Limbs', monsterId: 'troll_limb', damageType: 'slashing', min: 15 });
    if (!limb) return;
    expect(limbSevered(limb, { max: 94, damage: 50 }, { slashing: 15 })).toBe(true);
    expect(limbSevered(limb, { max: 94, damage: 50 }, { slashing: 14, fire: 30 })).toBe(false);
    expect(limbSevered(limb, { max: 94, damage: 40 }, { slashing: 40 })).toBe(false);
    expect(limbSevered(limb, { max: 94, damage: 94 }, { slashing: 40 })).toBe(false);
  });
});
