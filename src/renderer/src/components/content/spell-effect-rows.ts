import { spellCastingDisplay } from '../../spell-casting-fields';
import { EffectSchema } from 'rules-engine/schemas';
import type { TidyItemEffect } from '../../tidy/quadrone/host-api';
import { spellActivityLabel } from '../../tidy/quadrone/sheets/item/activity-table-presentation';
import { effectParameters, effectTypeLabel } from '../effect-presentation';
import { fieldLabel, valueLabel } from './labels';
import { configuredSpellEffect, spellEffectFields } from './spell-effect-fields';
import { isObject, type JsonValue } from './schema-form';

const TIMING: Readonly<Record<string, string>> = {
  spell: 'Duração da magia', caster_turn_start: 'Início do próximo turno do conjurador',
  caster_turn_end: 'Fim do próximo turno do conjurador', target_turn_end: 'Fim do turno do alvo',
};
const META = new Set(['conditionsEnd', 'effectsEnd']);
const REAL_EFFECTS = new Set(['effects', 'onFailEffects', 'casterEffects', 'upcast']);
const CONDITIONS = new Set(['conditions', 'onFailConditions', 'onHitConditions', 'endConditions']);
const FIELD_LABELS: Readonly<Record<string, string>> = {
  effects: 'Efeitos no alvo', upcast: 'Efeitos por círculo adicional', options: 'Opções do efeito',
  variants: 'Variantes por círculo/nível', weapon: 'Restrições da arma', repeat: 'Salvaguarda repetida',
  zone: 'Salvaguarda na área', hpMax: 'Aumento de PV máximos', reaction: 'Defesa por reação',
  onSuccessNextAttack: 'Próximo ataque no sucesso', drain: 'Drenagem de PV', penalty: 'Penalidade após reviver',
};
export const spellEffectFieldLabel = (field: string): string => FIELD_LABELS[field] ?? fieldLabel(field);

function describe(value: JsonValue, field?: string): string {
  if (Array.isArray(value)) return value.map(entry => describe(entry, field)).join('; ');
  if (isObject(value)) {
    const effect = EffectSchema.safeParse(value);
    if (effect.success) return [effectTypeLabel(effect.data.type), effectParameters(effect.data)].filter(Boolean).join(' · ');
    return Object.entries(value).filter(([, entry]) => configuredSpellEffect(entry))
      .map(([key, entry]) => fieldLabel(key) + ': ' + describe(entry, key)).join('; ');
  }
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return typeof value === 'string' && field !== 'label' ? valueLabel(value) : String(value ?? '—');
}

export function spellEffectRows(resolution: unknown, duration?: string, concentration?: boolean): TidyItemEffect[] {
  if (!Array.isArray(resolution)) return [];
  const rows: TidyItemEffect[] = [];
  const spellDuration = spellCastingDisplay('duration',duration,{concentration}) || 'Duração da magia';
  for (const [partIndex, raw] of resolution.entries()) {
    const part = raw as JsonValue;
    if (!isObject(part) || typeof part.kind !== 'string') continue;
    const activity = typeof part.label === 'string' && part.label ? part.label : spellActivityLabel(part.kind);
    const ending = (field: string) => part[field] === 'spell' ? spellDuration : typeof part[field] === 'string' ? TIMING[part[field]] : undefined;
    // Without conditionsEnd the engine does not attach a spell/turn expiry.
    const conditionDuration = ending('conditionsEnd') ?? (configuredSpellEffect(part.repeat) ? 'Até terminar pela salvaguarda ou remoção' : 'Até remoção manual');
    const effectDuration = ending('effectsEnd') ?? spellDuration;
    const push = (path: string, name: string, scope: string, details: string, durationText: string | undefined, condition = false, iconName?: string) => {
      rows.push({ id: 'spell-effect:' + String(partIndex) + ':' + path, name,
        summary: ['Atividade: ' + activity, scope, details].filter(Boolean).join('\n'), durationText, sourceText: activity + ' · ' + scope, ...(condition ? { declarationCategory: 'condition' as const } : {}), ...(iconName ? { iconName } : {}) });
    };
    const effects = (field: string, values: JsonValue | undefined, path = field, scope = spellEffectFieldLabel(field), timing = effectDuration) => {
      if (!Array.isArray(values)) return;
      values.forEach((entry, index) => {
        const parsed = EffectSchema.safeParse(entry);
        const name = parsed.success ? effectTypeLabel(parsed.data.type) : isObject(entry) && typeof entry.type === 'string' ? effectTypeLabel(entry.type) : 'Efeito';
        push(path + ':' + String(index), name, scope, parsed.success ? effectParameters(parsed.data) : describe(entry), timing);
      });
    };
    for (const field of spellEffectFields(part)) {
      const value = part[field];
      if (META.has(field) || !configuredSpellEffect(value) || value === undefined) continue;
      if (REAL_EFFECTS.has(field)) { effects(field, value, field, spellEffectFieldLabel(field), field === 'casterEffects' ? spellDuration : effectDuration); continue; }
      if (CONDITIONS.has(field) && Array.isArray(value)) {
        value.forEach((entry, index) => { push(field + ':' + String(index), describe(entry, field), spellEffectFieldLabel(field),
          part.conditionChoice === true && field === 'onFailConditions' ? 'Uma das condições, à escolha.' : '',
          field === 'endConditions' ? 'Remoção imediata' : conditionDuration, true, typeof entry === 'string' ? entry : undefined); });
        continue;
      }
      if ((field === 'options' || field === 'variants') && Array.isArray(value) && part.kind !== 'cure') {
        value.forEach((entry, index) => {
          if (!isObject(entry)) return;
          const scope = field === 'options' ? 'Opção: ' + (typeof entry.label === 'string' ? entry.label : String(index + 1))
            : 'Variante' + (typeof entry.slot === 'number' ? ' · círculo ' + String(entry.slot) : '') + (typeof entry.level === 'number' ? ' · nível ' + String(entry.level) : '');
          const before = rows.length;
          effects('effects', entry.effects, field + ':' + String(index) + ':effects', scope);
          effects('upcast', entry.upcast, field + ':' + String(index) + ':upcast', scope + ' · por círculo adicional');
          if (rows.length === before) push(field + ':' + String(index), scope, spellEffectFieldLabel(field), 'Nenhum efeito declarado nesta opção.', undefined);
        });
        continue;
      }
      if (field === 'options' && Array.isArray(value)) {
        value.forEach((entry, index) => { push(field + ':' + String(index), isObject(entry) && typeof entry.label === 'string' ? entry.label : 'Restauração',
          'Opção de restauração', describe(entry), 'Aplicação imediata'); });
        continue;
      }
      // Choice and timing are already associated with the condition rows.
      if (field === 'conditionChoice') continue;
      const immediate = ['drain', 'breaksConcentration', 'endAfflictions'].includes(field);
      const timing = immediate ? 'Aplicação imediata' : field === 'onSuccessNextAttack' ? 'Início do próximo turno do conjurador'
        : field === 'penalty' ? 'Reduz a cada descanso longo' : field === 'zone' ? spellDuration : field === 'repeat' ? 'Enquanto o efeito estiver ativo'
          : field === 'autoSuccessIfImmune' || field === 'weapon' ? undefined : effectDuration;
      const details = field === 'zone' ? 'Ao iniciar o turno dentro da área' + (isObject(value) && value.enter === true ? ' ou ao entrar nela.' : '.') : describe(value, field);
      push(field, spellEffectFieldLabel(field), 'Regra da atividade', details, timing);
    }
  }
  return rows;
}
