import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { CreatureSchema } from 'rules-engine/schemas';
import { npcDeclaredEffects } from './npc-declared-effects';

const original = loadSrdCompendium().creatures.find(creature => creature.id === 'goblin_warrior');
if (!original) throw new Error('Missing creature fixture');
const fixture = original;

describe('NPC declared effect presentation', () => {
  it('preserves direct declaration indices and attributes trait grants without inventing runtime toggles', () => {
    const creature = CreatureSchema.parse({ ...fixture,
      effects: [{ type: 'resistance', damageType: 'cold', when: { bloodied: true } }, { type: 'grant_sense', sense: 'darkvision', range: 60 }],
      traits: [{ id: 'ward', name: 'Ward', description: 'Example', effects: [{ type: 'immunity', damageType: 'fire' }] }],
    });
    const rows = npcDeclaredEffects(creature);
    expect(rows.map(row => row.index)).toEqual([0, 1, undefined]);
    expect(rows[0]?.row).toMatchObject({ category: 'passive', rulesReference: true, sourceLabel: 'Bloco' });
    expect(rows[0]?.row.changes?.[0]?.key).toBe('resistance');
    expect(rows[0]?.row.changes?.[0]?.value).toContain('Sangrando');
    expect(rows[0]?.row.pills).toContainEqual({ label: 'Condicional' });
    expect(rows[2]?.row).toMatchObject({ id: 'npc-trait-rule:ward', name: 'Ward', sourceLabel: 'Ward',
      changes: [{ key: 'immunity' }] });
    for (const { row } of rows) {
      expect(row.action).toBeUndefined();
      expect(row.toggleAction).toBeUndefined();
      expect(row.duplicateAction).toBeUndefined();
    }
  });
});
