import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { CreatureSchema } from 'rules-engine/schemas';
import { addNpcDraftFeature, duplicateNpcDraftFeature, npcDraftFeature, npcDraftFeatures, removeNpcDraftFeature } from './npc-statblock-draft';

const goblin = loadSrdCompendium().creatures.find(creature => creature.id === 'goblin_warrior');
const mage = loadSrdCompendium().creatures.find(creature => creature.id === 'mage');
if (!goblin || !mage) throw new Error('Missing fixture');
const fixture = goblin;
const mageFixture = mage;

describe('NPC statblock variant draft rows', () => {
  it('creates a valid feature in each native section without modifying the original', () => {
    const before = structuredClone(fixture);
    let draft = fixture;
    for (const section of ['traits', 'action', 'bonus_action', 'reaction', 'legendary'] as const) {
      const id = 'new_' + section;
      draft = addNpcDraftFeature(draft, section, id);
      expect(npcDraftFeatures(draft, section).some(row => row.feature.id === id)).toBe(true);
      expect(CreatureSchema.safeParse(draft).success).toBe(true);
      expect(addNpcDraftFeature(draft, section, id)).toBe(draft);
    }
    expect(fixture).toEqual(before);
  });

  it('duplicates structured data with new stable ids and removes only the selected draft row', () => {
    const source = fixture.actions.find(action => action.kind === 'attack');
    if (!source) throw new Error('Missing attack');
    const ref = { collection: 'actions' as const, id: source.id };
    const draft = duplicateNpcDraftFeature(fixture, ref, 'copy');
    const copy = npcDraftFeature(draft, { collection: 'actions', id: 'copy' });
    expect(copy).toEqual({ ...source, name: source.name + ' (cópia)', id: 'copy' });
    expect(copy).not.toBe(source);
    expect(removeNpcDraftFeature(draft, { collection: 'actions', id: 'copy' })).toEqual(fixture);
    expect(removeNpcDraftFeature(draft, { collection: 'traits', id: 'copy' })).toBe(draft);
    expect(duplicateNpcDraftFeature(draft, ref, 'copy')).toBe(draft);
  });

  it('does not duplicate a generic spellcasting source with repeated routes', () => {
    const source = mageFixture.actions.find(action => action.kind === 'spellcasting');
    if (!source) throw new Error('Missing spellcasting');
    expect(duplicateNpcDraftFeature(mageFixture, { collection: 'actions', id: source.id }, 'copy')).toBe(mageFixture);
  });
});
