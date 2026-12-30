import type { ActivityCostStatus } from './item-activity-costs';
import type { ContainerView } from './containers';
import type { AttackRider } from './attack-riders';
import type { SheetFeatureUse } from './feature-uses';
import type { SheetDamageReaction, SheetRollReaction } from './damage-reactions';
import type { SheetSelfInspiration } from './inspiration';
import type { SummonView } from './summons';
import type { Ability, CreatureType, DamageType, Condition, Sense, Size, Skill, WeaponMastery } from '../schemas/common';
import type { Predicate } from '../schemas/predicate';
import type { Area } from '../schemas/area';
import type { ChoiceOptions, EquipmentGrant, EquipmentChoiceLock, Feature } from '../schemas/source';
import type { SourceKindSchema } from '../schemas/character';
import type { Effect, MetamagicOption, ResourceRecharge, SpellBoostFilter, SpellUsesSchema, TriggerMoment } from '../schemas/effect';
import type { VisionProfile } from './vision';
import type { z } from 'zod';

/** De onde veio um valor: fonte de construção, item, ajuste do mestre ou regra do motor. */
export interface SourceLabel {
  kind: z.infer<typeof SourceKindSchema> | 'item' | 'adjustment' | 'rule';
  id: string;
  name: string;
}

/** Uma parcela de um número da ficha, com rótulo para a UI ("Modificador de FOR", "Anel de Proteção"). */
export interface Contribution {
  label: string;
  value: number;
  source?: SourceLabel | undefined;
}

/** Número calculado e a conta completa. */
export interface Stat {
  total: number;
  parts: Contribution[];
}

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

/** Regra de Teste d20 já resolvida (`d20_rule`, docs/effects-spec.md 3.17): `minimum_total` com o valor do atributo calculado. */
export type D20Rule =
  | { rule: 'reroll'; on: number }
  | { rule: 'minimum_die'; value: number }
  | { rule: 'minimum_total'; value: number }
  | { rule: 'auto_success' }
  | { rule: 'count_as_20'; min: number };

export type SourcedD20Rule = D20Rule & { source: SourceLabel };

/** Estado de vantagem/desvantagem de uma rolagem (regra 2024: uma de cada se anulam). */
export interface RollState {
  mode: RollMode;
  advantage: SourceLabel[];
  disadvantage: SourceLabel[];
  /**
   * Vale só em certas rolagens: `when` depende do contexto (ex.: `against` uma
   * condição) ou o efeito tem `note`. A UI mostra o lembrete; na Fase 4 o
   * motor avalia `when` na rolagem concreta.
   */
  situational: { kind: 'advantage' | 'disadvantage'; source: SourceLabel; when?: Predicate | undefined; note?: string | undefined }[];
  /** Regras `d20_rule` que valem nesta rolagem (Halfling Luck, Reliable Talent), aplicadas por `rollD20`. */
  rules: SourcedD20Rule[];
  /** Falha automática contra a CD (condições: Paralisado em salvaguarda de FOR/DES). */
  autoFail: SourceLabel[];
  /** Regras com `when` que depende do contexto da rolagem (Greater Magic Resistance, contra magia): lembrete. */
  situationalRules: (SourcedD20Rule & { when?: Predicate | undefined; note?: string | undefined })[];
  /** Dados somados ou subtraídos (`d20_bonus`: Bless, Guidance), rolados a cada rolagem. */
  bonusDice: BonusDie[];
  /** Os de `when` desconhecido ou com `note`: lembrete, ou valem quando a rolagem confirma o contexto. */
  situationalBonusDice: (BonusDie & { when?: Predicate | undefined; note?: string | undefined })[];
}

/** Um dado somado ao Teste d20 (`d20_bonus`), com a fonte. */
export interface BonusDie {
  dice: string;
  subtract: boolean;
  source: SourceLabel;
}

export interface RollStat extends Stat {
  roll: RollState;
}

