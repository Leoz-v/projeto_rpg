import type { TidyAdvancementConfiguration as Config, TidyAdvancementSpellConfiguration as Spell, TidyItemAdvancement } from '../../host-api';
import { ABILITIES, DIE_STEPS } from './activity-roll-configuration';
import { CREATURE_SIZES, DISTANCE_UNITS } from './activity-special-configuration';
import { RECOVERY_PERIOD } from './activity-configuration';

export const SCALE_TYPES = { string: 'Texto', number: 'Número', cr: 'ND', dice: 'Dados', distance: 'Distância', usage: 'Usos' } as const;
export const TRAIT_MODES = { default: 'Padrão', expertise: 'Especialização', forcedExpertise: 'Especialização forçada', upgrade: 'Aprimorar', mastery: 'Maestria' } as const;
export const SPELL_METHODS = { atwill: 'À vontade', innate: 'Inata', ritual: 'Ritual', pact: 'Pacto', spell: 'Magia' } as const;
export const USAGE_PERIODS = Object.fromEntries(Object.entries(RECOVERY_PERIOD).filter(([id]) => id !== 'recharge'));
const text = (v: string | undefined): boolean => typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
const opt = (v: string | undefined): boolean => v === undefined || text(v);
const int = (v: number, min = 0, max = Number.MAX_SAFE_INTEGER): boolean => Number.isSafeInteger(v) && v >= min && v <= max;
const list = (v: readonly string[], choices?: Readonly<Record<string, string>>): boolean => new Set(v).size === v.length && v.every(id => text(id) && (!choices || Object.hasOwn(choices, id)));
const bool = (v: boolean | undefined): boolean => v === undefined || typeof v === 'boolean';
const spell = (v: Spell | undefined): boolean => !v || ((!v.abilities || list(v.abilities, ABILITIES)) && (v.method === undefined || Object.hasOwn(SPELL_METHODS, v.method)) && (v.prepared === undefined || int(v.prepared, 0, 2)) && (!v.uses || (text(v.uses.max) && Object.hasOwn(USAGE_PERIODS, v.uses.per) && bool(v.uses.requireSlot))));
export const uniqueLevels = (rows: readonly {level: number}[], min = 0): boolean => new Set(rows.map(row => row.level)).size === rows.length && rows.every(row => int(row.level, min, 20));
export function nextAdvancementLevel(rows: readonly {level: number}[], min = 0): number | undefined {
  const occupied = new Set(rows.map(row => row.level));
  return Array.from({ length: 21 - min }, (_, index) => index + min).find(level => !occupied.has(level));
}
export const validAdvancementReferences = (values: readonly string[]): boolean => list(values);
type Scale = Extract<Config, { kind: 'ScaleValue' }>;
export function validScaleRow(type: Scale['valueType'], row: Scale['scale'][number]): boolean {
      if (!text(row.value)) return false;
      if (type === 'dice') return int(Number(row.value)) && /^\d+$/.test(row.value) && row.faces !== undefined && DIE_STEPS.some(f => f === row.faces) && row.period === undefined;
      if (row.faces !== undefined) return false;
      if (type === 'usage') return /^\d+$/.test(row.value) && int(Number(row.value)) && row.period !== undefined && Object.hasOwn(USAGE_PERIODS, row.period);
      if (row.period !== undefined) return false;
      return type === 'string' || (Number.isFinite(Number(row.value)) && (type !== 'cr' || Number(row.value) >= 0));
    
}
export function validAdvancementConfiguration(v: Config | undefined, type: string): boolean {
  if (!v) return true;
  if (v.kind !== type) return false;
  switch (v.kind) {
    case 'AbilityScoreImprovement': return int(v.points) && int(v.cap, 1) && (v.max === undefined || int(v.max, 1)) && (!v.locked || list(v.locked, ABILITIES)) && (!v.fixed || Object.entries(v.fixed).every(([id, n]) => Object.hasOwn(ABILITIES, id) && Number.isSafeInteger(n))) && opt(v.recommendation);
    case 'ItemChoice': return uniqueLevels(v.choices) && v.choices.every(row => int(row.count) && bool(row.replacement)) && list(v.pool) && bool(v.allowDrops) && opt(v.itemType) && (!v.restriction || (opt(v.restriction.level) && opt(v.restriction.subtype) && (!v.restriction.lists || list(v.restriction.lists)) && (!v.restriction.schools || list(v.restriction.schools)))) && spell(v.spell);
    case 'ItemGrant': return list(v.items.map(row => row.itemId)) && v.items.every(row => bool(row.optional)) && bool(v.optional) && spell(v.spell);
    case 'ModifyItem': return list(v.changes.map(row => row.id)) && v.changes.every(row => text(row.effectId) && row.identifiers.length > 0 && list(row.identifiers));
    case 'ScaleValue': return text(v.identifier) && Object.hasOwn(SCALE_TYPES, v.valueType) && uniqueLevels(v.scale, 1) && (v.valueType === 'distance' ? v.units !== undefined && Object.hasOwn(DISTANCE_UNITS, v.units) : v.units === undefined) && v.scale.every(row => validScaleRow(v.valueType, row));
    case 'Size': return v.sizes.length > 0 && list(v.sizes, CREATURE_SIZES);
    case 'Subclass': return opt(v.suggested) && bool(v.fixed) && (!v.fixed || text(v.suggested));
    case 'Trait': return Object.hasOwn(TRAIT_MODES, v.mode) && list(v.grants) && v.choices.every(row => int(row.count, 1) && row.pool.length > 0 && list(row.pool)) && bool(v.allowReplacements);
    default: return false;
  }
}
export function defaultAdvancementConfiguration(type: string): Config | undefined {
  switch(type) {
    case 'AbilityScoreImprovement': return { kind: type, points: 0, cap: 2 };
    case 'ItemChoice': return { kind: type, choices: [], pool: [] };
    case 'ItemGrant': return { kind: type, items: [] };
    case 'ModifyItem': return { kind: type, changes: [] };
    case 'ScaleValue': return { kind: type, identifier: '', valueType: 'string', scale: [] };
    case 'Size': return { kind: type, sizes: ['med'] };
    case 'Subclass': return { kind: type };
    case 'Trait': return { kind: type, mode: 'default', grants: [], choices: [] };
    default: return undefined;
  }
}
export function hitDieLabels(value: string | number | boolean | undefined): string[] {
  const die = typeof value === 'string' && /^d?(6|8|10|12)$/.test(value) ? Number(value.replace(/^d/, '')) : typeof value === 'number' ? value : undefined;
  return die !== undefined && [6, 8, 10, 12].includes(die) ? ['Dado de vida: d' + die, 'PV iniciais (base): ' + die, 'PV médios por nível (base): ' + (die / 2 + 1)] : ['Dado de vida e PV calculados pelo Host.'];
}
/** Match the native value column without interpreting advancement declarations. */
export function advancementValueLabel(entry: TidyItemAdvancement): string | undefined {
  const value = entry.value;
  return typeof value === 'number' ? Number.isFinite(value) ? String(value) : undefined :
    typeof value === 'string' && value.trim() !== '' ? value : undefined;
}
export function advancementConfigurationLabels(v: Config | undefined): string[] {
  if (!v) return [];
  const result: string[] = [];
  const add = (label: string, value: string | number | undefined) => { if (value !== undefined && value !== '') result.push(label + ': ' + value); };
  switch(v.kind) {
    case 'AbilityScoreImprovement': add('Pontos', v.points); add('Limite por atributo', v.cap); add('Máximo', v.max); add('Aumentos fixos', Object.entries(v.fixed ?? {}).map(([id,n]) => id + ' ' + n).join(', ')); add('Bloqueados', v.locked?.join(', ')); add('Talento recomendado', v.recommendation); break;
    case 'ItemChoice': for (const row of v.choices) add('Nível ' + row.level, row.count + ' escolha(s)' + (row.replacement ? ' · substituição' : '')); add('Opções', v.pool.join(', ')); add('Tipo', v.itemType); break;
    case 'ItemGrant': for (const row of v.items) add('Concessão', row.itemId + (row.optional ? ' (opcional)' : '')); break;
    case 'ModifyItem': for (const row of v.changes) add('Efeito', row.effectId + ' → ' + row.identifiers.join(', ')); break;
    case 'ScaleValue': add('Escala', v.identifier + ' · ' + v.valueType); for (const row of v.scale) add('Nível ' + row.level, row.value + (row.faces === undefined ? '' : 'd' + row.faces) + (v.units ? ' ' + v.units : '') + (row.period ? ' / ' + row.period : '')); break;
    case 'Size': add('Tamanhos', v.sizes.join(', ')); break;
    case 'Subclass': add('Subclasse sugerida', v.suggested); if (v.fixed) add('Obrigatória', 'Sim'); break;
    case 'Trait': add('Modo', v.mode); add('Traços concedidos', v.grants.join(', ')); for (const row of v.choices) add('Escolher ' + row.count, row.pool.join(', ')); break;
  }
  if ((v.kind === 'ItemChoice' || v.kind === 'ItemGrant') && v.spell) { add('Conjuração', v.spell.method); add('Atributos', v.spell.abilities?.join(', ')); add('Preparação', v.spell.prepared); if (v.spell.uses) add('Usos declarados', v.spell.uses.max + ' / ' + v.spell.uses.per); }
  return result;
}
