import { describe, expect, it } from 'vitest';
import type { DerivedSheet } from 'rules-engine';
import type { SessionAdjustment, SessionCharacter } from '../../../shared/protocol';
import { removableSpellGrant } from './character-spell-grants';

const grant: SessionAdjustment = { id: 'grant-uuid', name: 'Compêndio: Light', gmManual: true,
  effects: [{ type: 'grant_spell', spellId: 'light', ability: 'int', uses: 'at_will' }] };
const row = { id: 'light', sourceKey: 'spell:grant:Compêndio: Light', sourceLabel: grant.name };
const derived = (id = 'adjustment_1', kind: 'adjustment' | 'item' = 'adjustment') => ({
  granted: [{ spellId: 'light', source: { id, kind, name: grant.name } }],
}) as DerivedSheet['spellcasting'];
const character = (adjustments: SessionAdjustment[]) => ({ adjustments }) as SessionCharacter;

describe('removable spell grants', () => {
  it('resolves the original UUID for the grant, not a generated source ID', () => {
    expect(removableSpellGrant(character([grant]), derived(), row)).toBe(grant.id);
    expect(removableSpellGrant(character([{ ...grant, id: 'other', name: 'Other' }, grant]), derived('adjustment_2'), row)).toBe(grant.id);
  });
  it('does not remove class, item, mixed, linked, disabled or mismatched sources', () => {
    expect(removableSpellGrant(character([grant]), derived(), { ...row, sourceKey: 'spell:class:wizard' })).toBeUndefined();
    expect(removableSpellGrant(character([grant]), derived('adjustment_1', 'item'), row)).toBeUndefined();
    expect(removableSpellGrant(character([{ ...grant, effects: [...grant.effects, { type: 'flat_bonus', target: 'ac', value: 1 }] }]), derived(), row)).toBeUndefined();
    expect(removableSpellGrant(character([{ ...grant, weapon: 'weapon-id' }]), derived(), row)).toBeUndefined();
    expect(removableSpellGrant(character([{ ...grant, effects: [], suspendedEffects: grant.effects }]), derived(), row)).toBeUndefined();
    expect(removableSpellGrant(character([grant]), derived('adjustment_9'), row)).toBeUndefined();
    expect(removableSpellGrant(character([grant]), derived(), { ...row, id: 'fireball' })).toBeUndefined();
  });
});
