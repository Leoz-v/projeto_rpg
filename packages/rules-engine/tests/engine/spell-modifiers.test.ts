import { describe, expect, it } from 'vitest';
import { creatureD20 } from '../../src/engine/conditions';
import { hasUnsupportedCreatureEffect } from '../../src/engine/creature-effects';
import { conditionWard, retaliationApplies, withoutRevealed } from '../../src/engine/spell-modifiers';
import { EffectSchema, type Effect } from '../../src/schemas';
import { derive } from './helpers';

const FIENDS = ['fiend', 'undead'] as const;

describe('spell modifiers (note 0142)', () => {
  it('Faerie Fire: no benefit from Invisible', () => {
    const conditions = new Set(['invisible', 'poisoned'] as const);
    expect([...withoutRevealed(conditions, [{ type: 'revealed' }])]).toEqual(['poisoned']);
    expect([...withoutRevealed(conditions, [])]).toEqual(['invisible', 'poisoned']);
  });

  it('Faerie Fire on a character: Invisible gives no Advantage on its own rolls', () => {
    const conditions = { active: [{ condition: 'invisible' as const }], exhaustion: 0 };
    expect(derive({ conditions }).initiative.roll.mode).toBe('advantage');
    const outlined = derive({ conditions, adjustments: [{ id: 'ff', name: 'Faerie Fire', effects: [{ type: 'revealed' }] }] });
    expect(outlined.initiative.roll.mode).toBe('normal');
  });

  it('condition wards: by the creature type or by magic, never without knowing the origin', () => {
    const pfeg: Effect = { type: 'condition_ward', conditions: ['charmed', 'frightened'], from: [...FIENDS] };
    const fom: Effect = { type: 'condition_ward', conditions: ['paralyzed', 'restrained'], magical: true };
    expect(conditionWard([pfeg], 'frightened', { creatureType: 'fiend' })).toBe(pfeg);
    expect(conditionWard([pfeg], 'frightened', { creatureType: 'humanoid', magical: true })).toBeUndefined();
    expect(conditionWard([pfeg], 'paralyzed', { creatureType: 'fiend' })).toBeUndefined();
    expect(conditionWard([fom], 'paralyzed', { creatureType: 'humanoid', magical: true })).toBe(fom);
    expect(conditionWard([fom], 'restrained', { creatureType: 'beast' })).toBeUndefined();
    expect(conditionWard([fom], 'restrained', {})).toBeUndefined();
    expect(EffectSchema.safeParse({ type: 'condition_ward', conditions: ['charmed'] }).success).toBe(false);
  });

  it('Holy Aura: a melee hit by a Fiend or Undead; unknown range or type is a reminder', () => {
    const aura = { type: 'hit_retaliation' as const, from: [...FIENDS], ability: 'con' as const, conditions: ['blinded' as const] };
    expect(retaliationApplies(aura, { range: 'melee', attackerType: 'undead' })).toBe('yes');
    expect(retaliationApplies(aura, { range: 'ranged', attackerType: 'undead' })).toBe('no');
    expect(retaliationApplies(aura, { range: 'melee', attackerType: 'humanoid' })).toBe('no');
    expect(retaliationApplies(aura, { range: undefined, attackerType: 'fiend' })).toBe('unknown');
    expect(retaliationApplies(aura, { range: 'melee', attackerType: undefined })).toBe('unknown');
  });

  it('Ray of Enfeeblement on a monster: Strength attacks become a reminder, the rest still applies', () => {
    const effects: Effect[] = [
      { type: 'disadvantage', target: 'save.str' },
      { type: 'disadvantage', target: 'attack.all', when: { attackAbility: 'str' } },
      { type: 'damage_penalty', dice: '1d8' },
    ];
    expect(hasUnsupportedCreatureEffect(effects)).toBe(false);
    const ray = [{ name: 'Ray of Enfeeblement (Mago)', effects }];
    const attack = creatureD20({ label: 'Bônus de ataque', modifier: 4 }, { conditions: new Set(), exhaustion: 0 }, { kind: 'attack', attackKind: 'melee' }, {}, ray);
    expect(attack.input.mode).toBe('normal');
    expect(attack.reminders).toEqual(['Desvantagem possível: Ray of Enfeeblement (Mago) (ataque com Força)']);
    const save = creatureD20({ label: 'Salvaguarda', modifier: 2 }, { conditions: new Set(), exhaustion: 0 }, { kind: 'save', ability: 'str' }, {}, ray);
    expect(save.input.mode).toBe('disadvantage');
  });
});
