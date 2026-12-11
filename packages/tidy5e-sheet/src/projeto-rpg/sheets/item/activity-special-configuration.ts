import type { TidySpecialActivityConfiguration as Special, TidyCreatureProfile as Profile } from '../../host-api';
import { ABILITIES } from './activity-roll-configuration';

export const SPELL_PROPERTIES = { vocal: 'Verbal', somatic: 'Somático', material: 'Material', concentration: 'Concentração', ritual: 'Ritual' } as const;
export const CREATURE_SIZES = { tiny: 'Miúdo', sm: 'Pequeno', med: 'Médio', lg: 'Grande', huge: 'Enorme', grg: 'Colossal' } as const;
export const CREATURE_TYPES = { aberration: 'Aberração', beast: 'Besta', celestial: 'Celestial', construct: 'Constructo', dragon: 'Dragão', elemental: 'Elemental', fey: 'Feérico', fiend: 'Ínfero', giant: 'Gigante', humanoid: 'Humanoide', monstrosity: 'Monstruosidade', ooze: 'Limo', plant: 'Planta', undead: 'Morto-vivo' } as const;
export const MOVEMENT = { walk: 'Caminhar', burrow: 'Escavar', climb: 'Escalar', fly: 'Voar', jump: 'Saltar', swim: 'Nadar' } as const;
export const SUMMON_MODE = { direct: 'Criatura específica', cr: 'Nível de desafio' } as const;
export const TRANSFORM_MODE = { ...SUMMON_MODE, form: 'Forma por efeito' } as const;
export const DISTANCE_UNITS = { ft: 'ft', mi: 'mi', m: 'm', km: 'km' } as const;
export const SUMMON_BONUSES = { ac: 'CA', hd: 'Dados de vida', hp: 'PV', attackDamage: 'Dano de ataque', saveDamage: 'Dano de salvaguarda', healing: 'Cura' } as const;
export const isSpecialKind = (type: string): type is Special['kind'] => ['cast', 'summon', 'transform', 'enchant', 'teleport'].includes(type);
const expression = (value: string | undefined): boolean => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
const optional = (value: string | undefined): boolean => value === undefined || expression(value);
const choice = (values: Readonly<Record<string, string>>, value: string | undefined): boolean => value === undefined || Object.hasOwn(values, value);
const bool = (value: boolean | undefined): boolean => value === undefined || typeof value === 'boolean';
const integer = (value: number | undefined, max = Number.MAX_SAFE_INTEGER): boolean => value === undefined || (Number.isSafeInteger(value) && value >= 0 && value <= max);
const list = (values: readonly string[] | undefined, choices?: Readonly<Record<string, string>>): boolean => !values || (new Set(values).size === values.length && values.every(value => expression(value) && (!choices || Object.hasOwn(choices, value))));
function validProfiles(profiles: readonly Profile[], mode: 'direct' | 'cr' | 'form', summon: boolean): boolean {
  const ids = new Set<string>();
  return profiles.every(profile => {
    if (!expression(profile.id) || ids.has(profile.id) || !expression(profile.name)) return false;
    ids.add(profile.id);
    return optional(profile.actorId) && optional(profile.cr) &&
      (mode !== 'direct' || expression(profile.actorId)) && (mode !== 'cr' || expression(profile.cr)) &&
      integer(profile.minLevel) && integer(profile.maxLevel) &&
      (profile.minLevel === undefined || profile.maxLevel === undefined || profile.minLevel <= profile.maxLevel) &&
      (summon ? expression(profile.count) : profile.count === undefined) &&
      list(profile.types, CREATURE_TYPES) && list(profile.sizes, CREATURE_SIZES) && list(profile.movement, MOVEMENT);
  });
}

/** Validate only the supported declaration shape. No actor/spell lookup or formula evaluation. */
export function validSpecialConfiguration(value: Special | undefined, type: string): boolean {
  if (!value) return true;
  if (value.kind !== type) return false;
  switch (value.kind) {
    case 'cast': return optional(value.spellId) && choice(ABILITIES, value.ability) && integer(value.level, 9) &&
      list(value.properties, SPELL_PROPERTIES) && bool(value.spellbook) &&
      (!value.challenge || (typeof value.challenge.override === 'boolean' && (value.challenge.override
        ? optional(value.challenge.attack) && optional(value.challenge.save)
        : value.challenge.attack === undefined && value.challenge.save === undefined)));
    case 'summon': return Object.hasOwn(SUMMON_MODE, value.mode) && validProfiles(value.profiles, value.mode, true) &&
      list(value.sizes, CREATURE_SIZES) && list(value.types, CREATURE_TYPES) && bool(value.prompt) &&
      (!value.match || (choice(ABILITIES, value.match.ability) && [value.match.attacks, value.match.disposition, value.match.proficiency, value.match.saves].every(bool))) &&
      (!value.bonuses || Object.entries(value.bonuses).every(([key, formula]) => Object.hasOwn(SUMMON_BONUSES, key) && optional(formula))) && optional(value.tempHP);
    case 'transform': return Object.hasOwn(TRANSFORM_MODE, value.mode) && validProfiles(value.profiles, value.mode, false) &&
      optional(value.preset) && bool(value.customize) && bool(value.formless);
    case 'enchant': return bool(value.self) && bool(value.allowMagical) && optional(value.itemType) && list(value.categories) && list(value.properties);
    case 'teleport': return typeof value.override === 'boolean' && (value.override
      ? value.units !== undefined && Object.hasOwn(DISTANCE_UNITS, value.units) && optional(value.value)
      : value.units === undefined && value.value === undefined);
    default: return false;
  }
}

