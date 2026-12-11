import type { TidyActivityRollConfiguration as Roll, TidyActivityRollPart as Part, TidyActivityDC as DC } from '../../host-api';

export const ABILITIES = { str: 'Força', dex: 'Destreza', con: 'Constituição', int: 'Inteligência', wis: 'Sabedoria', cha: 'Carisma', hon: 'Honra', san: 'Sanidade' } as const;
export const ATTACK_TYPE = { melee: 'Corpo a corpo', ranged: 'À distância' } as const;
export const ATTACK_CLASS = { weapon: 'Arma', spell: 'Magia', unarmed: 'Desarmado' } as const;
export const DAMAGE = { acid: 'Ácido', bludgeoning: 'Contundente', cold: 'Frio', fire: 'Fogo', force: 'Energia', lightning: 'Elétrico', necrotic: 'Necrótico', piercing: 'Perfurante', poison: 'Veneno', psychic: 'Psíquico', radiant: 'Radiante', slashing: 'Cortante', thunder: 'Trovejante' } as const;
export const HEALING = { healing: 'Cura', temphp: 'PV temporários', maximum: 'PV máximos' } as const;
export const ON_SAVE = { none: 'Nenhum dano', half: 'Metade do dano', full: 'Dano integral' } as const;
export const DC_CALCULATION = { custom: 'Fórmula personalizada', spellcasting: 'Conjuração', ...ABILITIES } as const;
export const SKILLS = { acr: 'Acrobacia', ani: 'Lidar com animais', arc: 'Arcanismo', ath: 'Atletismo', dec: 'Enganação', his: 'História', ins: 'Intuição', itm: 'Intimidação', inv: 'Investigação', med: 'Medicina', nat: 'Natureza', prc: 'Percepção', prf: 'Atuação', per: 'Persuasão', rel: 'Religião', slt: 'Prestidigitação', ste: 'Furtividade', sur: 'Sobrevivência' } as const;
export const PART_SCALING = { whole: 'Integral', half: 'Metade' } as const;
export const DIE_STEPS = [4, 6, 8, 10, 12, 20, 100] as const;
export const isRollKind = (type: string): type is Roll['kind'] => ['attack', 'save', 'damage', 'heal', 'check'].includes(type);
const expression = (value: string | undefined): boolean => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
const optional = (value: string | undefined): boolean => value === undefined || expression(value);
const choice = (values: Readonly<Record<string, string>>, value: string | undefined): boolean => value === undefined || Object.hasOwn(values, value);
const unique = (values: readonly string[]): boolean => new Set(values).size === values.length;
const bool = (value: boolean | undefined): boolean => value === undefined || typeof value === 'boolean';
const validDC = (dc: DC | undefined): boolean => dc === undefined || (Object.hasOwn(DC_CALCULATION, dc.calculation) && (dc.calculation === 'custom' ? expression(dc.formula) : dc.formula === undefined));
const validPart = (part: Part, healing: boolean): boolean => expression(part.formula) && unique(part.types) &&
  part.types.every(type => Object.hasOwn(healing ? HEALING : DAMAGE, type)) &&
  (!healing || part.types.length === 1) &&
  (!part.scaling || (Object.hasOwn(PART_SCALING, part.scaling.mode) && optional(part.scaling.formula) &&
    (part.scaling.dice === undefined || (Number.isSafeInteger(part.scaling.dice) && part.scaling.dice >= 0))));

/** Validate declaration structure only, not the formula language or rules. */
export function validRollConfiguration(roll: Roll | undefined, type: string): boolean {
  if (!roll) return true;
  if (roll.kind !== type) return false;
  switch (roll.kind) {
    case 'attack': return choice({ ...ABILITIES, none: 'Nenhum' }, roll.ability) && choice(ATTACK_TYPE, roll.attackType) &&
      choice(ATTACK_CLASS, roll.classification) && optional(roll.bonus) && optional(roll.criticalBonus) && bool(roll.flat) && bool(roll.includeBase) &&
      (roll.criticalThreshold === undefined || (Number.isSafeInteger(roll.criticalThreshold) && roll.criticalThreshold >= 1 && roll.criticalThreshold <= 20)) &&
      roll.parts.every(part => validPart(part, false));
    case 'save': return unique(roll.abilities) && roll.abilities.every(ability => Object.hasOwn(ABILITIES, ability)) && optional(roll.bonus) &&
      validDC(roll.dc) && bool(roll.visible) && choice(ON_SAVE, roll.onSave) && roll.parts.every(part => validPart(part, false));
    case 'damage': return bool(roll.critical) && optional(roll.criticalBonus) && roll.parts.every(part => validPart(part, false));
    case 'heal': return roll.part === undefined || validPart(roll.part, true);
    case 'check': return choice({ ...ABILITIES, spellcasting: 'Conjuração' }, roll.ability) && optional(roll.bonus) &&
      validDC(roll.dc) && bool(roll.visible) && (!roll.associated || (unique(roll.associated) && roll.associated.every(expression)));
    default: return false;
  }
}

