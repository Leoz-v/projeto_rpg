import type { Effect, Predicate } from 'rules-engine/schemas';
import { PredicateSchema } from 'rules-engine/schemas';
import { ABILITY_LABEL, CONDITION_LABEL, DAMAGE_LABEL, SKILL_LABEL, SENSE_LABEL, nameOf, signed } from './sheet-labels';
import { fieldLabel, valueLabel } from './content/labels';

const LABELS: Record<Effect['type'], string> = {
  flat_bonus: 'Bônus fixo', set_base_ac: 'CA base', advantage: 'Vantagem', disadvantage: 'Desvantagem',
  resistance: 'Resistência', vulnerability: 'Vulnerabilidade', immunity: 'Imunidade', grant_proficiency: 'Proficiência concedida',
  grant_spell: 'Magia concedida', grant_sense: 'Sentido', unarmed_damage: 'Dano desarmado', evasion: 'Evasão',
  damage_twice: 'Dano em dobro', extra_attack: 'Ataques adicionais', two_weapon_fighting: 'Combate com duas armas',
  pact_weapon: 'Arma de pacto', attack_advantage: 'Vantagem no ataque', mastery_swap: 'Troca de maestria',
  unarmed_damage_type: 'Tipo de dano desarmado', hit_defense: 'Defesa após acerto', ignore_resistance: 'Ignora resistência',
  vision_range: 'Alcance da visão', ability_increase: 'Aumento de atributo', extra_damage: 'Dano extra', attack_rider: 'Efeito adicional do ataque',
  crit_range: 'Margem de crítico', d20_rule: 'Regra do d20', d20_bonus: 'Bônus de dado', attacks_against: 'Ataques contra o alvo',
  target_damage: 'Dano adicional contra o alvo', minimum_ac: 'CA mínima', damage_die_minimum: 'Dado de dano mínimo',
  minimum_speed: 'Deslocamento mínimo', base_override: 'Alteração de arma', damage_reduction: 'Redução de dano',
  set_minimum_score: 'Atributo mínimo', half_proficiency: 'Meia proficiência', grant_speed: 'Deslocamento concedido',
  attack_ability: 'Atributo de ataque', weapon_mastery: 'Maestria em arma', condition: 'Condição', reminder: 'Lembrete',
  turn_start_heal: 'Cura no início do turno', resource: 'Recurso', keep_concentration: 'Mantém concentração',
  ally_aura: 'Aura para aliados', feature_use: 'Uso de característica', rider_option: 'Opção de efeito adicional',
  rider_option_limit: 'Limite de opções', feature_use_part: 'Parte do uso de característica', self_inspiration: 'Inspiração própria',
  damage_reaction: 'Reação a dano', zero_hp: 'Ao cair a 0 PV', roll_reaction: 'Reação à rolagem', damage_absorption: 'Absorção de dano',
  zero_hp_save: 'Salvaguarda ao cair a 0 PV', on_damage: 'Ao sofrer dano', no_healing: 'Sem cura', contact_damage: 'Dano por contato',
  turn_start_roll: 'Rolagem no início do turno', aura: 'Aura', spell_boost: 'Reforço de magia', metamagic: 'Metamagia',
  metamagic_boost: 'Reforço de metamagia', slot_conversion: 'Conversão de espaços', feature_use_cost: 'Custo de característica',
  overchannel: 'Canalização máxima', slot_refund: 'Recuperação de espaço', free_cast: 'Conjuração gratuita',
  rest_recovery: 'Recuperação no descanso', zero_hp_ward: 'Proteção ao cair a 0 PV', natural_20_damage: 'Dano no 20 natural',
  sculpt_spells: 'Esculpir magias', defense_against: 'Defesa contra ataques', crit_immunity: 'Imunidade a críticos',
  hit_die_healing: 'Cura com Dados de Vida', severed_limb: 'Membro decepado', known_form: 'Forma conhecida',
  spell_reflection: 'Reflexão de magia', death_ward: 'Proteção contra morte', d20_penalty: 'Penalidade no d20',
  mirror_image: 'Duplicatas ilusórias', sanctuary: 'Santuário', revealed: 'Revelado', condition_ward: 'Proteção contra condições',
  hit_retaliation: 'Retaliação ao acerto', damage_penalty: 'Penalidade de dano', size_change: 'Mudança de tamanho', max_healing: 'Cura máxima',
};

export const effectTypeLabel = (type: string): string => Object.hasOwn(LABELS, type) ? LABELS[type as Effect['type']] : valueLabel(type);

