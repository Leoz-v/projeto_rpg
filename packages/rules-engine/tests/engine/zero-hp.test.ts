import { describe, expect, it } from 'vitest';
import { zeroHpDc } from '../../src/engine/death';
import { EffectSchema } from '../../src/schemas/effect';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

/** Usos ao cair a 0 PV: Relentless Endurance e Relentless Rage (docs/effects-spec.md 3.39; nota 0089). */

describe('zero_hp', () => {
  it('reads the effect; the save step defaults to 0', () => {
    const base = { type: 'zero_hp', id: 'x', name: 'X', resource: 'r', hp: 1 };
    expect(EffectSchema.safeParse(base).success).toBe(true);
    expect(EffectSchema.parse({ ...base, save: { ability: 'con', dc: 10 } })).toMatchObject({ save: { step: 0 } });
    expect(EffectSchema.safeParse({ ...base, resource: undefined }).success).toBe(false);
  });

  it('the DC grows by the step for each use spent since the rest, up to 30', () => {
    expect(zeroHpDc({ dc: 10, step: 5 }, 0)).toBe(10);
    expect(zeroHpDc({ dc: 10, step: 5 }, 2)).toBe(20);
    expect(zeroHpDc({ dc: 10, step: 5 }, 9)).toBe(30);
  });

  it('the sheet resolves the HP by the level of the source; a later one with the same id replaces', () => {
    const effect = { type: 'zero_hp', id: 'x', name: 'X', resource: 'r', hp: { perLevel: 2 }, save: { ability: 'con', dc: 10, step: 5 }, whileFeature: 'rage' };
    const sheet = derive({ adjustments: [{ id: 'a', name: 'Teste', effects: [{ ...effect, hp: 1 }, effect] }] });
    expect(sheet.zeroHp).toEqual([{ id: 'x', name: 'X', resourceId: 'r', hp: 2 * sheet.level, save: { ability: 'con', dc: 10, step: 5 }, whileFeature: 'rage', source: expect.anything() as unknown }]);
  });

  it('Relentless Endurance (Orc) and Relentless Rage (Barbarian 11) in the SRD', () => {
    const srd = loadSrdCompendium();
    expect(JSON.stringify(srd.species.find((s) => s.id === 'orc'))).toContain('"type":"zero_hp","id":"relentless_endurance","name":"Relentless Endurance","resource":"relentless_endurance","hp":1');
    const barbarian = JSON.stringify(srd.classes.find((c) => c.id === 'barbarian'));
    expect(barbarian).toContain('"type":"zero_hp","id":"relentless_rage","name":"Relentless Rage","resource":"relentless_rage","hp":{"perLevel":2},"save":{"ability":"con","dc":10,"step":5},"whileFeature":"rage"');
    expect(barbarian).toContain('"id":"relentless_rage","name":"Relentless Rage (usos até o descanso)","max":20,"recharge":"short_rest"');
  });
});
