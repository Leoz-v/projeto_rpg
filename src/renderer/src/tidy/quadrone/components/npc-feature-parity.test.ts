import { describe, expect, it } from 'vitest';
import { npcFeatureActivation, npcFeatureAvailable, npcFeatureKey, npcFeatureReference, type NpcFeature } from './NpcStatblockTables';

const trait: NpcFeature = { id: 'same', name: 'Trait', description: 'Passive' };
const action: NpcFeature = { id: 'same', name: 'Attack', kind: 'attack', activation: 'action',
  toHit: 4, reach: 5, damage: [] };
const limited: NpcFeature = { id: 'limited', name: 'Limited', kind: 'text', activation: 'legendary', limit: { count: 2, per: 'day' } };
const resources = { uses: { spent: {}, lair: false }, canEdit: true, pending: false, onChange: () => {} };
const combat = { actionIds: ['same'], render: () => null };
describe('NPC statblock feature presentation', () => {
  it('does not collide trait and action identities or manufacture timing for a passive trait', () => {
    expect(npcFeatureKey(trait)).not.toBe(npcFeatureKey(action));
    expect(npcFeatureActivation(trait)).toBeUndefined();
    expect(npcFeatureActivation(action)).toBe('action');
  });
  it('only offers usable controls with an authoritative resource or execution route', () => {
    expect(npcFeatureAvailable(trait, resources, undefined, combat)).toBe(false);
    expect(npcFeatureAvailable(action, resources, undefined, combat)).toBe(true);
    expect(npcFeatureAvailable(action, resources, undefined)).toBe(false);
    expect(npcFeatureAvailable(action, { ...resources, pending: true }, undefined, combat)).toBe(false);
    expect(npcFeatureAvailable(action, { ...resources, canEdit: false }, undefined, combat)).toBe(false);
    expect(npcFeatureAvailable(limited, resources, 1)).toBe(true);
    expect(npcFeatureAvailable(limited, resources, 0)).toBe(false);
    expect(npcFeatureAvailable(limited, { ...resources, uses: { spent: { limited: 2 }, lair: false } }, 1)).toBe(false);
  });
  it('uses actual published reference data without inventing independent activities', () => {
    const reference = npcFeatureReference(action, 'npc', 'Actions');
    expect(reference).toMatchObject({ name: 'Attack', subtype: 'feat', reference: { assignmentId: npcFeatureKey(action) } });
    expect(reference.reference?.sidebar[0]?.rows).toContainEqual({ label: 'Acerto / CD', value: '+4' });
    expect(reference.activities).toBeUndefined();
  });
});
