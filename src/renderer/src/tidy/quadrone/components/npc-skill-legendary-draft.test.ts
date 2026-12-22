import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { CreatureSchema } from 'rules-engine/schemas';
import { npcDraftSkillRows } from './NpcSkillsCard';
import { legendaryPools, setNpcResistanceLimit, LEGENDARY_RESISTANCE_ID } from './NpcLegendaries';

const source = loadSrdCompendium().creatures.find(creature => creature.id === 'aboleth');
if (!source) throw new Error('Missing Aboleth fixture');
const fixture = source;

describe('NPC skill and resource draft', () => {
  it('lists every skill, preserving explicit zero and negative totals and previewing base changes', () => {
    const draft = { ...fixture, abilities: { ...fixture.abilities, dex: 18 }, skills: { ...fixture.skills, acrobatics: 0, stealth: -2 } };
    const rows = npcDraftSkillRows(draft);
    expect(rows).toHaveLength(18);
    expect(rows.find(row => row.key === 'acrobatics')).toMatchObject({ bonus: 0, listed: true });
    expect(rows.find(row => row.key === 'stealth')).toMatchObject({ bonus: -2, listed: true });
    expect(rows.find(row => row.key === 'sleight_of_hand')).toMatchObject({ bonus: 4, listed: false });
    expect(rows.find(row => row.key === 'perception')).toMatchObject({ passive: fixture.passivePerception });
  });

  it('calculates declared training and configured ability without overriding published totals', () => {
    const draft = CreatureSchema.parse({ ...fixture, cr: 5, abilities: { ...fixture.abilities, wis: 18 },
      skills: { acrobatics: 0 }, skillProficiencies: { acrobatics: 2, stealth: 2, arcana: 0.5, perception: 0 },
      skillAbilities: { stealth: 'wis', arcana: 'wis' } });
    const rows = npcDraftSkillRows(draft);
    expect(rows.find(row => row.key === 'acrobatics')).toMatchObject({ bonus: 0, proficiency: 2, listed: true });
    expect(rows.find(row => row.key === 'stealth')).toMatchObject({ bonus: 10, proficiency: 2, ability: 'wis', listed: true });
    expect(rows.find(row => row.key === 'arcana')).toMatchObject({ bonus: 5, proficiency: 0.5 });
    expect(rows.find(row => row.key === 'perception')).toMatchObject({ bonus: 4, proficiency: 0, listed: false, passive: fixture.passivePerception });
    expect(rows.find(row => row.key === 'athletics')?.proficiency).toBeUndefined();
    expect(CreatureSchema.safeParse({ ...draft, skillProficiencies: { arcana: 3 } }).success).toBe(false);
  });

  it('updates only the canonical resistance limit, preserving other trait data and usage cadence', () => {
    const original = fixture.traits.find(trait => trait.id === LEGENDARY_RESISTANCE_ID);
    if (!original) throw new Error('Missing resistance');
    const changed = setNpcResistanceLimit(fixture, 5, 6);
    expect(changed.traits.find(trait => trait.id === original.id)).toEqual({ ...original, limit: { per: 'day', count: 5, lairCount: 6 } });
    expect(changed.traits.filter(trait => trait.id !== original.id)).toEqual(fixture.traits.filter(trait => trait.id !== original.id));
    expect(CreatureSchema.safeParse(changed).success).toBe(true);
    expect(legendaryPools(fixture).find(pool => pool.id === original.id)?.max).not.toBe(5);
  });

  it('adds a real resistance trait only on request and never converts a recharge limit', () => {
    const without = { ...fixture, traits: fixture.traits.filter(trait => trait.id !== LEGENDARY_RESISTANCE_ID) };
    const added = setNpcResistanceLimit(without, 1);
    expect(CreatureSchema.safeParse(added).success).toBe(true);
    expect(added.traits).toHaveLength(without.traits.length + 1);
    const recharge = CreatureSchema.parse({ ...without, traits: [...without.traits,
      { id: LEGENDARY_RESISTANCE_ID, name: 'Resistance', description: 'Recharge', limit: { recharge: 5 } }] });
    expect(setNpcResistanceLimit(recharge, 3)).toBe(recharge);
  });
});
