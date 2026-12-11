import { describe, expect, it } from 'vitest';
import { conditionPresentation, canChangeCondition } from './condition-presentation';

describe('native condition presentation', () => {
  it('shows explicit immunity sources and retains a pre-existing condition', () => {
    const state = conditionPresentation('poisoned', { active: [{ condition: 'poisoned' }], exhaustion: 0 },
      [{ condition: 'poisoned', sources: [{ name: 'Charm' }, { name: 'Charm' }] }], {});
    expect(state).toMatchObject({ active: true, immune: true, immunityLabel: 'Imunidade: Charm' });
    expect(canChangeCondition(state, {canEdit: true, isGm: false}, 'add')).toBe(false);
    expect(canChangeCondition(state, {canEdit: true, isGm: false}, 'remove')).toBe(true);
    expect(canChangeCondition(state, {canEdit: true, isGm: true}, 'add')).toBe(true);
    expect(canChangeCondition(state, {canEdit: false, isGm: true}, 'remove')).toBe(false);
  });
  it('uses only the stated expiry and visible token name', () => {
    const conditions = { active: [{ condition: 'blinded', until: { at: 'turn_start' as const, tokenId: 'hidden', round: 3 } }], exhaustion: 0 };
    expect(conditionPresentation('blinded', conditions, [], {}).duration).toBe('Início do turno · Fora da visão · Rodada 3');
    expect(conditionPresentation('blinded', conditions, [], { hidden: { name: 'Guard' } }).duration).toBe('Início do turno · Guard · Rodada 3');
    expect(conditionPresentation('incapacitated', conditions, [], {}).active).toBe(false);
  });
  it('keeps exhaustion and immunity independent, including GM overrides', () => {
    const state = conditionPresentation('exhaustion', { active: [], exhaustion: 2 }, [{ condition: 'exhaustion' }], {});
    expect(state.active).toBe(true);
    expect(canChangeCondition(state, {canEdit: true, isGm: false}, 'remove')).toBe(true);
    expect(canChangeCondition(state, {canEdit: true, isGm: false}, 'add')).toBe(false);
    expect(canChangeCondition({immune: false}, {canEdit: true, isGm: false}, 'add')).toBe(true);
  });
});