export type ProficiencyLevel = 'none' | 'proficient' | 'expertise';

export interface SkillStat extends RollStat {
  ability: Ability;
  proficiency: ProficiencyLevel;
  passive: Stat;
}

/** Teste de ferramenta; o mestre determina o atributo e a perícia relevantes (SRD 5.2.1). */
export interface ToolCheckTarget {
  kind: 'tool';
  toolId: string;
  instanceId?: string | undefined;
  ability?: Ability | undefined;
  skill?: Skill | undefined;
}

/** Teste calculado da ferramenta, com a conta e as regras do d20. */
export interface ToolCheckStat extends RollStat {
  toolId: string;
  instanceId?: string | undefined;
  name: string;
  ability: Ability;
  skill?: Skill | undefined;
  proficiency: ProficiencyLevel | 'half';
  toolProficiency: ProficiencyLevel | 'half';
  utilize: string;
}

export interface SaveStat extends RollStat {
  proficient: boolean;
}

export interface AbilityStat extends Stat {
  modifier: number;
}

export interface WeaponAttack {
  itemId: string;
  instanceId: string;
  name: string;
  kind: 'melee' | 'ranged';
  ability: Ability;
  proficient: boolean;
  attack: RollStat;
  /** `dieMinimum`: cada dado de dano abaixo disto vale isto (Great Weapon Fighting). */
  damage: { dice: string; bonus: Stat; type: DamageType; dieMinimum?: { value: number; source: SourceLabel } | undefined };
  /** Dano extra ao acertar (Radiant Strikes, Vicious Weapon), com a fonte. */
  extraDamage: { dice: string; type: DamageType; source: SourceLabel }[];
  /** Dano extra que depende do alvo, do d20 ou de escolha (nota 0077). */
  riders: AttackRider[];
  /** Os dados da arma rolados duas vezes no acerto, fica o maior (Savage Attacker; nota 0086). Não no Ataque Desarmado. */
  damageTwice?: { oncePerTurn: boolean; source: SourceLabel } | undefined;
  /** Menor resultado do d20 que faz Acerto Crítico (20 sem efeitos `crit_range`). */
  critRange: number;
  /** Dano com duas mãos (propriedade Versatile). */
  versatileDice?: string | undefined;
  /** Mínimo por dado de dano no uso com duas mãos da arma Versatile. */
  versatileDieMinimum?: { value: number; source: SourceLabel } | undefined;
  range?: { normal: number; long: number } | undefined;
  reach: number;
  /** Ausente no Ataque Desarmado, que não tem maestria. */
  mastery?: { property: WeaponMastery; available: boolean } | undefined;
  /** A arma tem a propriedade Light: pode fazer o ataque extra dela (nota 0104). */
  light: boolean;
  /** A arma do pacto (nota 0104). */
  pact?: true | undefined;
  /** Outros tipos de dano à escolha no ataque: os da arma do pacto (nota 0104) ou o Force do Empowered Strikes (nota 0105). */
  damageTypes?: DamageType[] | undefined;
}

export interface GrantedSpell {
  spellId: string;
  ability: Ability;
  uses: z.infer<typeof SpellUsesSchema>;
  /** Usos sem espaço de magia já resolvidos (proficiência, tabela por nível); ausente para `at_will`/`slot`. */
  count?: number | undefined;
  /** Magia sempre preparada pela característica, fora do limite de seleção. */
  alwaysPrepared?: true;
  saveDc: number;
  attackBonus: number;
  source: SourceLabel;
}

export interface ClassSpellcasting {
  classId: string;
  ability: Ability;
  saveDc: Stat;
  attack: Stat;
  /** Quantidade de magias preparadas pelo nível da classe. */
  preparedSpells: number;
  cantrips: string[];
  /** Magias de nível 1+ conhecidas (no grimório, para o Mago). */
  spells: string[];
  /** Lista efetiva da preparação de Mago ou Druida, quando projetada. */
  preparedSpellIds?: string[] | undefined;
}

