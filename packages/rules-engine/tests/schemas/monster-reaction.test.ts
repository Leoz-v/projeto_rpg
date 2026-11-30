import { describe, expect, it } from 'vitest';
import { MonsterReactionSchema } from '../../src/schemas';
import { loadSrdCompendium } from '../../src/srd';

/** Reações dos monstros (nota 0095). */
describe('MonsterReactionSchema', () => {
  const ok = (r: unknown) => MonsterReactionSchema.safeParse(r).success;

  it('accepts the SRD shapes', () => {
    expect(ok({ trigger: 'melee_hit', acBonus: 3, then: { actionId: 'rapier', onlyOnMiss: true } })).toBe(true);
    expect(ok({ trigger: 'ally_hit', range: 5, acBonus: 5, untilNextTurn: true })).toBe(true);
    expect(ok({ trigger: 'roll', range: 30, rollBonus: 2 })).toBe(true);
    expect(ok({ trigger: 'hit', then: { actionId: 'antennae' } })).toBe(true);
  });

  it('refuses the incoherent ones', () => {
    expect(ok({ trigger: 'hit' })).toBe(false);
    expect(ok({ trigger: 'roll', range: 30 })).toBe(false);
    expect(ok({ trigger: 'roll', range: 30, rollBonus: 2, acBonus: 1 })).toBe(false);
    expect(ok({ trigger: 'hit', rollBonus: 2 })).toBe(false);
    expect(ok({ trigger: 'ally_hit', acBonus: 5 })).toBe(false);
    expect(ok({ trigger: 'hit', range: 5, acBonus: 5 })).toBe(false);
    expect(ok({ trigger: 'hit', then: { actionId: 'x' }, untilNextTurn: true })).toBe(false);
  });

  it('the follow-up actions exist in the block', () => {
    for (const creature of loadSrdCompendium().creatures) {
      for (const action of creature.actions) {
        if (action.kind !== 'text' || !action.reaction?.then) continue;
        const next = creature.actions.find((a) => a.id === action.reaction?.then?.actionId);
        expect(next?.kind, `${creature.id}/${action.id}`).toMatch(/^(attack|save)$/);
      }
    }
  });
});
