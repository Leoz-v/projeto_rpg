import { CONSUMABLE_SUBTYPE_LABEL, CONSUMABLE_TYPE_LABEL } from '../../../../shared/consumable-presentation';
import { MASTERY_LABEL, SKILL_LABEL } from '../sheet-labels';
import { variantKey, type JsonSchema } from './schema-form';

/**
 * Rótulos em pt-BR do formulário gerado do schema (nota 0234). O que não está
 * aqui aparece com o identificador legível ("flat bonus"); a lista cresce com
 * o uso.
 */

const FIELDS: Record<string, string> = {
  id: 'Identificador', name: 'Nome', description: 'Descrição', creatureType: 'Tipo de criatura', sizes: 'Tamanhos',
  speed: 'Deslocamento (ft)', levels: 'Concessões por nível', level: 'Nível', grants: 'Concessões', kind: 'Tipo',
  effect: 'Efeito', effects: 'Efeitos', feature: 'Característica', featId: 'Talento', count: 'Quantidade',
  options: 'Opções', pick: 'Escolher', from: 'Entre', ability: 'Atributo', abilities: 'Atributos', amount: 'Quantidade',
  max: 'Máximo', type: 'Tipo', target: 'Alvo', value: 'Valor', damageType: 'Tipo de dano', condition: 'Condição',
  sense: 'Sentido', range: 'Alcance (ft)', when: 'Quando', note: 'Observação', uses: 'Usos', recovery: 'Recuperação', recharge: 'Recarga',
  spellId: 'Magia', categories: 'Categorias', category: 'Categoria', mode: 'Modo', dice: 'Dados', bonus: 'Bônus',
  base: 'Base', dexCap: 'Limite de DES', skill: 'Perícia', tool: 'Ferramenta', language: 'Idioma',
  per: 'Recupera em', label: 'Rótulo', reminder: 'Lembrete', on: 'Momento', radius: 'Raio (ft)', resource: 'Recurso',
  cost: 'Custo', grantAs: 'Concede como', not: 'Não', all: 'Todas', any: 'Qualquer',
  abilityOptions: 'Atributos do antecedente', prerequisite: 'Pré-requisito', minLevel: 'Nível mínimo',
  anyAbilityAtLeast: 'Atributo mínimo (basta um)', repeatable: 'Pode ser escolhido mais de uma vez',
  hitDie: 'Dado de Vida (faces)', primaryAbilities: 'Atributos primários', primaryAbilityMode: 'Multiclasse exige 13 em',
  spellcasting: 'Conjuração', progression: 'Progressão de espaços', preparedSpells: 'Magias preparadas por nível de classe',
  startingGrants: 'Concessões da primeira classe', multiclassGrants: 'Concessões ao entrar por multiclasse',
  lists: 'Listas de magias', maxLevel: 'Nível máximo', classId: 'Classe', school: 'Escola', ritual: 'Ritual',
  group: 'Grupo', requires: 'Exige', boost: 'Reforço', limits: 'Limites', maxCr: 'ND máximo', fly: 'Voo',
  castingTime: 'Tempo de conjuração', components: 'Componentes', verbal: 'Verbal', somatic: 'Somático', material: 'Material',
  materialRequirements: 'Suprimentos materiais', costGp: 'Valor mínimo do lote (PO)', consumed: 'Consumido ao conjurar',
  duration: 'Duração', concentration: 'Concentração', classes: 'Classes', cantripUpgrade: 'Melhoria do truque',
  reaction: 'Reação', resolution: 'Partes da resolução', parts: 'Partes da atividade', area: 'Área', summon: 'Invocação', shape: 'Forma', monsterId: 'Criatura',
  spellIds: 'Magias', rangeFeet: 'Alcance (ft)', length: 'Comprimento (ft)', width: 'Largura (ft)', height: 'Altura (ft)',
  size: 'Tamanho', origin: 'Origem',
  animation: 'Animação no mapa', motion: 'Movimento', look: 'Aparência de', color: 'Cor',
  swarmOf: 'Enxame de', tags: 'Rótulos', alignment: 'Tendência', ac: 'CA', initiative: 'Iniciativa', hp: 'Pontos de vida',
  average: 'Média', formula: 'Fórmula', saves: 'Salvaguardas', skills: 'Perícias', passivePerception: 'Percepção passiva',
  languages: 'Idiomas', telepathy: 'Telepatia (ft)', gear: 'Equipamento', cr: 'Nível de desafio', xp: 'XP', lairXp: 'XP no covil',
  notes: 'Notas', traits: 'Traços', legendaryActionUses: 'Ações lendárias por rodada', lairCount: 'No covil', actions: 'Ações',
  walk: 'Caminhada (ft)', swim: 'Natação (ft)', climb: 'Escalada (ft)', burrow: 'Escavação (ft)', hover: 'Flutuar',
  itemId: 'Item', baseItemId: 'Item base', variantId: 'Variante', currency: 'Moedas', items: 'Equipamento', quantity: 'Quantidade', becomes: 'Pode se tornar', limit: 'Limite de usos', toHit: 'Bônus de ataque',
  reach: 'Alcance corpo a corpo (ft)', longRange: 'Alcance longo (ft)', dc: 'CD', activation: 'Ativação', attackKind: 'Tipo de ataque',
  damage: 'Dano', healing: 'Cura', perSlot: 'Por círculo adicional', addModifier: 'Somar modificador de conjuração',
  onFailEffects: 'Efeitos na falha', conditionsEnd: 'Fim das condições', conditionChoice: 'Escolher condição', temporary: 'Pontos de vida temporários',
  endConditions: 'Condições removidas', onHitConditions: 'Condições ao acertar', onFailConditions: 'Condições na falha', onSuccess: 'No sucesso', spells: 'Magias',
  multiattack: 'Ataques múltiplos', damageTypes: 'Tipos de dano', conditions: 'Condições',
  severity: 'Gravidade', trigger: 'Gatilho', targets: 'Alvo', resets: 'Volta a valer', notice: 'Só avisa ao disparar',
  hits: 'Vezes que o dano entra', failNote: 'Na falha, também', tiers: 'Faixas de nível', every: 'Repete', apply: 'Efeito',
  dcStep: 'A CD sobe por repetição', exhaustion: 'Exaustão', cause: 'Causa', autoSucceedResistant: 'Passa quem resiste a',
  skipSwimmers: 'Quem nada não faz a salvaguarda', armorDisadvantage: 'Desvantagem com armadura média ou pesada',
  waterCheck: 'Teste na água', roll: 'Rolagem', times: 'Vezes', unit: 'Unidade', state: 'Estado',
  source: 'Origem', monsters: 'Criaturas', actionId: 'Ação', infection: 'Exposição', immuneSpecies: 'Espécies imunes',
  incubation: 'Incubação (dias)', symptoms: 'Sintomas', whileExhausted: 'Enquanto tem Exaustão', noHealing: 'Não recupera PV',
  noRest: 'Sem benefícios do descanso', maxHpLoss: 'PV máximos perdidos por amanhecer', endsAtDawn: 'Acaba ao amanhecer',
  endsWithSource: 'Acaba quando a criatura morre', laughter: 'Riso', possession: 'Possessão', fight: 'Combater',
  recuperation: 'Recuperação', endedBy: 'Magias que acabam', ointment: 'Pomada', doses: 'Doses', spread: 'Contágio',
  successes: 'Sucessos para acabar', exhaustionSteps: 'Exaustão por falha', immuneAfter: 'Imune depois', days: 'Dias', at: 'Quando',
  // Itens (nota 0248)
  chatDescription: 'Descrição de Chat',
  consumableType: 'Categoria de consumível', consumableSubtype: 'Subtipo de consumível',
  lootType: 'Categoria de saque', lootSubtype: 'Subtipo de saque', trinket: 'Entrada na tabela de bugigangas',
  attunement: 'Sintonização', rarity: 'Raridade', charges: 'Cargas', variants: 'Variantes', casting: 'Conjuração pelo item',
  consumable: 'Consumível', activities: 'Atividades de uso', costs: 'Custos adicionais', resourceId: 'Identificador do recurso', time: 'Tempo de ativação', use: 'Ao usar', weight: 'Peso (lb)', perPurchase: 'Unidades por compra', properties: 'Propriedades',
  checkBonus: 'Bônus próprio de teste', focus:'Foco de conjuração', contents:'Conteúdo do pacote', mount:'Montaria', vehicle:'Veículo', service:'Serviço', utilize:'Utilização', craft:'Fabricação',
  mastery: 'Maestria', ammunition: 'Munição', versatileDice: 'Dano com duas mãos', regain: 'Recuperação',
  regainDice: 'Dados recuperados ao amanhecer', lastCharge: 'Ao gastar a última carga', scroll: 'Pergaminho',
};