const TARGETS: Readonly<Record<string, string>> = {
  ac: 'CA', initiative: 'Iniciativa', hp_max: 'PV máximos', spell_save_dc: 'CD de magia', attunement_slots: 'Limite de sintonizações',
  proficiency_bonus: 'Bônus de proficiência', 'save.all': 'Todas as salvaguardas', 'attack.all': 'Todos os ataques',
  'attack.weapon': 'Ataques com arma', 'damage.weapon': 'Dano com arma', death_save: 'Salvaguarda contra a Morte',
};
const ATTACKS: Readonly<Record<string, string>> = { melee: 'corpo a corpo', ranged: 'à distância', spell: 'mágico', unarmed: 'desarmado' };
const SPEEDS: Readonly<Record<string, string>> = { walk: 'Caminhada', fly: 'Voo', swim: 'Natação', climb: 'Escalada', burrow: 'Escavação' };
const lookup = (labels: Readonly<Record<string, string>>, key: string) => Object.hasOwn(labels,key) ? labels[key] : undefined;

export function effectTargetLabel(target: string): string {
  const [category, id = ''] = target.split('.');
  const ability = Object.hasOwn(ABILITY_LABEL,id) ? ABILITY_LABEL[id as keyof typeof ABILITY_LABEL].long : undefined;
  return lookup(TARGETS,target) ??
    (category === 'save' && ability ? 'Salvaguarda de ' + ability : undefined) ??
    (category === 'check' && ability ? 'Testes de ' + ability : undefined) ??
    (category === 'skill' && lookup(SKILL_LABEL,id) ? 'Perícia: ' + lookup(SKILL_LABEL,id) : undefined) ??
    (category === 'passive' && lookup(SKILL_LABEL,id) ? 'Passiva: ' + lookup(SKILL_LABEL,id) : undefined) ??
    (category === 'speed' && lookup(SPEEDS,id) ? 'Deslocamento: ' + lookup(SPEEDS,id) : undefined) ??
    (category === 'attack' || category === 'damage' ? lookup(ATTACKS,id) && (category === 'attack' ? 'Ataque ' : 'Dano ') + lookup(ATTACKS,id) : undefined) ??
    (category === 'damage' ? lookup(DAMAGE_LABEL,id) : undefined) ??
    (category === 'condition' ? lookup(CONDITION_LABEL,id) : undefined) ?? valueLabel(target);
}

const FIELD_LABELS: Readonly<Record<string, string>> = {
  min: 'Mínimo', minimum: 'Mínimo', note: 'Observação', when: 'Quando', max: 'Máximo', id: 'Referência',
  perLevel: 'Por nível', byLevel: 'Por nível', proficiency: 'Bônus de proficiência (multiplicador)',
  dexCap: 'Limite de DES', oncePerTurn: 'Uma vez por turno', pactWeapon: 'Arma de pacto',
  magicalDarkness: 'Escuridão mágica', extend: 'Soma ao alcance', spellId: 'Magia', monsterId: 'Criatura',
  hitOn: 'Desvia ao tirar pelo menos', damageDice: 'Dados de dano', maxSlotLevel: 'Círculo máximo',
  weaponProperty: 'Propriedade da arma', weaponCategory: 'Categoria de arma', weaponId: 'Arma',
  masteries: 'Maestrias', replaces: 'Substitui atributo', subtract: 'Subtrai', from: 'Origem',
  attacks: 'Ataques', wanes: 'Diminui em', slots: 'Também usa espaços de magia', choice: 'Escolha',
  properties: 'Propriedades', endsOn: 'Termina em', appliesTo: 'Aplica-se a', recovery: 'Recuperação',
};
const ENUM_LABELS: Readonly<Record<string, string>> = {
  at_will: 'À vontade', slot: 'Espaços de magia', unlimited: 'Ilimitada', cap: 'Limite', melee: 'Corpo a corpo',
  ranged: 'À distância', armor: 'Armadura', martial: 'Armas marciais', simple: 'Armas simples', self: 'Próprio item',
  action: 'Ação', bonus_action: 'Ação bônus', reaction: 'Reação', user_turn_start: 'Início do turno do usuário',
  user_turn_end: 'Fim do turno do usuário', spell: 'Magia', magic: 'Magia ou efeito mágico',
};

function referenceLabel(id: string): string {
  if (/^homebrew_cst_[0-9a-f]{16,}$/i.test(id) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) return 'Referência do Compêndio';
  return nameOf(id,{});
}

