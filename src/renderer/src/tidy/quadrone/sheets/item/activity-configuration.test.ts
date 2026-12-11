import { describe, expect, it } from 'vitest';
import type { TidyActivityConfiguration } from '../../host-api';
import { validActivityConfiguration, activityConfigurationLabels } from './activity-configuration';
const config: TidyActivityConfiguration = {
  activation: { type: 'minute', value: 2, condition: 'Em combate' },
  range: { units: 'ft', value: '30' },
  target: { affects: { type: 'creature', count: '@abilities.wis.mod' }, template: { type: 'line', units: 'ft', size: '60', width: '5' }, prompt: true },
  consumption: [{ type: 'itemUses', value: '1' }, { type: 'spellSlots', target: 'spell3', value: '1' }],
};
describe('structured activity configuration', () => {
  it('retains formulas and multiple resource declarations without calculating them', () => {
    expect(validActivityConfiguration(config, 'cast')).toBe(true);
    expect(activityConfigurationLabels(config)).toContain('Alvos: @abilities.wis.mod · Criatura');
    expect(activityConfigurationLabels(config)).toContain('Consumo: Espaços de magia · 1 · spell3');
    expect(activityConfigurationLabels(config)).toContain('Área: Linha · 60 × 5 ft');
  });
  it('rejects invalid activation and distance combinations', () => {
    expect(validActivityConfiguration({ activation: { type: 'minute', value: 1.5 } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ activation: { type: 'action', value: 1 } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ range: { units: 'ft' } }, 'attack')).toBe(false);
    expect(validActivityConfiguration({ range: { units: 'touch', value: '5' } }, 'attack')).toBe(false);
    expect(validActivityConfiguration({ range: { units: 'touch' } }, 'attack')).toBe(true);
  });
  it('requires applicable area dimensions and refuses target overrides on forwards', () => {
    expect(validActivityConfiguration({ target: { template: { type: 'line', units: 'ft', size: '60' } } }, 'save')).toBe(false);
    expect(validActivityConfiguration({ target: { affects: { type: 'self', count: '2' } } }, 'heal')).toBe(false);
    expect(validActivityConfiguration(config, 'forward')).toBe(false);
    expect(validActivityConfiguration({ consumption: config.consumption ?? [] }, 'forward')).toBe(true);
  });
  it('validates recharge thresholds and ordered recovery profiles without altering live uses', () => {
    const limitedUses = { max: '@scale.fighter.uses', recovery: [
      { period: 'dawn', type: 'formula', formula: '1d6+1' },
      { period: 'recharge', type: 'recoverAll', formula: '5' },
      { period: 'lr', type: 'loseAll' },
      { period: '@scale.fighter.period', type: 'recoverAll' },
    ] };
    expect(validActivityConfiguration({ limitedUses }, 'utility')).toBe(true);
    expect(activityConfigurationLabels({ limitedUses })).toEqual(['Limite declarado de usos: @scale.fighter.uses', 'Recuperação: Amanhecer · Fórmula de recuperação · 1d6+1', 'Recuperação: Recarga (d6) · 5–6', 'Recuperação: Descanso longo · Perder tudo', 'Recuperação: @scale.fighter.period · Recuperar tudo']);
    for (const formula of ['1', '7', '1d6', '']) expect(validActivityConfiguration({ limitedUses: { max: '1', recovery: [{ period: 'recharge', type: 'recoverAll', formula }] } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ limitedUses: { max: '1', recovery: [{ period: 'recharge', type: 'formula', formula: '5' }] } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ limitedUses: { max: '1', recovery: [{ period: 'lr', type: 'formula' }] } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ limitedUses: { max: '1', recovery: [{ period: 'lr', type: 'loseAll', formula: '1' }] } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ limitedUses: { max: '1', recovery: [{ period: 'unknown', type: 'recoverAll' }] } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ limitedUses: { max: '', recovery: [] } }, 'utility')).toBe(false);
  });
  it('restricts level scaling to spell slots and preserves opaque formulas', () => {
    const scaling = { consumptionScaling: { allowed: true, max: '@prof' }, consumption: [
      { type: 'itemUses', value: '1', scaling: { mode: 'amount', formula: '2' } },
      { type: 'spellSlots', value: '1', scaling: { mode: 'level' } },
    ] };
    expect(validActivityConfiguration(scaling, 'cast')).toBe(true);
    expect(activityConfigurationLabels(scaling)).toContain('Escalonamento: Permitido · Máximo: @prof');
    expect(activityConfigurationLabels(scaling)).toContain('Escala do consumo: Círculo de magia');
    expect(validActivityConfiguration({ consumption: [{ type: 'itemUses', value: '1', scaling: { mode: 'level' } }] }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ consumptionScaling: { allowed: false, max: '3' } }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ consumptionScaling: { allowed: true } }, 'forward')).toBe(true);
    expect(validActivityConfiguration({ consumption: [{ type: 'itemUses', value: '1', scaling: { mode: 'amount', formula: ' ' } }] }, 'utility')).toBe(false);
  });
  it('validates duration and concentration declarations without runtime state', () => {
    const duration = { units: 'minute', value: '@prof', concentration: true, override: true };
    expect(validActivityConfiguration({ duration }, 'cast')).toBe(true);
    expect(activityConfigurationLabels({ duration })).toContain('Duração: @prof · Minuto · Concentração · Sobrescrever duração do item');
    expect(validActivityConfiguration({ duration: { units: 'inst' } }, 'attack')).toBe(true);
    expect(validActivityConfiguration({ duration: { units: 'inst', value: '1' } }, 'attack')).toBe(false);
    expect(validActivityConfiguration({ duration: { units: 'minute' } }, 'cast')).toBe(false);
    expect(validActivityConfiguration({ duration }, 'forward')).toBe(false);
  });
  it('checks visibility level boundaries and labels restrictions without hiding activities', () => {
    const visibility = { identifier: 'wizard', minLevel: 0, maxLevel: 3, requireAttunement: true, requireMagic: true };
    expect(validActivityConfiguration({ visibility }, 'cast')).toBe(true);
    expect(activityConfigurationLabels({ visibility })).toContain('Visibilidade declarada: wizard · Nível: 0–3 · Sintonização · Magia');
    expect(validActivityConfiguration({ visibility: { minLevel: 4, maxLevel: 3 } }, 'cast')).toBe(false);
    expect(validActivityConfiguration({ visibility: { minLevel: -1 } }, 'cast')).toBe(false);
    expect(validActivityConfiguration({ visibility: { maxLevel: 1.5 } }, 'cast')).toBe(false);
  });
  it('links only unique same-item effect definitions with valid level bounds', () => {
    const effects = [{ id: 'one', name: 'Bless' }, { id: 'two', name: 'Shield', disabled: true }];
    const appliedEffects = [{ effectId: 'one', minLevel: 1, maxLevel: 4 }, { effectId: 'two' }];
    expect(validActivityConfiguration({ appliedEffects }, 'cast', effects)).toBe(true);
    expect(activityConfigurationLabels({ appliedEffects }, effects)).toEqual(['Efeito declarado: Bless · Nível: 1–4', 'Efeito declarado: Shield']);
    expect(validActivityConfiguration({ appliedEffects }, 'cast', [])).toBe(false);
    expect(validActivityConfiguration({ appliedEffects }, 'cast', [...effects, effects[0]!])).toBe(false);
    expect(validActivityConfiguration({ appliedEffects: [appliedEffects[0]!, appliedEffects[0]!] }, 'cast', effects)).toBe(false);
    expect(validActivityConfiguration({ appliedEffects: [{ effectId: 'one', minLevel: 5, maxLevel: 2 }] }, 'cast', effects)).toBe(false);
    expect(validActivityConfiguration({ appliedEffects }, 'forward', effects)).toBe(false);
    expect(activityConfigurationLabels({ appliedEffects: [{ effectId: 'gone' }] }, effects)).toEqual(['Efeito declarado: gone (indisponível)']);
  });
  it('rejects unknown or blank costs without treating missing metadata as zero', () => {
    expect(validActivityConfiguration({ consumption: [{ type: 'custom', value: '1' }] }, 'utility')).toBe(false);
    expect(validActivityConfiguration({ consumption: [{ type: 'itemUses', value: ' ' }] }, 'utility')).toBe(false);
    expect(validActivityConfiguration(undefined, 'utility')).toBe(true);
    expect(activityConfigurationLabels(undefined)).toEqual([]);
  });
});
