import type { TidyActivityConfiguration, TidyItemEffect } from '../../host-api';
import { validRollConfiguration, rollConfigurationLabels } from './activity-roll-configuration';
import { validSpecialConfiguration, specialConfigurationLabels } from './activity-special-configuration';

// Canonical configuration keys from DND5E config at 1e7d2d8.
export const ACTIVATION = { action: 'Ação', bonus: 'Ação bônus', reaction: 'Reação', minute: 'Minuto', hour: 'Hora', day: 'Dia', longRest: 'Descanso longo', shortRest: 'Descanso curto', encounter: 'Encontro', turnStart: 'Início do turno', turnEnd: 'Fim do turno', legendary: 'Ação lendária', mythic: 'Ação mítica', lair: 'Ação de covil', crew: 'Tripulação', special: 'Especial' } as const;
export const DISTANCE = { ft: 'ft', mi: 'mi', m: 'm', km: 'km' } as const;
export const RANGE = { ...DISTANCE, self: 'Pessoal', touch: 'Toque', spec: 'Especial', any: 'Qualquer distância' } as const;
export const AFFECTS = { self: 'Próprio', ally: 'Aliado', enemy: 'Inimigo', creature: 'Criatura', object: 'Objeto', space: 'Espaço', creatureOrObject: 'Criatura ou objeto', any: 'Qualquer alvo', willing: 'Criatura voluntária' } as const;
export const AREA = { circle: 'Círculo', cone: 'Cone', cube: 'Cubo', cylinder: 'Cilindro', line: 'Linha', radius: 'Emanação', ring: 'Anel', sphere: 'Esfera', square: 'Quadrado', wall: 'Parede' } as const;
export const CONSUMPTION = { activityUses: 'Usos da atividade', itemUses: 'Usos do item', itemQuantity: 'Unidades do item', material: 'Material', resource: 'Recurso da ficha', hitDice: 'Dados de vida', spellSlots: 'Espaços de magia', attribute: 'Atributo' } as const;
// Upstream UsesField recovery profiles and ActivitySheet consumption scaling.
export const RECOVERY_PERIOD = { lr: 'Descanso longo', sr: 'Descanso curto', day: 'Dia', dawn: 'Amanhecer', dusk: 'Anoitecer', initiative: 'Iniciativa', turnStart: 'Início do turno', turnEnd: 'Fim do turno', turn: 'Turno', recharge: 'Recarga (d6)' } as const;
export const RECOVERY_TYPE = { recoverAll: 'Recuperar tudo', loseAll: 'Perder tudo', formula: 'Fórmula de recuperação' } as const;
export const SCALING_MODE = { amount: 'Quantidade', level: 'Círculo de magia' } as const;
export const RECHARGE_THRESHOLD = { '2': '2–6', '3': '3–6', '4': '4–6', '5': '5–6', '6': '6' } as const;
export const DURATION_SCALAR = { turn: 'Turno', round: 'Rodada', minute: 'Minuto', hour: 'Hora', day: 'Dia', month: 'Mês', year: 'Ano' } as const;
export const DURATION = { inst: 'Instantânea', ...DURATION_SCALAR, disp: 'Até dissipar', dstr: 'Até dissipar ou ativar', perm: 'Permanente', spec: 'Especial' } as const;
export const scalarDuration = (units: string): boolean => Object.hasOwn(DURATION_SCALAR, units);
export const scalarActivation = (type: string): boolean => ['minute', 'hour', 'day', 'legendary', 'mythic', 'crew'].includes(type);
export const scalarRange = (units: string): boolean => Object.hasOwn(DISTANCE, units);
export const areaWidth = (type: string): boolean => ['line', 'ring', 'wall'].includes(type);
export const areaHeight = (type: string): boolean => ['cylinder', 'ring', 'wall'].includes(type);
const label = (choices: Readonly<Record<string, string>>, key: string): string => Object.hasOwn(choices, key) ? choices[key] ?? key : key;
const expression = (value: string | undefined): boolean => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
const optionalExpression = (value: string | undefined): boolean => value === undefined || expression(value);