export interface Spellcasting {
  classes: ClassSpellcasting[];
  /** Espaços por nível de magia (índice 0 = nível 1), somando as classes conjuradoras. */
  slots: number[];
  /** Espaços da Magia de Pacto (Bruxo), separados dos demais. */
  pactSlots?: { count: number; level: number } | undefined;
  granted: GrantedSpell[];
  /** Falso vestindo armadura sem treinamento. */
  canCast: boolean;
  /** Magias do personagem que exigem Concentração (nota 0045). */
  concentration: string[];
  /** Magias cuja Concentração o dano não quebra (`keep_concentration`). */
  keepConcentration: string[];
  /** Magias que o personagem pode conjurar e como (nota 0053). */
  castable: CastableSpell[];
  /** Vantagem, Desvantagem e regras do d20 dos ataques de magia; o bônus vem de quem conjura (nota 0055). */
  attackRoll: RollState;
}

/** De onde vem a magia conjurável: o atributo, a CD e o bônus de ataque (classe ou magia concedida). */
export interface SpellCaster {
  ability: Ability;
  saveDc: number;
  attack: Stat;
  /** A magia não preparada do grimório só pode ser usada como ritual por esta fonte. */
  ritualOnly?: true | undefined;
}

/** Uma magia conjurável: o círculo (0 = truque), as tags e as formas de conjurar. */
export interface CastableSpell {
  spellId: string;
  level: number;
  ritual: boolean;
  concentration: boolean;
  /** Pode usar um espaço de magia (magia de classe, ou concedida que aceita espaços). */
  slots: boolean;
  /** Sem espaço: truque, concedida à vontade, ou concedida com usos por descanso (o recurso que ela gasta). */
  free?: 'cantrip' | 'at_will' | { resourceId: string } | undefined;
  /** Atributos com que pode ser conjurada (uma magia pode vir de duas classes), sem repetir; a de maior CD primeiro. */
  casters: SpellCaster[];
}

/** Classe em que o personagem pode ganhar o próximo nível. `problems` vazio = pode. */
export interface LevelUpOption {
  classId: string;
  /** Primeiro nível nesta classe (multiclasse: confere os atributos mínimos). */
  multiclass: boolean;
  problems: string[];
}

/** Uma entrada do inventário como a ficha mostra. */
export interface InventoryActivityLine {
  uses?: { max: number; available: number; recovery: 'short_rest' | 'long_rest' | 'dawn' | 'manual'; amount?: number | undefined } | undefined;
  costs?: ActivityCostStatus[] | undefined;
  id: string;
  name: string;
  activation: 'carried' | 'equipped' | 'attuned';
  time?: 'action' | 'bonus' | 'reaction' | 'minute' | 'hour' | 'special' | undefined;
  quantity: number;
  problem?: string | undefined;
  use: NonNullable<InventoryLine['use']>;
}
export interface InventoryLine {
  activities?: InventoryActivityLine[];
  /** Presente apenas na apresentação narrativa não identificada. */
  unidentifiedDescription?: string;
  instanceId: string;
  itemId: string;
  /** Nome exibido: variante e item base ("Weapon, +1 (Longsword)"), ou o nome do item. */
  name: string;
  /** Tipo do item físico (o item base, num item mágico genérico); ausente se a entrada é inválida. */
  kind?: 'weapon' | 'armor' | 'tool' | 'gear' | 'magic_item' | undefined;
  quantity: number;
  /** Peso em libras por unidade e da pilha; ausentes se não conhecido. */
  unitWeight?: number | undefined;
  totalWeight?: number | undefined;
  equipped: boolean;
  attuned: boolean;
  /** O item exige sintonização para funcionar. */
  requiresAttunement: boolean;
  /** Os efeitos do item valem agora (vestido, sintonizado ou só carregado, conforme o item). */
  active: boolean;
  /** O item pode ser usado (nota 0074): quantos alvos e as opções à escolha. */
  /** `area`: a área do uso, para o gabarito no mapa (nota 0102); `charges`: as cargas por uso. */
  use?: { targets: 'one' | 'many'; options: string[]; area?: Area | undefined; charges?: number | undefined; /** Até quantas cargas quem usa escolhe gastar (Ring of the Ram; nota 0117). */ maxCharges?: number | undefined; /** Age numa arma do alvo (Oil of Sharpness; nota 0116); `ranged`: também à distância (o veneno; nota 0127). */ weapon?: true | undefined; weaponRanged?: true | undefined; /** Poção de cura elegível às regras homebrew de poção (nota 0384). */ healingPotion?: { dice: string; max?: number | undefined } | undefined } | undefined;
  /** A magia do pergaminho (nota 0076); `null` se a entrada não tem magia. `problem`: por que não dá para ler. `checkDc`: o teste exigido. */
  scroll?: { spell: string | null; problem?: string | undefined; checkDc?: number | undefined } | undefined;
  /** Cargas desta cópia e as magias que elas conjuram (nota 0075). */
  charges?:
    | {
        max: number;
        available: number;
        /** Dados recuperados ao amanhecer. */
        regain?: string | undefined;
        spells: ItemLineSpell[];
      }
    | undefined;
  /** As magias de um item sem cargas, que custam 0 (Wind Fan, os itens à vontade e as poções; nota 0115). */
  spells?: ItemLineSpell[] | undefined;
  /** As criaturas que o item invoca (nota 0119). */
  summon?: SummonView | undefined;
}