export function emptySpecial(type: Special['kind']): Special {
  switch (type) {
    case 'cast': return { kind: type };
    case 'summon': return { kind: type, mode: 'direct', profiles: [] };
    case 'transform': return { kind: type, mode: 'cr', profiles: [] };
    case 'enchant': return { kind: type };
    case 'teleport': return { kind: type, override: false };
  }
}
const label = (choices: Readonly<Record<string, string>>, value: string): string => Object.hasOwn(choices, value) ? choices[value] ?? value : value;
export function specialConfigurationLabels(value: Special | undefined): string[] {
  if (!value) return [];
  const result: string[] = [];
  const add = (name: string, data: string | number | undefined) => { if (data !== undefined && data !== '') result.push(name + ': ' + data); };
  const flag = (name: string, data: boolean | undefined) => { if (data !== undefined) add(name, data ? 'Sim' : 'Não'); };
  const tags = (name: string, data: readonly string[] | undefined, choices: Readonly<Record<string, string>> = {}) => add(name, data?.map(id => label(choices, id)).join(', '));
  switch (value.kind) {
    case 'cast':
      add('Magia vinculada', value.spellId);
      add('Atributo de conjuração', value.ability === undefined ? undefined : label(ABILITIES, value.ability));
      add('Círculo', value.level);
      tags('Propriedades da magia', value.properties, SPELL_PROPERTIES);
      flag('Livro de magias', value.spellbook);
      if (value.challenge?.override) { add('Ataque mágico declarado', value.challenge.attack); add('CD mágica declarada', value.challenge.save); }
      break;
    case 'summon':
    case 'transform':
      add('Modo', label(TRANSFORM_MODE, value.mode));
      for (const profile of value.profiles) {
        add('Perfil', [profile.name, profile.actorId, profile.cr === undefined ? undefined : 'ND ' + profile.cr, profile.count === undefined ? undefined : 'Quantidade ' + profile.count, profile.minLevel === undefined && profile.maxLevel === undefined ? undefined : 'Nível ' + (profile.minLevel ?? '—') + '–' + (profile.maxLevel ?? '—')].filter(Boolean).join(' · '));
        tags('Tipos do perfil', profile.types, CREATURE_TYPES);
        tags('Tamanhos do perfil', profile.sizes, CREATURE_SIZES);
        tags('Movimento do perfil', profile.movement, MOVEMENT);
      }
      if (value.kind === 'summon') {
        tags('Tamanhos', value.sizes, CREATURE_SIZES); tags('Tipos', value.types, CREATURE_TYPES); flag('Solicitar invocação', value.prompt);
        for (const [key, formula] of Object.entries(value.bonuses ?? {})) add('Bônus de ' + label(SUMMON_BONUSES, key), formula);
        add('PV temporários', value.tempHP);
        if (value.match) {
          add('Atributo herdado', value.match.ability === undefined ? undefined : label(ABILITIES, value.match.ability));
          flag('Herdar ataques', value.match.attacks); flag('Herdar disposição', value.match.disposition); flag('Herdar proficiência', value.match.proficiency); flag('Herdar salvaguardas', value.match.saves);
        }
      } else { add('Predefinição', value.preset); flag('Personalizar transformação', value.customize); flag('Forma original permitida', value.formless); }
      break;
    case 'enchant':
      flag('Encantar o próprio item', value.self); flag('Permitir itens mágicos', value.allowMagical);
      add('Tipo de item', value.itemType); tags('Categorias', value.categories); tags('Propriedades', value.properties);
      break;
    case 'teleport':
      add('Teleporte', value.override ? value.value === undefined ? 'Distância ilimitada declarada' : value.value + ' ' + value.units : 'Herdar alcance');
      break;
  }
  return result;
}
