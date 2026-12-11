import { describe, expect, it } from 'vitest';
import { loadSrdCompendium, SpellPartSchema, type DerivedSheet } from 'rules-engine';
import { featureConditionReferences, spellConditionReferences } from './sheet-condition-reference';

describe('character item rule references', () => {
  it('projects Entangle’s typed save condition, not every phrase in the description', () => {
    const spell = loadSrdCompendium().spells.find(item => item.id === 'entangle');
    const entries = spellConditionReferences(spell?.resolution ?? []);
    expect(entries.map(({id, name, terms}) => ({id, name, terms}))).toEqual([{ id: 'restrained', name: 'Impedido', terms: ['restrained'] }]);
    expect(entries[0]?.summary).toContain('Destreza');
  });

  it('projects restoration choices and deduplicates direct and repeated conditions', () => {
    const parts = [
      SpellPartSchema.parse({ kind: 'save', ability: 'str', onSuccess: 'none', onFailConditions: ['restrained'], repeat: { at: 'turn_end', whileCondition: 'restrained' } }),
      SpellPartSchema.parse({ kind: 'cure', options: [{ label: 'Restaurar', conditions: ['poisoned'] }] }),
    ];
    expect(spellConditionReferences(parts).map(reference => reference.id)).toEqual(['restrained', 'poisoned']);
    expect(spellConditionReferences([])).toEqual([]);
  });

  it('matches resolved feature uses by kind, source ID and feature ID, not description words', () => {
    const source = { kind: 'class', id: 'paladin', name: 'Paladino' } as const;
    const alternate = { kind: 'subclass', id: 'paladin', name: 'Outra origem' } as const;
    const feature = { id: 'lay_on_hands', name: 'Lay On Hands', description: 'Mentions Restrained and Poisoned', effects: [] };
    const base = { id: 'lay_on_hands', name: 'Lay On Hands', targets: 'one', forbidHeavyArmor: false, source, originFeatureId: feature.id } as const;
    const sheet: Pick<DerivedSheet, 'features' | 'featureUses'> = {
      features: [{ source, feature }, { source: alternate, feature }],
      featureUses: [
        { ...base, parts: [{ kind: 'pool_restore', cost: 5, conditions: ['poisoned'] }] },
        { ...base, id: 'unowned', originFeatureId: undefined, parts: [{ kind: 'condition', conditions: ['restrained'] }] },
      ],
    };
    expect(Object.keys(featureConditionReferences(sheet))).toEqual([JSON.stringify(['class', 'paladin', feature.id])]);
    expect(featureConditionReferences(sheet)[JSON.stringify(['class', 'paladin', feature.id])]?.map(reference => reference.id)).toEqual(['poisoned']);
  });
});