/** Uma magia que o item conjura, com os custos possíveis (nota 0075). */
export interface ItemLineSpell {
  spellId: string;
  name: string;
  level: number;
  note?: string | undefined;
  costs: { charges: number; level: number }[];
}

export interface PendingChoice {
  stepIndex: number;
  source: SourceLabel;
  choiceId: string;
  count: number;
  options: ChoiceOptions;
  /**
   * Ids que podem ser escolhidos, já filtrados pela categoria, pela lista,
   * pelos pré-requisitos e pelo que o personagem já tem. O motor valida a
   * seleção de novo ao aplicá-la.
   */
  candidates: string[];
  /** Um id pode aparecer mais de uma vez nos picks (`ability_score`: repetir = +2). */
  repeatable: boolean;
}

export type IssueCode =
  | 'missing_step'
  | 'unknown_reference'
  | 'invalid_selection'
  | 'unexpected_selection'
  | 'prerequisite_not_met'
  | 'duplicate_feat'
  | 'size_required'
  | 'multiple_armor'
  | 'too_many_attuned'
  | 'invalid_item'
  | 'attunement_restricted'
  | 'armor_untrained'
  | 'shield_untrained'
  | 'not_supported';

export interface Issue {
  severity: 'error' | 'warning';
  code: IssueCode;
  /** Texto em pt-BR para a UI. */
  message: string;
  stepIndex?: number | undefined;
  choiceId?: string | undefined;
}

export interface SheetFeature {
  feature: Feature;
  source: SourceLabel;
}

export interface Defenses {
  /** Reduções roladas a cada dano do tipo (Ring of Warmth), aplicadas por `applyDamage`. */
  damageReductions: { damageType: DamageType; amount: string; source: SourceLabel }[];
  resistances: { damageType: DamageType; sources: SourceLabel[] }[];
  vulnerabilities: { damageType: DamageType; sources: SourceLabel[] }[];
  damageImmunities: { damageType: DamageType; sources: SourceLabel[] }[];
  conditionImmunities: { condition: Condition; sources: SourceLabel[] }[];
}

/** Vantagem ou Desvantagem de quem ataca a criatura (`attacks_against`; nota 0062). */
export interface AttacksAgainst {
  mode: 'advantage' | 'disadvantage' | 'no_advantage' | 'miss';
  from?: readonly CreatureType[] | undefined;
  note?: string | undefined;
  /** Para depois do dano e com Deslocamento 0 (Cloak of Displacement; nota 0147). */
  suppressible?: true | undefined;
  source: SourceLabel;
}