const VALUES: Record<string, string> = {
  ...CONSUMABLE_TYPE_LABEL, ...CONSUMABLE_SUBTYPE_LABEL, ...MASTERY_LABEL,
  // Itens (nota 0248)
  art: 'Objeto de arte', gem: 'Gema', junk: 'Bugiganga', trade: 'Mercadoria', treasure: 'Tesouro',
  skill: 'Perícia', tool: 'Ferramenta', language: 'Idioma',
  proficient: 'Proficiente', expertise: 'Especialização',
  material: 'Material do inventário', spell_slot: 'Espaço de magia', pact_slot: 'Espaço de Pacto',
  carried: 'Carregado', equipped: 'Equipado', attuned: 'Sintonizado', weapon: 'Arma', armor: 'Armadura', gear: 'Equipamento',
  magic_item: 'Item mágico', common: 'Comum', uncommon: 'Incomum', rare: 'Raro', very_rare: 'Muito raro', artifact: 'Artefato',
  arcane:'Arcano', druidic:'Druídico', holy_symbol:'Símbolo sagrado', simple:'Simples', martial:'Marcial', melee:'Corpo a corpo', ranged:'À distância', light:'Leve', heavy:'Pesada', shield:'Escudo', artisan:'Artesão', gaming_set:'Jogo', musical_instrument:'Instrumento musical',
  wondrous: 'Item maravilhoso', potion: 'Poção', ring: 'Anel', rod: 'Bastão', staff: 'Cajado', wand: 'Varinha',
  // Concessões
  effect: 'Efeito', feature: 'Característica', feat: 'Talento', choice: 'Escolha', ability_increase: 'Aumento de atributo',
  // Escolhas
  proficiency: 'Proficiência', skill_expertise: 'Especialização em perícia', ability: 'Atributo', ability_score: 'Valor de atributo',
  weapon_mastery: 'Maestria em arma', subclass: 'Subclasse', spell: 'Magia', known_spell: 'Magia conhecida', option: 'Opção',
  // Efeitos mais comuns
  flat_bonus: 'Bônus fixo', set_base_ac: 'CA base', advantage: 'Vantagem', disadvantage: 'Desvantagem',
  resistance: 'Resistência', vulnerability: 'Vulnerabilidade', immunity: 'Imunidade', grant_proficiency: 'Proficiência concedida',
  equipment: 'Concessão de equipamento', grant_spell: 'Magia concedida', grant_sense: 'Sentido', grant_speed: 'Deslocamento extra', set_minimum_score: 'Valor mínimo de atributo',
  condition: 'Condição', half_proficiency: 'Meia proficiência', resource: 'Recurso', feature_use: 'Uso de característica',
  reminder: 'Lembrete', d20_rule: 'Regra do d20', d20_bonus: 'Bônus no d20', extra_damage: 'Dano extra',
  damage_reduction: 'Redução de dano', crit_range: 'Margem de crítico', rest_recovery: 'Recuperação no descanso',
  zero_hp: 'Ao cair a 0 PV', turn_start_heal: 'Cura no início do turno', minimum_speed: 'Deslocamento mínimo',
  // Talentos
  origin: 'Origem', general: 'Geral', fighting_style: 'Estilo de luta', epic_boon: 'Dádiva épica', spellcasting: 'Conjuração',
  // Atributos
  str: 'Força', dex: 'Destreza', con: 'Constituição', int: 'Inteligência', wis: 'Sabedoria', cha: 'Carisma',
  // Tamanhos
  tiny: 'Miúdo', small: 'Pequeno', medium: 'Médio', large: 'Grande', huge: 'Enorme', gargantuan: 'Imenso',
  // Tipos de criatura
  aberration: 'Aberração', beast: 'Fera', celestial: 'Celestial', construct: 'Constructo', dragon: 'Dragão',
  elemental: 'Elemental', fey: 'Fada', fiend: 'Corruptor', giant: 'Gigante', humanoid: 'Humanoide',
  monstrosity: 'Monstruosidade', ooze: 'Limo', plant: 'Planta', undead: 'Morto-vivo',
  // Tipos de dano
  acid: 'Ácido', bludgeoning: 'Contundente', cold: 'Frio', fire: 'Fogo', force: 'Energia', lightning: 'Elétrico',
  necrotic: 'Necrótico', piercing: 'Perfurante', poison: 'Veneno', psychic: 'Psíquico', radiant: 'Radiante',
  slashing: 'Cortante', thunder: 'Trovejante',
  // Classes
  all: 'Todos', any: 'Qualquer um', full: 'Completa', half: 'Metade', pact: 'Magia de pacto',
  // Escolas de magia
  abjuration: 'Abjuração', conjuration: 'Conjuração', divination: 'Adivinhação', enchantment: 'Encantamento',
  evocation: 'Evocação', illusion: 'Ilusão', necromancy: 'Necromancia', transmutation: 'Transmutação',
  // Partes da resolução de uma magia
  attack: 'Ataque', buff: 'Benefício', counterspell: 'Contramágica', cure: 'Remover condição', damage: 'Dano',
  damage_retaliation: 'Retaliação', heal: 'Cura', revive: 'Reviver', save: 'Salvaguarda', teleport: 'Teletransporte',
  weapon_attack: 'Ataque com arma',
  // Animação de uma magia (nota 0278)
  projectile: 'Projétil', missiles: 'Vários projéteis em curva', arrow_shot: 'Flecha', blade: 'Lâmina', impact_only: 'Só o impacto',
  no_animation: 'Sem animação',
  // Ações de criatura
  text: 'Texto', reaction: 'Reação', action: 'Ação', bonus: 'Ação bônus', bonus_action: 'Ação bônus', legendary: 'Ação lendária',
  // Perigos, maldições e contágios
  hazard: 'Perigo', environment: 'Ambiente', fear: 'Medo', mental_stress: 'Estresse mental', need: 'Necessidade',
  fall: 'Queda', exhaustion: 'Exaustão', ongoing: 'Contínuo', note: 'Aviso', curse: 'Maldição', contagion: 'Contágio',
  burning: 'Em chamas', suffocating: 'Sufocando', dehydration: 'Desidratação', malnutrition: 'Desnutrição', suffocation: 'Sufocamento',
  creature: 'Quem a dispara', dawn: 'Amanhecer', contact: 'Contato', always: 'Sempre', unless_underwater: 'Fora d’água',
  manual: 'Manual', none: 'Nada', short: 'Curto', long: 'Longo', turn: 'Turno', minute: 'Minuto', hour: 'Hora', day: 'Dia',
  // Áreas
  sphere: 'Esfera', cylinder: 'Cilindro', cone: 'Cone', line: 'Linha', cube: 'Cubo', emanation: 'Emanação', point: 'Ponto', self: 'Você',
  // Descansos e sentidos
  short_rest: 'Descanso curto', long_rest: 'Descanso longo', darkvision: 'Visão no escuro', blindsight: 'Percepção às cegas',
  tremorsense: 'Sentido sísmico', truesight: 'Visão verdadeira',
};

const humanize = (key: string): string => key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** O rótulo de um campo do schema. */
export const fieldLabel = (key: string): string => FIELDS[key] ?? humanize(key);

/** O rótulo de um valor fixo (tipo de efeito, enum). */
export const valueLabel = (value: unknown): string => {
  const text = String(value);
  return VALUES[text] ?? (Object.hasOwn(SKILL_LABEL,text) ? SKILL_LABEL[text as keyof typeof SKILL_LABEL] : undefined) ?? humanize(text);
};

/** Distinguish the native categories of a discriminated effect without
 * displaying six indistinguishable proficiency options. */
export function variantLabel(variant: JsonSchema, discriminator: string | undefined, index: number): string {
  if (variant.title) return variant.title;
  const key = variantKey(variant, discriminator, index);
  const category = variant.properties?.category?.const;
  return key === 'grant_proficiency' && typeof category === 'string'
    ? valueLabel(key) + ': ' + valueLabel(category)
    : valueLabel(key);
}
