import { describe, expect, it } from 'vitest';
import { CreatureSchema } from '../../src/schemas';
import { parseSpellBlockId, resolveCreature, spellBlockId } from '../../src/engine';
import { loadSrdCompendium } from '../../src/srd';

/** Os blocos dentro das magias (nota 0126), montados no círculo e com os números de quem conjura. */

const { creatures, spells } = loadSrdCompendium();
const block = (spellId: string, variantId: string | undefined, level: number, abilityModifier = 4) =>
  resolveCreature(creatures, spells, spellBlockId({ spellId, variantId, level, attackBonus: 7, saveDc: 15, abilityModifier }));

describe('spell blocks (note 0126)', () => {
  it('the id round trip, and the compendium monsters still resolve', () => {
    const params = { spellId: 'giant_insect', variantId: 'spider', level: 5, attackBonus: -1, saveDc: 13, abilityModifier: 3 };
    expect(parseSpellBlockId(spellBlockId(params))).toEqual(params);
    expect(parseSpellBlockId('wolf')).toBeUndefined();
    expect(resolveCreature(creatures, spells, 'wolf')?.name).toBe('Wolf');
    // Variante que falta ou não existe: sem bloco.
    expect(block('giant_insect', undefined, 4)).toBeUndefined();
    expect(block('giant_insect', 'beetle', 4)).toBeUndefined();
  });

  it('Giant Insect: AC, HP and damage by level, the variant actions, Multiattack of half the level', () => {
    const spider = block('giant_insect', 'spider', 6);
    expect(CreatureSchema.safeParse(spider).success).toBe(true);
    expect(spider).toMatchObject({ name: 'Giant Insect (Aranha)', size: ['large'], type: 'beast', ac: 17, hp: { average: 50 } });
    const jab = spider?.actions.find((a) => a.id === 'poison_jab');
    expect(jab).toMatchObject({ kind: 'attack', toHit: 7, damage: [{ dice: '1d6+9', type: 'piercing' }, { dice: '1d4', type: 'poison' }] });
    expect(spider?.actions.map((a) => a.id)).toEqual(['multiattack', 'poison_jab', 'web_bolt']);
    const multi = spider?.actions.find((a) => a.id === 'multiattack');
    expect(multi?.kind === 'text' ? multi.multiattack : undefined).toEqual({ options: [{ steps: [{ count: 3, actions: ['poison_jab', 'web_bolt'] }] }] });
    const centipede = block('giant_insect', 'centipede', 4);
    expect(centipede?.actions.find((a) => a.id === 'venomous_spew')).toMatchObject({ kind: 'save', dc: 15, ability: 'con', onFailConditions: ['poisoned'] });
    expect(block('giant_insect', 'wasp', 4)?.speed).toMatchObject({ walk: 40, climb: 40, fly: 40 });
    expect(centipede?.speed.fly).toBeUndefined();
  });

  it('Find Steed: the type and damage of the variant, flight from level 4, the long rest uses', () => {
    const fiend = block('find_steed', 'fiend', 2);
    expect(CreatureSchema.safeParse(fiend).success).toBe(true);
    expect(fiend).toMatchObject({ type: 'fiend', ac: 12, hp: { average: 25 } });
    expect(fiend?.speed.fly).toBeUndefined();
    expect(fiend?.actions.find((a) => a.id === 'otherworldly_slam')).toMatchObject({ damage: [{ dice: '1d8+2', type: 'necrotic' }] });
    expect(fiend?.actions.find((a) => a.id === 'fell_glare')).toMatchObject({ limit: { per: 'long_rest', count: 1 } });
    expect(fiend?.actions.some((a) => a.id === 'healing_touch')).toBe(false);
    expect(block('find_steed', 'celestial', 4)?.speed.fly).toBe(60);
  });

  it('Summon Dragon: the breath type of the variant, the resistances and the Multiattack', () => {
    const dragon = block('summon_dragon', 'fire', 7);
    expect(CreatureSchema.safeParse(dragon).success).toBe(true);
    expect(dragon).toMatchObject({ ac: 21, hp: { average: 70 } });
    expect(dragon?.actions.find((a) => a.id === 'breath_weapon')).toMatchObject({ kind: 'save', dc: 15, damage: [{ dice: '2d6', type: 'fire' }], onSuccess: 'half', area: { shape: 'cone', length: 30 } });
    expect(dragon?.actions.find((a) => a.id === 'rend')).toMatchObject({ damage: [{ dice: '1d6+11', type: 'piercing' }] });
    const multi = dragon?.actions.find((a) => a.id === 'multiattack');
    expect(multi?.kind === 'text' ? multi.multiattack?.options[0]?.steps : undefined).toEqual([{ count: 3, actions: ['rend'] }, { count: 1, actions: ['breath_weapon'] }]);
  });

  it('Animate Objects: HP and Slam by size, more dice per level above 5', () => {
    const medium = block('animate_objects', 'medium', 5);
    const huge = block('animate_objects', 'huge', 7, 4);
    expect(CreatureSchema.safeParse(huge).success).toBe(true);
    expect(medium).toMatchObject({ size: ['medium'], ac: 15, hp: { average: 10 } });
    expect(medium?.actions[0]).toMatchObject({ damage: [{ dice: '1d4+3', type: 'force' }] });
    expect(huge).toMatchObject({ size: ['huge'], hp: { average: 40 } });
    expect(huge?.actions[0]).toMatchObject({ damage: [{ dice: '4d12+7', type: 'force' }] });
    expect(block('animate_objects', 'large', 6, 3)?.actions[0]).toMatchObject({ damage: [{ dice: '3d6+6', type: 'force' }] });
  });
});