/** Carga derivada: soma conhecida, sem inventar pesos ausentes. */
export interface InventoryLoad {
  itemWeight: number;
  coinWeight: number;
  weight: number;
  unknownItems: number;
  capacity?: number | undefined;
  pushDragLift?: number | undefined;
  melded: boolean;
  /** Ausente se a regra opcional estiver desativada. */
  movementPenalty?: number | undefined;
  status: 'within' | 'overloaded' | 'unknown';
}

export interface EquipmentGrantOffer {
  key: string;
  source: SourceLabel;
  grant: EquipmentGrant;
  choices: EquipmentChoiceLock[];
  level: number;
}

export interface DerivedSheet {
  equipmentGrants?: EquipmentGrantOffer[];
  containers?: ContainerView[];
  /** Sem escolhas pendentes nem erros. */
  complete: boolean;
  pending: PendingChoice[];
  issues: Issue[];
  /** Opções do próximo nível (todas as classes do compêndio); vazio sem classe ou no nível 20. */
  levelUp: LevelUpOption[];
  inventory: InventoryLine[];
  inventoryLoad: InventoryLoad;
  /** Itens sintonizados e o limite (3 mais efeitos `attunement_slots`). */
  attunement: { used: number; limit: number };

  level: number;
  classes: { classId: string; level: number; subclassId?: string | undefined }[];
  speciesId?: string | undefined;
  backgroundId?: string | undefined;
  /** O nome do antecedente (o próprio, nota 0131, não está no compêndio). */
  backgroundName?: string | undefined;
  size?: Size | undefined;
  /** A forma ativa (Wild Shape, Shapechange; nota 0121): o bloco por cima da ficha. */
  form?: { monsterId: string; name: string } | undefined;
  /** As formas de Fera conhecidas para o Wild Shape (nota 0121). */
  knownForms: { monsterId: string; name: string }[];
  proficiencyBonus: number;

