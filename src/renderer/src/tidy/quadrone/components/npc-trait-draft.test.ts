import { describe, expect, it } from 'vitest';
import { CreatureSchema, EffectSchema } from 'rules-engine/schemas';
import { loadSrdCompendium } from 'rules-engine';
import { defaultNpcDraftEffect, npcDraftEffectPills, npcDraftEffectRows, npcEffectCategory, updateNpcDraftEffect, type NpcEffectCategory } from './npc-trait-draft';

const source = loadSrdCompendium().creatures.find(creature => creature.id === 'goblin_warrior');
if (!source) throw new Error('Missing creature fixture');
const fixture = source;

describe('NPC declared trait draft', () => {
  it('adds only supported, validated effect declarations for each contextual dialog', () => {
    const categories: NpcEffectCategory[] = ['senses', 'resistance', 'damageImmunity', 'conditionImmunity', 'vulnerability', 'damageModification'];
    for (const category of categories) {
      const effect = defaultNpcDraftEffect(category);
      expect(EffectSchema.safeParse(effect).success).toBe(true);
      expect(npcEffectCategory(effect)).toBe(category);
    }
    expect(EffectSchema.safeParse(defaultNpcDraftEffect('damageModification', true)).success).toBe(true);
  });

  it('updates only the chosen base declaration and preserves predicates, notes and unrelated effects', () => {
    const draft = CreatureSchema.parse({ ...fixture, effects: [
      { type: 'grant_sense', sense: 'darkvision', range: 60 },
      { type: 'resistance', damageType: 'fire', when: { bloodied: true }, note: 'Condicional' },
      { type: 'flat_bonus', target: 'ac', value: 2 },
    ] });
    const row = npcDraftEffectRows(draft, 'resistance')[0];
    if (!row || row.effect.type !== 'resistance') throw new Error('Missing resistance');
    const next = updateNpcDraftEffect(draft, row.index, { ...row.effect, damageType: 'cold' });
    expect(next.effects).toEqual([draft.effects[0], { ...row.effect, damageType: 'cold' }, draft.effects[2]]);
    expect(npcDraftEffectPills(next, 'resistance')[0]).toMatchObject({ label: expect.stringContaining('condicional'), title: expect.stringContaining('Condicional') });
    expect(updateNpcDraftEffect(next, row.index).effects).toEqual([draft.effects[0], draft.effects[2]]);
    expect(draft.effects[1]).toEqual(row.effect);
  });

  it('presents trait-granted senses with attribution without making those rows mutable here', () => {
    const draft = CreatureSchema.parse({ ...fixture, effects: [],
      traits: [{ id: 'watcher', name: 'Vigia', description: 'Observa.', effects: [{ type: 'grant_sense', sense: 'blindsight', range: 30 }] }] });
    expect(npcDraftEffectRows(draft, 'senses')).toHaveLength(0);
    expect(npcDraftEffectPills(draft, 'senses')).toEqual([expect.objectContaining({ value: 30, units: 'ft', title: 'Traço: Vigia' })]);
  });
});
