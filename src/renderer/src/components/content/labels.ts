import { LOOT_TYPE_LABEL } from '../../../../shared/loot-presentation';
import { CONSUMABLE_SUBTYPE_LABEL, CONSUMABLE_TYPE_LABEL } from '../../../../shared/consumable-presentation';
import { ABILITY_LABEL, MASTERY_LABEL, SKILL_LABEL } from '../sheet-labels';
import { variantKey, type JsonSchema } from './schema-form';

/**
 * Rótulos em pt-BR do formulário gerado do schema (nota 0234). O que não está
 * aqui aparece com o identificador legível. O teste de cobertura acompanha
 * os campos e opções dos schemas nativos; nomes do catálogo ficam intactos.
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
  // Campos avançados das declarações, predicados, atividades e variantes.
  acBonus: 'Bônus na CA', action: 'Ação', addProperties: 'Adicionar propriedades', advantage: 'Vantagem',
  afterDamage: 'Após sofrer dano', afterUse: 'Após usar', against: 'Contra', allyNearTarget: 'Aliado próximo ao alvo',
  areaAllies: 'Aliados na área', armorCategory: 'Categoria de armadura', arrival: 'Chegada', atZero: 'Ao chegar a zero',
  atZeroHp: 'Ao cair a 0 PV', attackAbility: 'Atributo de ataque', attackBonus: 'Bônus de ataque', attackRange: 'Alcance do ataque',
  attacks: 'Ataques', autoSuccessIfImmune: 'Sucesso automático se imune', backlash: 'Consequência adversa', block: 'Bloqueio',
  bloodied: 'Sangrando', bloodiedOnly: 'Somente se sangrando', bonusFrom: 'Origem do bônus', breaksConcentration: 'Interrompe a concentração',
  by: 'Por', byLevel: 'Por nível', cantrip: 'Truque', capacity: 'Capacidade', cargoTons: 'Carga (toneladas)',
  carried: 'Carregado', carryingCapacity: 'Capacidade de carga', casterEffects: 'Efeitos no conjurador', casts: 'Conjurações',
  cha: 'Carisma', choice: 'Escolha', chosen: 'Escolhido', coin: 'Moeda', con: 'Constituição', counterspell: 'Contramágica',
  cp: 'PC', create: 'Criar', crew: 'Tripulação', curses: 'Maldições', damageDice: 'Dados de dano', damageThreshold: 'Limiar de dano',
  departure: 'Partida', dex: 'Destreza', die: 'Dado', diedWithin: 'Morreu há no máximo', digest: 'Digestão',
  disadvantageTypes: 'Tipos com desvantagem', distanceFeet: 'Distância (ft)', distancePerSlotFeet: 'Distância por círculo adicional (ft)',
  double: 'Dobrar', drain: 'Drenagem', durationMs: 'Duração (ms)', during: 'Durante', effectsEnd: 'Término dos efeitos',
  end: 'Término', endAfflictions: 'Aflições removidas', endsOn: 'Termina em', endsOnDamage: 'Termina ao sofrer dano',
  endsWithoutTempHp: 'Termina sem PV temporários', enemiesOnly: 'Somente inimigos', enemyTurnStart: 'Início do turno do inimigo',
  enter: 'Ao entrar', ep: 'PE', escapeDc: 'CD para escapar', except: 'Exceto', exceptTypes: 'Exceto os tipos',
  excludeTypes: 'Excluir tipos', extend: 'Prorrogar', extra: 'Adicional', feet: 'Distância (ft)', forbidHeavyArmor: 'Proíbe armadura pesada',
  forgoAdvantage: 'Renunciar à vantagem', forms: 'Formas', fromLevel: 'A partir do nível', fromZero: 'A partir de zero',
  gp: 'PO', grappledByYou: 'Agarrado por você', halfHitDice: 'Metade dos Dados de Vida', hasCondition: 'Tem a condição',
  heroicInspiration: 'Inspiração heroica', hitOn: 'Acerta com', hpMax: 'PV máximos', ids: 'Identificadores',
  ignoreArmorPenalty: 'Ignora penalidade de armadura', images: 'Imagens', immuneOnSuccess: 'Imune após sucesso',
  imposes: 'Impõe', injured: 'Ferido', int: 'Inteligência', item: 'Item', itemIds: 'Itens', keepMental: 'Mantém atributos mentais',
  keepOnFailure: 'Mantém na falha', levelSpeed: 'Deslocamento por nível', lifeBond: 'Vínculo vital', long: 'Longo',
  magical: 'Mágico', magicalDarkness: 'Escuridão mágica', many: 'Vários', mark: 'Marca', marked: 'Marcado', markedBy: 'Marcado por',
  masteries: 'Maestrias', maxActive: 'Máximo de ativos', maxCharges: 'Cargas máximas', maxHp: 'PV máximos', maxSize: 'Tamanho máximo',
  maxSlotLevel: 'Círculo máximo', maxTargets: 'Máximo de alvos', maximum: 'Máximo', melee: 'Corpo a corpo', method: 'Método',
  min: 'Mínimo', minHp: 'PV mínimos', minSlot: 'Círculo mínimo', minimum: 'Mínimo', miss: 'Erro de ataque',
  missed: 'Errou o ataque', natural20: '20 natural', need: 'Necessidade', negates: 'Anula', noActions: 'Sem ações',
  noConcentration: 'Sem concentração', noLongRestRecovery: 'Sem recuperação em descanso longo', noSpells: 'Sem magias',
  nonmagical: 'Não mágico', normal: 'Normal', notWhileIncapacitated: 'Não enquanto incapacitado', onDamage: 'Ao sofrer dano',
  onFailDestroyed: 'Destruído na falha', onHit: 'Ao acertar', onHitSave: 'Salvaguarda ao acertar', onMiss: 'Ao errar',
  onSuccessNextAttack: 'Próximo ataque após sucesso', once: 'Uma vez', oncePerTurn: 'Uma vez por turno', onlyIn: 'Somente em',
  onlyOnMiss: 'Somente ao errar', onlyTypes: 'Somente os tipos', option: 'Opção', pact: 'Pacto', pactSlot: 'Espaço de pacto',
  pactWeapon: 'Arma de pacto', part: 'Parte', passengers: 'Passageiros', penalty: 'Penalidade', perCharge: 'Por carga',
  perLevel: 'Por nível', perLongRest: 'Por descanso longo', perSlotLevel: 'Por círculo', perUse: 'Por uso', pp: 'PL',
  proficiency: 'Proficiência', proficiencyWith: 'Proficiência com', proficient: 'Proficiente', random: 'Aleatório',
  ranged: 'À distância', rangedSpellAttacks: 'Ataques mágicos à distância', recheckAttack: 'Reavaliar ataque', reduce: 'Reduzir',
  reflectOn: 'Reflete com', removeStealthDisadvantage: 'Remove desvantagem em Furtividade', removeStrength: 'Remove requisito de Força',
  repeat: 'Repetir', repeatSave: 'Repetir salvaguarda', replace: 'Substituir', replaces: 'Substitui', requiresSight: 'Exige visão',
  requiresUnoccupiedSpace: 'Exige espaço desocupado', requiresUse: 'Exige uso', reshape: 'Remodelar', resistance: 'Resistência',
  resistancesFrom: 'Resistências de', rest: 'Descanso', rider: 'Efeito adicional', rollBonus: 'Bônus na rolagem', rolls: 'Rolagens',
  rounds: 'Rodadas', rows: 'Linhas', rule: 'Regra', save: 'Salvaguarda', saveDc: 'CD da salvaguarda', saveProficiencies: 'Proficiências em salvaguardas',
  scope: 'Escopo', score: 'Valor de atributo', secondTarget: 'Segundo alvo', selfHeal: 'Cura própria', shapeShift: 'Transformação',
  sharedResistance: 'Resistência compartilhada', sides: 'Faces', skillAbilities: 'Atributos das perícias', skillProficiencies: 'Proficiências em perícias',
  slot: 'Espaço de magia', slotCost: 'Custo em espaços de magia', slotLevel: 'Círculo do espaço', slots: 'Espaços de magia',
  sneak: 'Ataque furtivo', sp: 'PP', species: 'Espécie', speedMph: 'Velocidade (mi/h)', spell: 'Magia', spellcaster: 'Conjurador',
  spellcastingAbility: 'Atributo de conjuração', split: 'Dividir', stage: 'Estágio', step: 'Etapa', steps: 'Etapas',
  str: 'Força', strength: 'Força mínima', strikeBack: 'Contra-atacar', sub: 'Subtipo', subject: 'Sujeito', subtract: 'Subtrair',
  successDamage: 'Dano no sucesso', successEffect: 'Efeito no sucesso', suppressedBy: 'Suprimido por', suppressible: 'Pode ser suprimido',
  swallow: 'Engolir', takesType: 'Sofre dano do tipo', targetEnds: 'Término pelo alvo', targetInjured: 'Alvo ferido', tempHp: 'PV temporários',
  text: 'Texto', then: 'Em seguida', timing: 'Momento', toolId: 'Ferramenta', toolTraining: 'Treinamento em ferramentas',
  total: 'Total', trueForm: 'Forma verdadeira', twoHanded: 'Com duas mãos', types: 'Tipos', underwaterOnly: 'Somente debaixo d’água',
  unique: 'Único', unlessCritical: 'Exceto em acerto crítico', unlessDamageTypes: 'Exceto os tipos de dano', until: 'Até',
  untilNextTurn: 'Até o próximo turno', upToHalf: 'Até a metade', upcast: 'Em círculos superiores', vanish: 'Desaparecer',
  wanes: 'Expira', weapon: 'Arma', weaponCategory: 'Categoria de arma', weaponId: 'Arma', weaponOnly: 'Somente armas',
  weaponProperty: 'Propriedade de arma', wearingArmor: 'Usando armadura', whenEmpty: 'Quando vazio', while: 'Enquanto',
  whileCondition: 'Enquanto tiver a condição', whileFeature: 'Enquanto tiver a característica', wieldingShield: 'Empunhando escudo',
  wis: 'Sabedoria', withSummoner: 'Com o invocador', within: 'Dentro de', zone: 'Zona',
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
  // Gatilhos e efeitos usam a mesma terminologia da ficha.
  // Valores fixos de regras, alvos, condições, gatilhos e efeitos avançados.
  true: 'Sim', false: 'Não',
  ability_check: 'Teste de atributo', ability_modifier: 'Modificador de atributo', ac: 'CA',
  actor_turn_end: 'Fim do turno do ator', actor_turn_start: 'Início do turno do ator', after: 'Depois', against: 'Contra',
  allyNearTarget: 'Aliado próximo ao alvo', ally_aura: 'Aura para aliados', ally_hit: 'Aliado atingido', ammunition: 'Munição', area: 'Área',
  armorCategory: 'Categoria de armadura', array: 'Lista', at_will: 'À vontade', 'attack.all': 'Todas as jogadas de ataque',
  'attack.weapon': 'Ataques com arma', attackAbility: 'Atributo de ataque', attackKind: 'Tipo de ataque', attackRange: 'Alcance do ataque',
  attack_ability: 'Atributo de ataque', attack_advantage: 'Vantagem no ataque', attack_hit: 'Acerto de ataque', attack_rider: 'Efeito adicional do ataque',
  attacks_against: 'Ataques contra o alvo', attunement_slots: 'Espaços de sintonização', aura: 'Aura', auto: 'Automático', auto_success: 'Sucesso automático',
  base_override: 'Alteração de arma', beast_form: 'Forma de fera', blinded: 'Cego', bloodied: 'Sangrando', burrow: 'Escavação',
  byLevel: 'Por nível', cap: 'Limite', careful: 'Cuidadosa', cast: 'Conjurar', caster_turn_end: 'Fim do turno do conjurador',
  caster_turn_start: 'Início do turno do conjurador', charges: 'Cargas', charmed: 'Enfeitiçado', check: 'Teste',
  'check.all': 'Todos os testes', 'check.proficient': 'Testes com proficiência', choose: 'Escolher', climb: 'Escalada',
  combat_effect: 'Efeito de combate', condition_ward: 'Proteção contra condições', contact_damage: 'Dano por contato', count: 'Quantidade',
  count_as_20: 'Conta como 20', cp: 'PC', create_slot: 'Criar espaço de magia', crit_immunity: 'Imunidade a críticos', d20_penalty: 'Penalidade no d20',
  d20_test: 'Teste de d20', 'damage.weapon': 'Dano de arma', damage_absorption: 'Absorção de dano', damage_die_minimum: 'Dado de dano mínimo',
  damage_interception: 'Interceptação de dano', damage_penalty: 'Penalidade de dano', damage_reaction: 'Reação a dano', damage_twice: 'Dano em dobro',
  deafened: 'Surdo', death_save: 'Salvaguarda contra a morte', death_ward: 'Proteção contra morte', defense_against: 'Defesa contra ataques',
  destroyed: 'Destruído', destroyed_on_1: 'Destruído ao tirar 1', dice: 'Dados', die: 'Dado', distant: 'Distante', empowered: 'Potencializada',
  end: 'Fim', ep: 'PE', evasion: 'Evasão', extended: 'Estendida', extra_action: 'Ação extra', extra_attack: 'Ataques adicionais',
  fail_damage: 'Dano na falha', feature_use_cost: 'Custo de característica', feature_use_part: 'Parte do uso de característica',
  finesse: 'Acuidade', flash: 'Clarão', flat: 'Fixo', fly: 'Voo', free_cast: 'Conjuração gratuita', free_once_per_turn: 'Grátis uma vez por turno',
  frightened: 'Amedrontado', gain: 'Ganhar', gm: 'Mestre', gp: 'PO', grapple_turn_start: 'Início do turno agarrado', grappled: 'Agarrado',
  grappledByYou: 'Agarrado por você', half_level: 'Metade do nível', half_on_miss: 'Metade ao errar', halve: 'Reduzir à metade',
  hamstring: 'Golpe incapacitante', hasCondition: 'Tem a condição', healing: 'Cura', heavy_armor: 'Armadura pesada', heightened: 'Elevada',
  hit: 'Acerto', hit_defense: 'Defesa após acerto', hit_die: 'Dado de Vida', hit_die_healing: 'Cura com Dados de Vida',
  hit_retaliation: 'Retaliação ao acerto', hp_max: 'PV máximos', ignore_resistance: 'Ignora resistência',
  incapacitated: 'Incapacitado', initiative: 'Iniciativa', inspire: 'Inspirar', integer: 'Número inteiro', invisible: 'Invisível',
  keep_concentration: 'Mantém concentração', known_form: 'Forma conhecida', level: 'Nível', loading: 'Recarga', locked: 'Bloqueado',
  magic: 'Magia', many: 'Vários', mark: 'Marca', mark_damage: 'Dano da marca', marked: 'Marcado', markedBy: 'Marcado por',
  mastery_swap: 'Troca de maestria', max_healing: 'Cura máxima', melee_hit: 'Acerto corpo a corpo', melee_or_ranged: 'Corpo a corpo ou à distância',
  metamagic: 'Metamagia', metamagic_boost: 'Reforço de metamagia', mile: 'Milha', minimum_ac: 'CA mínima', minimum_die: 'Mínimo no dado',
  minimum_total: 'Total mínimo', mirror_image: 'Duplicatas ilusórias', miss: 'Erro de ataque', missed: 'Errou o ataque', mist: 'Névoa',
  monk: 'Monge', natural_20_damage: 'Dano no 20 natural', no_advantage: 'Sem vantagem', no_healing: 'Sem cura', normal: 'Normal',
  not: 'Não', number: 'Número', object: 'Objeto', on_damage: 'Ao sofrer dano', one: 'Um', other: 'Outro', overchannel: 'Canalização máxima',
  own: 'Próprio', owner_death: 'Morte do dono', owner_turn_end: 'Fim do turno do dono', pact_weapon: 'Arma de pacto', paralyzed: 'Paralisado',
  passive: 'Passivo', perLevel: 'Por nível', permanent: 'Permanente', petrified: 'Petrificado', poisoned: 'Envenenado',
  pool_heal: 'Reserva de cura', pool_restore: 'Restaurar reserva', pp: 'PL', proficiency_bonus: 'Bônus de proficiência', prone: 'Caído',
  quickened: 'Acelerada', range: 'À distância', reach: 'Alcance', recharge: 'Recarga', recover_slot: 'Recuperar espaço de magia',
  recover_slots: 'Recuperar espaços de magia', regain: 'Recuperar', repeat: 'Repetir', reroll: 'Rolar novamente', restore: 'Restaurar',
  restrained: 'Impedido', revealed: 'Revelado', rider_option: 'Opção de efeito adicional', rider_option_limit: 'Limite de opções',
  rings: 'Anéis', roll: 'Rolagem', roll_reaction: 'Reação à rolagem', same: 'Igual', sanctuary: 'Santuário',
  'save.all': 'Todas as salvaguardas', score: 'Valor de atributo', sculpt_spells: 'Esculpir magias', second_option: 'Segunda opção',
  seeking: 'Teleguiada', self_heal: 'Cura própria', self_inspiration: 'Inspiração própria', self_or_other: 'Você ou outro',
  set: 'Definir', severed_limb: 'Membro decepado', short_rest_one: 'Um por descanso curto', size_change: 'Mudança de tamanho',
  slot: 'Espaço de magia', slot_conversion: 'Conversão de espaços', slot_refund: 'Recuperação de espaço', sp: 'PP',
  special: 'Especial', species: 'Espécie', 'speed.burrow': 'Deslocamento de escavação', 'speed.climb': 'Deslocamento de escalada',
  'speed.fly': 'Deslocamento de voo', 'speed.swim': 'Deslocamento de natação', 'speed.walk': 'Deslocamento de caminhada',
  spell_boost: 'Reforço de magia', spell_reflection: 'Reflexão de magia', spell_save_dc: 'CD de magia', spend: 'Gastar',
  split_heal: 'Dividir cura', stabilize: 'Estabilizar', staggering: 'Cambaleante', steady: 'Firme', string: 'Texto', stunned: 'Atordoado',
  stunning: 'Atordoante', subtle: 'Sutil', subtract: 'Subtrair', succeed: 'Ter sucesso', successful_roll_interrupt: 'Interromper rolagem bem-sucedida',
  sundering: 'Dilacerante', swim: 'Natação', table: 'Tabela', target: 'Alvo', targetInjured: 'Alvo ferido', target_damage: 'Dano adicional contra o alvo',
  target_turn_end: 'Fim do turno do alvo', target_turn_start: 'Início do turno do alvo', temp_hp: 'PV temporários', thrown: 'Arremesso',
  transmuted: 'Transmutada', turn_end: 'Fim do turno', turn_start: 'Início do turno', turn_start_roll: 'Rolagem no início do turno',
  twenty: 'Vinte', twinned: 'Duplicada', twoHanded: 'Com duas mãos', two_handed: 'Duas mãos', two_weapon_fighting: 'Combate com duas armas',
  unarmed: 'Desarmado', unarmed_damage: 'Dano desarmado', unarmed_damage_type: 'Tipo de dano desarmado', unconscious: 'Inconsciente',
  unlimited: 'Ilimitado', unproficient_skills: 'Perícias sem proficiência', user_turn_end: 'Fim do turno do usuário',
  user_turn_start: 'Início do turno do usuário', versatile: 'Versátil', vision_range: 'Alcance da visão', walk: 'Caminhada',
  weaponCategory: 'Categoria de arma', weaponId: 'Arma', weaponProperty: 'Propriedade de arma', wearingArmor: 'Usando armadura',
  wieldingShield: 'Empunhando escudo', zero_hp_save: 'Salvaguarda ao cair a 0 PV', zero_hp_ward: 'Proteção ao cair a 0 PV',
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
  equipment: 'Concessão de equipamento', grant_spell: 'Magia concedida', grant_sense: 'Sentido', grant_speed: 'Deslocamento concedido', set_minimum_score: 'Atributo mínimo',
  condition: 'Condição', half_proficiency: 'Meia proficiência', resource: 'Recurso', feature_use: 'Uso de característica',
  reminder: 'Lembrete', d20_rule: 'Regra do d20', d20_bonus: 'Bônus de dado', extra_damage: 'Dano extra',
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
  acid: 'Ácido', bludgeoning: 'Concussão', cold: 'Frio', fire: 'Fogo', force: 'Energia', lightning: 'Elétrico',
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
export const fieldLabel = (key: string): string => (Object.hasOwn(FIELDS, key) ? FIELDS[key] : undefined) ?? humanize(key);

/** O rótulo de um valor fixo (tipo de efeito, enum). */
export const valueLabel = (value: unknown): string => {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number') return String(value);
  const text = String(value);
  return (Object.hasOwn(VALUES, text) ? VALUES[text] : undefined) ?? targetCodeLabel(text) ?? (Object.hasOwn(SKILL_LABEL,text) ? SKILL_LABEL[text as keyof typeof SKILL_LABEL] : undefined) ?? humanize(text);
};

