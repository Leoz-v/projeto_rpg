import { describe, expect, it } from 'vitest';
import type { TidyActivityRollConfiguration as Roll } from '../../host-api';
import { emptyRoll, validRollConfiguration, rollConfigurationLabels } from './activity-roll-configuration';

describe('specialized activity roll declarations', () => {
  it('validates attack classification, critical thresholds and multiple typed parts', () => {
    const attack: Roll = { kind: 'attack', ability: 'str', attackType: 'melee', classification: 'weapon', criticalThreshold: 19, includeBase: true, parts: [{ formula: '1d8 + @mod', types: ['slashing'] }, { formula: '2d6', types: ['fire'], scaling: { mode: 'whole', dice: 1 } }] };
    expect(validRollConfiguration(attack, 'attack')).toBe(true);
    expect(rollConfigurationLabels(attack)).toContain('Dano declarado: 1d8 + @mod · Cortante');
    expect(validRollConfiguration({ ...attack, criticalThreshold: 21 }, 'attack')).toBe(false);
    expect(validRollConfiguration({ ...attack, classification: 'unknown' }, 'attack')).toBe(false);
    expect(validRollConfiguration(attack, 'save')).toBe(false);
  });
  it('accepts multiple save abilities and validates DC mode and success damage', () => {
    const save: Roll = { kind: 'save', abilities: ['dex', 'con'], dc: { calculation: 'custom', formula: '8 + @prof' }, onSave: 'half', visible: false, parts: [] };
    expect(validRollConfiguration(save, 'save')).toBe(true);
    expect(rollConfigurationLabels(save)).toContain('CD declarada: 8 + @prof');
    expect(rollConfigurationLabels(save)).toContain('Exibir CD: Não');
    expect(validRollConfiguration({ ...save, abilities: ['dex', 'dex'] }, 'save')).toBe(false);
    expect(validRollConfiguration({ ...save, dc: { calculation: 'spellcasting', formula: '12' } }, 'save')).toBe(false);
    expect(validRollConfiguration({ ...save, dc: { calculation: 'custom' } }, 'save')).toBe(false);
    expect(validRollConfiguration({ ...save, onSave: 'double' }, 'save')).toBe(false);
  });
  it('separates damage and healing types and checks scaling data', () => {
    expect(validRollConfiguration({ kind: 'heal', part: { formula: '1d8', types: ['temphp'] } }, 'heal')).toBe(true);
    expect(validRollConfiguration({ kind: 'heal', part: { formula: '1d8', types: ['fire'] } }, 'heal')).toBe(false);
    expect(validRollConfiguration({ kind: 'heal', part: { formula: '1d8', types: ['healing', 'temphp'] } }, 'heal')).toBe(false);
    expect(validRollConfiguration({ kind: 'damage', parts: [{ formula: '1d6', types: ['force'], scaling: { mode: 'half', dice: -1 } }] }, 'damage')).toBe(false);
    expect(validRollConfiguration({ kind: 'damage', parts: [{ formula: ' ', types: ['force'] }] }, 'damage')).toBe(false);
  });
  it('preserves tool references and custom check formulas without executing them', () => {
    const check: Roll = { kind: 'check', ability: 'dex', associated: ['slt', 'tool:thieves'], dc: { calculation: 'wis' }, bonus: '@prof' };
    expect(validRollConfiguration(check, 'check')).toBe(true);
    expect(rollConfigurationLabels(check)).toContain('Perícias / ferramentas: Prestidigitação, tool:thieves');
    expect(validRollConfiguration({ ...check, associated: ['slt', 'slt'] }, 'check')).toBe(false);
    expect(validRollConfiguration(undefined, 'utility')).toBe(true);
    for (const kind of ['attack', 'save', 'damage', 'heal', 'check'] as const) expect(validRollConfiguration(emptyRoll(kind), kind)).toBe(true);
  });
});