/** Validate shape only. Formulas and actor references are opaque to the sheet. */
function validLevelRange(min: number | undefined, max: number | undefined): boolean {
  return (min === undefined || (Number.isSafeInteger(min) && min >= 0)) &&
    (max === undefined || (Number.isSafeInteger(max) && max >= 0)) &&
    (min === undefined || max === undefined || min <= max);
}

export function availableEffectDefinitions(effects: readonly TidyItemEffect[]): TidyItemEffect[] {
  return effects.filter(effect => !!effect.id && effects.filter(other => other.id === effect.id).length === 1);
}

export function validActivityConfiguration(configuration: TidyActivityConfiguration | undefined, type: string, effects?: readonly TidyItemEffect[]): boolean {
  if (!configuration) return true;
  if (!validRollConfiguration(configuration.roll, type) || !validSpecialConfiguration(configuration.special, type)) return false;
  const { activation, range, target, consumption, consumptionScaling, limitedUses, duration, visibility, appliedEffects } = configuration;
  if (activation && (!Object.hasOwn(ACTIVATION, activation.type) ||
    (scalarActivation(activation.type) ? !Number.isSafeInteger(activation.value) || (activation.value ?? -1) < 0 : activation.value !== undefined))) return false;
  if (type === 'forward' && (range || target || duration || appliedEffects?.length)) return false;
  if (duration && (!Object.hasOwn(DURATION, duration.units) ||
    (scalarDuration(duration.units) ? !expression(duration.value) : duration.value !== undefined) ||
    (duration.concentration !== undefined && typeof duration.concentration !== 'boolean') ||
    (duration.override !== undefined && typeof duration.override !== 'boolean'))) return false;
  if (visibility && (!validLevelRange(visibility.minLevel, visibility.maxLevel) ||
    !optionalExpression(visibility.identifier) ||
    [visibility.requireAttunement, visibility.requireIdentification, visibility.requireMagic].some(value => value !== undefined && typeof value !== 'boolean'))) return false;
  if (appliedEffects) {
    const available = effects === undefined ? undefined : availableEffectDefinitions(effects);
    const ids = new Set<string>();
    for (const row of appliedEffects) {
      if (!expression(row.effectId) || ids.has(row.effectId) || !validLevelRange(row.minLevel, row.maxLevel) ||
        (available && !available.some(effect => effect.id === row.effectId))) return false;
      ids.add(row.effectId);
    }
  }
  if (range && (!Object.hasOwn(RANGE, range.units) ||
    (scalarRange(range.units) ? !expression(range.value) : range.value !== undefined))) return false;
  if (target?.affects && (!Object.hasOwn(AFFECTS, target.affects.type) ||
    (target.affects.type === 'self' ? target.affects.count !== undefined : !optionalExpression(target.affects.count)))) return false;
  const area = target?.template;
  if (area && (!Object.hasOwn(AREA, area.type) || !scalarRange(area.units) || !expression(area.size) ||
    (areaWidth(area.type) ? !expression(area.width) : area.width !== undefined) ||
    (areaHeight(area.type) ? !expression(area.height) : area.height !== undefined))) return false;
  if (consumptionScaling && (typeof consumptionScaling.allowed !== 'boolean' ||
    (consumptionScaling.allowed ? !optionalExpression(consumptionScaling.max) : consumptionScaling.max !== undefined))) return false;
  if (limitedUses && (!expression(limitedUses.max) || !limitedUses.recovery.every(row => {
    if (!Object.hasOwn(RECOVERY_PERIOD, row.period) && !/^@scale\.[\w-]+\.[\w-]+$/.test(row.period)) return false;
    if (row.period === 'recharge') return row.type === 'recoverAll' && Object.hasOwn(RECHARGE_THRESHOLD, row.formula ?? '');
    if (!Object.hasOwn(RECOVERY_TYPE, row.type)) return false;
    return row.type === 'formula' ? expression(row.formula) : row.formula === undefined;
  }))) return false;
  return !consumption || consumption.every(row => Object.hasOwn(CONSUMPTION, row.type) && expression(row.value) && optionalExpression(row.target) &&
    (!row.scaling || ((row.scaling.mode === 'amount' || (row.scaling.mode === 'level' && row.type === 'spellSlots')) && optionalExpression(row.scaling.formula))));
}