/** Distinguish the native categories of a discriminated effect without
 * displaying six indistinguishable proficiency options. */
export function variantLabel(variant: JsonSchema, discriminator: string | undefined, index: number): string {
  if (variant.title) return variant.title;
  if (variant.const !== undefined) return valueLabel(variant.const);
  const key = variantKey(variant, discriminator, index);
  const category = variant.properties?.category?.const;
  return key === 'grant_proficiency' && typeof category === 'string'
    ? valueLabel(key) + ': ' + valueLabel(category)
    : valueLabel(key);
}

/** As opções fixas variam de sentido quando o mesmo código serve a duas regras. */
export function fieldValueLabel(key: string, value: unknown, options: readonly unknown[] = []): string {
  const context = key === 'category' && options.includes('medium') && options.includes('heavy') ? 'armorCategory'
    : key === 'category' && options.includes('simple') && options.includes('martial') ? 'weaponCategory' : key;
  if (context === 'rarity' && value === 'legendary') return 'Lendário';
  if (context === 'lootType' && typeof value === 'string' && Object.hasOwn(LOOT_TYPE_LABEL, value)) return LOOT_TYPE_LABEL[value as keyof typeof LOOT_TYPE_LABEL];
  if (context === 'weaponProperty' && value === 'range') return 'Alcance';
  if (context === 'weaponProperty' && value === 'reach') return 'Extensão';
  if (context === 'armorCategory' && value === 'medium') return 'Média';
  if (context === 'armorCategory' && value === 'light') return 'Leve';
  if (context === 'armorCategory' && value === 'heavy') return 'Pesada';
  if (context === 'weaponCategory' && value === 'simple') return 'Armas simples';
  if (context === 'weaponCategory' && value === 'martial') return 'Armas marciais';
  return valueLabel(value);
}

/** Alvos parametrizados de bônus e vantagens: os códigos continuam ingleses no motor. */
export function targetCodeLabel(value: string): string | undefined {
  const [group, id, extra] = value.split('.');
  if (!id || extra !== undefined) return undefined;
  const ability = Object.hasOwn(ABILITY_LABEL, id) ? ABILITY_LABEL[id as keyof typeof ABILITY_LABEL].long : undefined;
  const skill = Object.hasOwn(SKILL_LABEL, id) ? SKILL_LABEL[id as keyof typeof SKILL_LABEL] : undefined;
  if (group === 'save' && ability) return 'Salvaguarda de ' + ability;
  if (group === 'check' && ability) return 'Teste de ' + ability;
  if (group === 'skill' && skill) return 'Perícia: ' + skill;
  if (group === 'passive' && skill) return 'Valor passivo: ' + skill;
  const attacks: Readonly<Record<string, string>> = { melee: 'corpo a corpo', ranged: 'à distância', spell: 'mágico' };
  const attack = Object.hasOwn(attacks, id) ? attacks[id] : undefined;
  if (attack && (group === 'attack' || group === 'damage')) return (group === 'attack' ? 'Ataque ' : 'Dano ') + attack;
  return undefined;
}