  abilities: Record<Ability, AbilityStat>;
  hpMax: Stat;
  hitDice: { die: number; count: number }[];
  ac: Stat;
  initiative: RollStat;
  /** Salvaguarda contra a Morte: sem atributo; recebe `save.all` e `death_save`. */
  deathSave: RollStat;
  speed: { walk: Stat; fly: Stat; swim: Stat; climb: Stat; burrow: Stat };
  saves: Record<Ability, SaveStat>;
  skills: Record<Skill, SkillStat>;
  /** Testes de atributo sem perícia. */
  checks: Record<Ability, RollStat>;
  /** Testes das ferramentas conhecidas (inventário ou proficiência), e a variante pedida, se houver. */
  toolChecks: ToolCheckStat[];
  senses: { sense: Sense; range: number; source: SourceLabel }[];
  vision: VisionProfile;
  defenses: Defenses;
  attacksAgainst: AttacksAgainst[];
  /** Salvaguardas em que vale a Evasion (sem dano no sucesso, metade na falha), já sem ela se Incapacitado (nota 0086). */
  evasion: Ability[];
  proficiencies: {
    armor: string[];
    weapons: string[];
    tools: { id: string; level: ProficiencyLevel }[];
    languages: string[];
  };
  weaponMasteries: string[];
  attacks: WeaponAttack[];
  spellcasting: Spellcasting;
  /** Características que se usam na mesa (nota 0078). */
  featureUses: SheetFeatureUse[];
  /** O próprio dado de inspiração somado a uma rolagem que falhou (Peerless Skill; nota 0079). */
  selfInspirations: SheetSelfInspiration[];
  /** Reações ao sofrer dano, usadas na proposta de dano (nota 0088). */
  damageReactions: SheetDamageReaction[];
  /** Usos na rolagem de outra criatura (Cutting Words, Improve Fate; nota 0090). */
  rollReactions: SheetRollReaction[];
  /**
   * Ataques por ação Attack no seu turno (Extra Attack; nota 0104): `attacks`
   * com qualquer arma, `pactAttacks` com a arma do pacto (Thirsting Blade).
   * `twoWeaponFighting`: o ataque extra da Light soma o modificador ao dano.
   */
  attackAction: { attacks: number; pactAttacks: number; twoWeaponFighting: boolean };
  /** Pode vincular uma arma ao pacto (Pact of the Blade); `instanceId`: a vinculada. */
  pactWeapon?: { ability: Ability; instanceId?: string | undefined; source: SourceLabel } | undefined;
  /** Reforços das magias ao conjurar, com os números já calculados (`spell_boost`; nota 0103). */
  spellBoosts: SheetSpellBoost[];
  /** Vantagem nos ataques contra certos alvos (`attack_advantage`; nota 0105). Um de mesmo id que vem depois substitui. */
  attackAdvantages: SheetAttackAdvantage[];
  /** As maestrias que podem trocar a da arma num ataque (Tactical Master; nota 0105). */
  masterySwap: WeaponMastery[];
  /** Quem acerta o personagem tem Desvantagem nos outros ataques contra ele no turno (Multiattack Defense; nota 0106). */
  hitDefense: boolean;
  /** Os tipos de dano dos ataques do personagem que ignoram a Resistência do alvo (Overcome Defenses; nota 0106). */
  ignoreResistance: DamageType[];
  /** As opções de Metamagic conhecidas e o que as muda enquanto um estado está ativo (nota 0109). */
  metamagic: SheetMetamagic;
  /** Troca entre espaços de magia e pontos (Font of Magic; nota 0109): os círculos que já se pode criar. */
  slotConversion?: { name: string; resourceId: string; create: { slotLevel: number; cost: number }[]; source: SourceLabel } | undefined;
  /** As magias em que quem conjura protege criaturas da salvaguarda (Sculpt Spells; nota 0114). O último vale. */
  sculptSpells?: { name: string; spell: SpellBoostFilter; source: SourceLabel } | undefined;
  /** Um Acerto Crítico contra o personagem vira um acerto normal (Adamantine Armor; nota 0116). */
  critImmunity: boolean;
  /** A CA a mais e a Resistência contra os ataques de um alcance (Arrow-Catching Shield, Shield of Missile Attraction; nota 0116). */
  defenseAgainst: { range: 'melee' | 'ranged'; ac: number; resistance: boolean; weaponOnly: boolean; source: SourceLabel }[];
  /** A cura dos Dados de Vida: o dobro e o dado no máximo (Periapt of Wound Closure, Potion of Vitality; nota 0116). */
  hitDieHealing: { double: boolean; maximum: boolean };
  /** As auras do personagem para os aliados, juntadas por id (Aura of Protection; nota 0114). */
  allyAuras: SheetAllyAura[];
  /** O que cada descanso devolve além do normal (Tireless, Resourceful; nota 0112). */
  restRecovery: { rest: 'short' | 'long'; exhaustion: number; heroicInspiration: boolean; source: SourceLabel }[];
  /** Quem tem a marca deste personagem cai a 0 PV e fica com `hp` (Gift of the Protectors; nota 0112). O último vale. */
  zeroHpWard?: { name: string; mark: string; resourceId: string; hp: number; source: SourceLabel } | undefined;
  /** Beacon of Hope (nota 0140): a cura recupera o máximo possível (os dados no máximo). */
  maxHealing?: true | undefined;
  /** Dano extra num 20 natural que acerta: o valor do atributo (Overwhelming Strike; nota 0112). O maior vale. */
  natural20Damage?: { name: string; amount: number; source: SourceLabel } | undefined;
  /** Ao conjurar com espaço até `maxSlotLevel`, um d`die` igual ao círculo devolve o espaço (Free Casting; nota 0111). O último vale. */
  slotRefund?: { name: string; maxSlotLevel: number; die: number; source: SourceLabel } | undefined;
  /** Dano máximo numa magia conjurada com espaço (Overchannel; nota 0110). O último vale. */
  overchannel?: SheetOverchannel | undefined;
  /** Usos ao cair a 0 PV (Relentless Endurance, Relentless Rage; nota 0089). Um de mesmo id que vem depois substitui. */
  zeroHp: { id: string; name: string; resourceId: string; hp: number; save?: { ability: Ability; dc: number; step: number } | undefined; whileFeature?: string | undefined; source: SourceLabel }[];
  feats: { featId: string; source: SourceLabel }[];
  features: SheetFeature[];
  conditions: { condition: Condition; source: SourceLabel }[];
  exhaustion: number;  /** Lembretes e curas que o Host aplica nos momentos do combate (`reminder`, `turn_start_heal`; nota 0043). */
  triggers: SheetTrigger[];
  /** Recursos de uso limitado, já com o máximo (efeito `resource`; nota 0052). */
  resources: SheetResource[];
}

