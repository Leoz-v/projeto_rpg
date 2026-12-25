import type { Effect } from 'rules-engine/schemas';
import type { SessionAdjustment } from '../../../shared/protocol';
import { describeEffect } from './effect-forms';
import { CONDITION_LABEL } from './sheet-labels';
import { effectParameters, effectTypeLabel } from './effect-presentation';

export interface EffectSummaryChange {
  key: string;
  name: string;
  mode: string;
  icon?: string;
  value: string;
}

export interface EffectSummaryPill {
  label: string;
}

const MODES: Record<string, { label: string; icon: string }> = {
  flat_bonus: { label: 'Bônus', icon: 'fa-plus-minus' },
  d20_bonus: { label: 'Bônus de dado', icon: 'fa-dice-d20' },
  advantage: { label: 'Vantagem', icon: 'fa-dice-d20' },
  disadvantage: { label: 'Desvantagem', icon: 'fa-dice-d20' },
  base_override: { label: 'Substituição', icon: 'fa-pen' },
  ability_increase: { label: 'Aumento', icon: 'fa-circle-up' },
  resistance: { label: 'Resistência', icon: 'fa-shield' },
  vulnerability: { label: 'Vulnerabilidade', icon: 'fa-shield' },
  immunity: { label: 'Imunidade', icon: 'fa-shield' },
  grant_proficiency: { label: 'Concessão', icon: 'fa-circle-plus' },
  grant_sense: { label: 'Concessão', icon: 'fa-circle-plus' },
  condition: { label: 'Condição', icon: 'fa-circle-plus' },
};

/** A presentation of the actual declarative record, never an evaluated change or a Foundry path.
 * Keep all parameters (including predicates and scaling) even for effect types not explicitly styled. */
export function summarizeEffectChanges(effects: readonly Effect[]): EffectSummaryChange[] {
  return effects.map(effect => {
    const { type } = effect;
    const mode = Object.hasOwn(MODES, type) ? MODES[type] : undefined;
    return {
      key: type,
      name: describeEffect(effect),
      mode: mode?.label ?? effectTypeLabel(type),
      ...(mode ? { icon: mode.icon } : {}),
      value: effectParameters(effect) || '—',
    };
  });
}

const FEATURE_END_LABELS = {
  incapacitated: 'Incapacitado',
  unconscious: 'Inconsciente',
  heavy_armor: 'Armadura pesada',
} as const;

/** Only explicit lifecycle flags from a current adjustment are represented. */
export function adjustmentSummaryPills(adjustment: SessionAdjustment): EffectSummaryPill[] {
  const pills: EffectSummaryPill[] = [];
  if (adjustment.spell) pills.push({ label: 'Efeito de magia' });
  if (adjustment.feature) {
    pills.push({ label: 'Característica ativa' });
    for (const end of adjustment.feature.endsOn) pills.push({ label: 'Termina: ' + FEATURE_END_LABELS[end] });
    if (adjustment.feature.noSpells) pills.push({ label: 'Impede conjuração' });
  }
  if (adjustment.weapon) pills.push({ label: 'Vinculado à arma' });
  if (adjustment.until) pills.push({ label: 'Expiração por turno' });
  if (adjustment.oneAttack) pills.push({ label: 'Próximo ataque' });
  for (const effect of adjustment.effects) {
    if (effect.type === 'condition') pills.push({ label: 'Condição declarada: ' + CONDITION_LABEL[effect.condition] });
  }
  return pills.filter((pill, i) => pills.findIndex(other => other.label === pill.label) === i);
}

/** Read-only item rows use the same semantic labels as actor adjustment summaries. */
export function projectEffectDescriptions(effects: readonly Effect[]) {
  return effects.map((effect, index) => ({
    id: String(index),
    name: describeEffect(effect),
    ...(effectParameters(effect) ? { summary: effectParameters(effect) } : {}),
  }));
}