export function activityConfigurationLabels(config: TidyActivityConfiguration | undefined, effects: readonly TidyItemEffect[] = []): string[] {
  if (!config) return [];
  const result: string[] = [...rollConfigurationLabels(config.roll), ...specialConfigurationLabels(config.special)];
  if (config.activation) {
    const a = config.activation;
    result.push(['Ativação: ' + label(ACTIVATION, a.type), a.value, a.condition].filter(value => value !== undefined && value !== '').join(' · '));
  }
  if (config.duration) {
    const duration = config.duration;
    result.push('Duração: ' + [duration.value, label(DURATION, duration.units), duration.special, duration.concentration === true ? 'Concentração' : duration.concentration === false ? 'Sem concentração' : undefined, duration.override ? 'Sobrescrever duração do item' : undefined].filter(Boolean).join(' · '));
  }
  const levelLabel = (min: number | undefined, max: number | undefined): string | undefined =>
    min === undefined && max === undefined ? undefined : 'Nível: ' + (min ?? '—') + '–' + (max ?? '—');
  if (config.visibility) {
    const v = config.visibility;
    const restrictions = [v.identifier, levelLabel(v.minLevel, v.maxLevel), v.requireAttunement ? 'Sintonização' : undefined, v.requireIdentification ? 'Identificação' : undefined, v.requireMagic ? 'Magia' : undefined].filter(Boolean);
    if (restrictions.length) result.push('Visibilidade declarada: ' + restrictions.join(' · '));
  }
  const availableEffects = availableEffectDefinitions(effects);
  for (const row of config.appliedEffects ?? []) {
    const effect = availableEffects.find(entry => entry.id === row.effectId);
    result.push('Efeito declarado: ' + [effect?.name ?? row.effectId + ' (indisponível)', levelLabel(row.minLevel, row.maxLevel)].filter(Boolean).join(' · '));
  }
  if (config.range) result.push('Alcance: ' + [config.range.value, label(RANGE, config.range.units), config.range.special].filter(Boolean).join(' '));
  const affects = config.target?.affects, area = config.target?.template;
  if (affects) result.push('Alvos: ' + [affects.count, label(AFFECTS, affects.type), affects.special].filter(Boolean).join(' · '));
  if (area) result.push('Área: ' + label(AREA, area.type) + ' · ' + [area.size, area.width, area.height].filter(Boolean).join(' × ') + ' ' + area.units);
  if (config.target?.prompt !== undefined) result.push('Solicitar alvos: ' + (config.target.prompt ? 'Sim' : 'Não'));
  for (const row of config.consumption ?? []) {
    result.push('Consumo: ' + [label(CONSUMPTION, row.type), row.value, row.target].filter(Boolean).join(' · '));
    if (row.scaling) result.push('Escala do consumo: ' + [label(SCALING_MODE, row.scaling.mode), row.scaling.formula].filter(Boolean).join(' · '));
  }
  if (config.consumptionScaling) result.push('Escalonamento: ' + (config.consumptionScaling.allowed
    ? 'Permitido' + (config.consumptionScaling.max ? ' · Máximo: ' + config.consumptionScaling.max : '')
    : 'Não permitido'));
  if (config.limitedUses) {
    result.push('Limite declarado de usos: ' + config.limitedUses.max);
    for (const row of config.limitedUses.recovery) {
      result.push('Recuperação: ' + (row.period === 'recharge'
        ? label(RECOVERY_PERIOD, row.period) + ' · ' + label(RECHARGE_THRESHOLD, row.formula ?? '')
        : [label(RECOVERY_PERIOD, row.period), label(RECOVERY_TYPE, row.type), row.formula].filter(Boolean).join(' · ')));
    }
  }
  return result;
}
