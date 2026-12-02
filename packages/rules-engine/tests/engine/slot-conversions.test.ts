import { describe, expect, it } from 'vitest';
import { recoverChosenSlots, recoverPactSlots, withCreatedSlot, withSpentSlot } from '../../src/engine/spell-slots';
import { EffectSchema } from '../../src/schemas/effect';

/** Recursos convertidos em espaços de magia (nota 0111). */

const wizard7 = { slots: [4, 3, 3, 1, 0, 0, 0, 0, 0] };
const warlock5 = { slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pactSlots: { count: 2, level: 3 } };

describe('recovering spell slots', () => {
  it('chosen slots: the sum of levels up to the budget, none above the maximum level, only spent ones', () => {
    const spent = { byLevel: { '1': 2, '2': 2, '4': 1 }, pact: 0 };
    expect(recoverChosenSlots(wizard7, spent, [2, 2], { budget: 4, maxSlotLevel: 5 })).toEqual({ ok: true, spent: { byLevel: { '1': 2 , '4': 1 }, pact: 0 } });
    expect(recoverChosenSlots(wizard7, spent, [4, 1], { budget: 4, maxSlotLevel: 5 })).toEqual({ ok: false, error: 'Os círculos somam 5; o limite é 4' });
    expect(recoverChosenSlots(wizard7, spent, [4], { budget: 9, maxSlotLevel: 3 })).toEqual({ ok: false, error: 'Nenhum espaço acima do 3º círculo' });
    expect(recoverChosenSlots(wizard7, spent, [1, 1, 1], { budget: 4, maxSlotLevel: 5 })).toEqual({ ok: false, error: 'Nenhum espaço de 1º círculo gasto para recuperar' });
    expect(recoverChosenSlots(wizard7, spent, [], { budget: 4, maxSlotLevel: 5 })).toEqual({ ok: false, error: 'Escolha os espaços para recuperar' });
  });

  it('Pact Magic: half the maximum (rounded up) or all', () => {
    expect(recoverPactSlots(warlock5, { byLevel: {}, pact: 2 }, 'half')).toEqual({ ok: true, spent: { byLevel: {}, pact: 1 }, recovered: 1 });
    expect(recoverPactSlots(warlock5, { byLevel: {}, pact: 2 }, 'all')).toEqual({ ok: true, spent: { byLevel: {}, pact: 0 }, recovered: 2 });
    expect(recoverPactSlots(warlock5, { byLevel: {}, pact: 0 }, 'half')).toEqual({ ok: false, error: 'Nenhum espaço da Magia de Pacto gasto' });
    expect(recoverPactSlots(wizard7, { byLevel: {}, pact: 0 }, 'all')).toEqual({ ok: false, error: 'Sem espaços da Magia de Pacto' });
  });

  it('created and spent slots', () => {
    expect(withCreatedSlot({ byLevel: {}, pact: 0, created: { '1': 1 } }, 1)).toEqual({ byLevel: {}, pact: 0, created: { '1': 2 } });
    expect(withSpentSlot({ byLevel: { '2': 1 }, pact: 0 }, { level: 2 })).toEqual({ byLevel: { '2': 2 }, pact: 0 });
    expect(withSpentSlot({ byLevel: {}, pact: 1 }, 'pact')).toEqual({ byLevel: {}, pact: 2 });
  });
});

describe('the new effect data', () => {
  it('create_slot and recover_slots take exactly one of their two forms', () => {
    const use = (part: unknown) => EffectSchema.safeParse({ type: 'feature_use', id: 'x', name: 'X', parts: [part] }).success;
    expect(use({ kind: 'create_slot', level: 1 })).toBe(true);
    expect(use({ kind: 'create_slot', perUse: { resource: 'wild_shape', levels: 2 } })).toBe(true);
    expect(use({ kind: 'create_slot' })).toBe(false);
    expect(use({ kind: 'create_slot', level: 1, perUse: { resource: 'wild_shape', levels: 2 } })).toBe(false);
    expect(use({ kind: 'recover_slots', pact: 'half' })).toBe(true);
    expect(use({ kind: 'recover_slots', levels: { byLevel: Array.from({ length: 20 }, () => 1) }, maxSlotLevel: 5 })).toBe(true);
    expect(use({ kind: 'recover_slots' })).toBe(false);
    expect(EffectSchema.safeParse({ type: 'slot_refund', maxSlotLevel: 4, die: 4 }).success).toBe(true);
    expect(EffectSchema.safeParse({ type: 'free_cast', resource: 'natural_recovery_spell', source: 'circle_of_the_land' }).success).toBe(true);
  });
});
