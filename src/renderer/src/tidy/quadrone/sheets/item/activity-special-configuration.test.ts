import { describe, expect, it } from 'vitest';
import type { TidySpecialActivityConfiguration as Special } from '../../host-api';
import { emptySpecial, validSpecialConfiguration, specialConfigurationLabels } from './activity-special-configuration';

describe('specialized activity profile declarations', () => {
  it('validates cast overrides and preserves zero-level spells', () => {
    const cast: Special = { kind: 'cast', spellId: 'fire_bolt', ability: 'int', level: 0, properties: ['vocal', 'somatic'], challenge: { override: true, attack: '@prof + @mod' } };
    expect(validSpecialConfiguration(cast, 'cast')).toBe(true);
    expect(specialConfigurationLabels(cast)).toContain('Círculo: 0');
    expect(validSpecialConfiguration({ ...cast, level: 10 }, 'cast')).toBe(false);
    expect(validSpecialConfiguration({ ...cast, properties: ['unknown'] }, 'cast')).toBe(false);
    expect(validSpecialConfiguration({ ...cast, challenge: { override: false, attack: '5' } }, 'cast')).toBe(false);
    expect(validSpecialConfiguration(cast, 'summon')).toBe(false);
  });
  it('requires mode-specific creature references and unique profile identities', () => {
    const summon: Special = { kind: 'summon', mode: 'direct', profiles: [{ id: 'wolf', name: 'Wolf', actorId: 'wolf', count: '2', minLevel: 1, maxLevel: 5 }], bonuses: { hp: '@prof' } };
    expect(validSpecialConfiguration(summon, 'summon')).toBe(true);
    expect(specialConfigurationLabels(summon)).toContain('Bônus de PV: @prof');
    expect(validSpecialConfiguration({ ...summon, mode: 'cr' }, 'summon')).toBe(false);
    expect(validSpecialConfiguration({ ...summon, profiles: [...summon.profiles, ...summon.profiles] }, 'summon')).toBe(false);
    expect(validSpecialConfiguration({ ...summon, profiles: [{ id: 'bad', name: 'Bad', actorId: 'wolf', count: '1', minLevel: 8, maxLevel: 2 }] }, 'summon')).toBe(false);
    expect(validSpecialConfiguration({ ...summon, profiles: [{ id: 'bad', name: 'Bad', actorId: 'wolf' }] }, 'summon')).toBe(false);
    expect(validSpecialConfiguration({ ...summon, mode: 'cr', profiles: [{ id: 'beast', name: 'Beast', cr: '@prof', count: '1', types: ['beast'] }] }, 'summon')).toBe(true);
  });
  it('supports transformation profiles and effect-form mode without creating actors', () => {
    expect(validSpecialConfiguration({ kind: 'transform', mode: 'cr', profiles: [{ id: 'form', name: 'Form', cr: '1/2', movement: ['swim'], sizes: ['med'] }] }, 'transform')).toBe(true);
    expect(validSpecialConfiguration({ kind: 'transform', mode: 'form', profiles: [], formless: true }, 'transform')).toBe(true);
    expect(validSpecialConfiguration({ kind: 'transform', mode: 'direct', profiles: [{ id: 'form', name: 'Form', actorId: 'bear', count: '2' }] }, 'transform')).toBe(false);
    expect(validSpecialConfiguration({ kind: 'transform', mode: 'cr', profiles: [{ id: 'form', name: 'Form', cr: '1', movement: ['invalid'] }] }, 'transform')).toBe(false);
  });
  it('keeps enchantment restrictions and teleport distances declarative', () => {
    const enchant: Special = { kind: 'enchant', self: true, categories: ['martial'], properties: ['fin'], allowMagical: false };
    expect(validSpecialConfiguration(enchant, 'enchant')).toBe(true);
    expect(validSpecialConfiguration({ ...enchant, categories: ['martial', 'martial'] }, 'enchant')).toBe(false);
    expect(validSpecialConfiguration({ kind: 'teleport', override: false }, 'teleport')).toBe(true);
    expect(validSpecialConfiguration({ kind: 'teleport', override: false, value: '30' }, 'teleport')).toBe(false);
    expect(validSpecialConfiguration({ kind: 'teleport', override: true, units: 'ft', value: '@prof * 10' }, 'teleport')).toBe(true);
    expect(validSpecialConfiguration({ kind: 'teleport', override: true, units: 'invalid' }, 'teleport')).toBe(false);
    expect(specialConfigurationLabels({ kind: 'teleport', override: true, units: 'ft' })).toContain('Teleporte: Distância ilimitada declarada');
    for (const kind of ['cast', 'summon', 'transform', 'enchant', 'teleport'] as const) expect(validSpecialConfiguration(emptySpecial(kind), kind)).toBe(true);
  });
});