export function emptyRoll(type: Roll['kind']): Roll {
  switch (type) {
    case 'attack': return { kind: type, parts: [] };
    case 'save': return { kind: type, abilities: [], parts: [] };
    case 'damage': return { kind: type, parts: [] };
    case 'heal': return { kind: type };
    case 'check': return { kind: type };
  }
}

const label = (choices: Readonly<Record<string, string>>, value: string): string => Object.hasOwn(choices, value) ? choices[value] ?? value : value;
export function rollConfigurationLabels(roll: Roll | undefined): string[] {
  if (!roll) return [];
  const result: string[] = [];
  const add = (name: string, value: string | number | undefined) => { if (value !== undefined && value !== '') result.push(name + ': ' + value); };
  if (roll.kind === 'attack') {
    add('Atributo de ataque', roll.ability === undefined ? undefined : label({ ...ABILITIES, none: 'Nenhum' }, roll.ability));
    add('Tipo de ataque', roll.attackType === undefined ? undefined : label(ATTACK_TYPE, roll.attackType));
    add('Classificação', roll.classification === undefined ? undefined : label(ATTACK_CLASS, roll.classification));
    add('Limiar crítico', roll.criticalThreshold);
    if (roll.flat !== undefined) add('Ataque fixo', roll.flat ? 'Sim' : 'Não');
    if (roll.includeBase !== undefined) add('Incluir dano base', roll.includeBase ? 'Sim' : 'Não');
  }
  if (roll.kind === 'save') {
    add('Salvaguardas', roll.abilities.map(ability => label(ABILITIES, ability)).join(', '));
    add('No sucesso', roll.onSave === undefined ? undefined : label(ON_SAVE, roll.onSave));
  }
  if (roll.kind === 'check') {
    add('Atributo do teste', roll.ability === undefined ? undefined : label({ ...ABILITIES, spellcasting: 'Conjuração' }, roll.ability));
    add('Perícias / ferramentas', roll.associated?.map(id => label(SKILLS, id)).join(', '));
  }
  if (roll.kind === 'attack' || roll.kind === 'save' || roll.kind === 'check') add('Bônus', roll.bonus);
  if (roll.kind === 'save' || roll.kind === 'check') {
    if (roll.dc) add('CD declarada', roll.dc.calculation === 'custom' ? roll.dc.formula : label(DC_CALCULATION, roll.dc.calculation));
    if (roll.visible !== undefined) add('Exibir CD', roll.visible ? 'Sim' : 'Não');
  }
  if (roll.kind === 'damage' && roll.critical !== undefined) add('Permitir crítico', roll.critical ? 'Sim' : 'Não');
  if (roll.kind === 'attack' || roll.kind === 'damage') add('Bônus crítico', roll.criticalBonus);
  const parts = roll.kind === 'heal' ? (roll.part ? [roll.part] : []) : roll.kind === 'check' ? [] : roll.parts;
  for (const part of parts) {
    add(roll.kind === 'heal' ? 'Cura declarada' : 'Dano declarado', [part.formula, ...part.types.map(type => label(roll.kind === 'heal' ? HEALING : DAMAGE, type))].join(' · '));
    if (part.scaling) add('Escala da fórmula', [label(PART_SCALING, part.scaling.mode), part.scaling.dice === undefined ? undefined : '+' + part.scaling.dice + ' dado(s)', part.scaling.formula].filter(Boolean).join(' · '));
  }
  return result;
}