export function describePredicate(predicate: Predicate): string {
  if ('wearingArmor' in predicate) return predicate.wearingArmor ? 'Usando armadura' : 'Sem armadura';
  if ('wieldingShield' in predicate) return predicate.wieldingShield ? 'Empunhando escudo' : 'Sem escudo';
  if ('armorCategory' in predicate) return nameOf(predicate.armorCategory,{});
  if ('attackKind' in predicate) return effectTargetLabel('attack.' + predicate.attackKind);
  if ('weaponProperty' in predicate) return 'Arma com propriedade ' + valueLabel(predicate.weaponProperty);
  if ('weaponCategory' in predicate) return nameOf(predicate.weaponCategory,{});
  if ('weaponId' in predicate) return 'Arma: ' + referenceLabel(predicate.weaponId);
  if ('twoHanded' in predicate) return predicate.twoHanded ? 'Com duas mãos' : 'Sem usar duas mãos';
  if ('species' in predicate) return 'Espécie: ' + referenceLabel(predicate.species);
  if ('hasCondition' in predicate) return 'Com condição ' + CONDITION_LABEL[predicate.hasCondition];
  if ('bloodied' in predicate) return predicate.bloodied ? 'Sangrando (metade dos PV ou menos)' : 'Não está sangrando';
  if ('targetInjured' in predicate) return predicate.targetInjured ? 'Alvo ferido' : 'Alvo com PV completos';
  if ('allyNearTarget' in predicate) return predicate.allyNearTarget ? 'Aliado capaz a até 5 ft do alvo' : 'Sem aliado capaz a até 5 ft do alvo';
  if ('attackRange' in predicate) return effectTargetLabel('attack.' + predicate.attackRange);
  if ('attackAbility' in predicate) return 'Ataque com ' + ABILITY_LABEL[predicate.attackAbility].long;
  if ('against' in predicate) {
    if ('condition' in predicate.against) return 'Contra ' + CONDITION_LABEL[predicate.against.condition];
    if ('source' in predicate.against) return 'Contra ' + (predicate.against.source === 'spell' ? 'magia' : 'magia ou efeito mágico');
    return 'Para manter concentração';
  }
  if ('not' in predicate) return 'Não (' + describePredicate(predicate.not) + ')';
  if ('all' in predicate) return predicate.all.map(p => '(' + describePredicate(p) + ')').join(' e ');
  return predicate.any.map(p => '(' + describePredicate(p) + ')').join(' ou ');
}

/** Presentation only; no evaluation of predicates or formulas. Keep editing values unchanged. */
export function effectParameterValue(key: string, value: unknown): string {
  if (key === 'when') {
    const parsed = PredicateSchema.safeParse(value);
    if (parsed.success) return describePredicate(parsed.data);
  }
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (['note', 'name', 'description', 'label', 'dice', 'formula'].includes(key)) return value;
    if (key === 'target') return effectTargetLabel(value);
    if (key === 'id' || key.endsWith('Id') || key === 'resource' || key === 'use' || key === 'rider' || key === 'choice') return referenceLabel(value);
    if (key === 'type' && Object.hasOwn(LABELS,value)) return effectTypeLabel(value);
    return lookup(CONDITION_LABEL,value) ?? lookup(DAMAGE_LABEL,value) ?? lookup(SENSE_LABEL,value) ??
      (Object.hasOwn(ABILITY_LABEL,value) ? ABILITY_LABEL[value as keyof typeof ABILITY_LABEL].long : undefined) ??
      lookup(ENUM_LABELS,value) ?? valueLabel(value);
  }
  if (Array.isArray(value)) return value.map((entry,index) => key === 'byLevel' ? String(index + 1) + ': ' + effectParameterValue('value', entry) : effectParameterValue(key,entry)).join('; ') || 'Nenhum';
  if (value && typeof value === 'object') return Object.entries(value)
    .map(([field, entry]) => (lookup(FIELD_LABELS,field) ?? fieldLabel(field)) + ': ' + effectParameterValue(field,entry)).join(' · ');
  return '—';
}

export function effectParameters(effect: Effect): string {
  return Object.entries(effect).filter(([key]) => key !== 'type').map(([key,value]) =>
    (lookup(FIELD_LABELS,key) ?? fieldLabel(key)) + ': ' + (effect.type === 'flat_bonus' && key === 'value' && typeof value === 'number' ? signed(value) : effectParameterValue(key,value)),
  ).join('\n');
}

export function effectChangeCondition(value: string): string {
  try {
    const predicate = PredicateSchema.safeParse(JSON.parse(value));
    if (predicate.success) return describePredicate(predicate.data);
  } catch { /* prose is already a presentation value */ }
  return value;
}