/** Metamagic (nota 0109): uma opção por id (a que vem depois substitui) e os reforços com o estado de que dependem. */
export interface SheetMetamagic {
  options: { option: MetamagicOption; name: string; resourceId: string; cost: number; source: SourceLabel }[];
  boosts: { boost: 'second_option' | 'free_once_per_turn'; name: string; whileFeature: string; source: SourceLabel }[];
}

/**
 * Uma aura para os aliados (nota 0114): o raio (o maior das fontes), os
 * efeitos com os números do dono e o dano em quem é inimigo e começa o turno dentro.
 */
export interface SheetAllyAura {
  id: string;
  name: string;
  radius: number;
  effects: Effect[];
  enemyTurnStart?: { amount: number; type: DamageType; name: string } | undefined;
  source: SourceLabel;
}

/** Overchannel (nota 0110): as magias que aceita, o maior círculo do espaço e o dano em quem conjura do segundo uso em diante. */
export interface SheetOverchannel {
  name: string;
  spell: SpellBoostFilter;
  maxSlotLevel: number;
  backlash: { die: number; damageType: DamageType };
  source: SourceLabel;
}

/** Vantagem nos ataques contra um alvo (nota 0105): marcado pela magia, Agarrado por você, ou que você errou antes. */
export interface SheetAttackAdvantage {
  id: string;
  name: string;
  against: { markedBy: string } | { grappledByYou: true } | { missed: true } | { marked: string };
  /** Só nos ataques com esta entrada do inventário (Oathbow; nota 0117). */
  instanceId?: string | undefined;
  source: SourceLabel;
}

/** Um reforço de magia (`spell_boost`) com o modificador ou o alcance já calculados (nota 0103). */
export interface SheetSpellBoost {
  spell: SpellBoostFilter;
  bonus:
    | { kind: 'damage'; value: number; once: boolean }
    | { kind: 'half_on_miss' }
    | { kind: 'healing'; base: number }
    | { kind: 'max_healing' }
    | { kind: 'self_heal'; base: number }
    | { kind: 'temp_hp'; amount: number }
    | { kind: 'range'; feet: number }
    | { kind: 'note'; text: string }
    | { kind: 'die'; sides: number };
  source: SourceLabel;
}

export interface SheetResource {
  id: string;
  name: string;
  max: number;
  recharge: ResourceRecharge;
  source: SourceLabel;
}

/** Efeito de um momento do combate, como a ficha o resolve. */
export type SheetTrigger =
  | { kind: 'reminder'; on: TriggerMoment; text: string; source: SourceLabel }
  /** Cura no início do turno, já com o modificador (mínimo 0). */
  /** `atZero`: só com 0 PV (Aura of Life; nota 0139). */
  | { kind: 'heal'; on: 'turn_start'; amount: number; bloodiedOnly: boolean; atZero?: true | undefined; source: SourceLabel };
