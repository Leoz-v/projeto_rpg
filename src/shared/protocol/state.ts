import { ActiveStudioPackagesSchema } from './studio-packages';
import { EquipmentGrantSchema, EquipmentChoiceLockSchema, HomebrewRulesSchema, InterceptionElementSchema, SpellAnimationSchema, teleportPartFields, TeleportAnimationSchema, ABILITY_ROLL_SETS, AbilitySchema, AreaSchema, BaseScoresSchema, CharacterSchema, CostSchema, ExhaustionCauseSchema, ConditionSchema, EffectDiceSchema, DamageTypeSchema, DiceSchema, EffectSchema, IdSchema, MetamagicOptionSchema, RepeatStageSchema, ShapeSchema, SkillSchema, SpellConditionEndSchema, CraftingProjectSchema, TravelSetupSchema, InventorySchema, SizeSchema, TriggerMomentSchema, WeaponMasterySchema, EnvironmentSchema, CreatureTypeSchema } from 'rules-engine/schemas';
import { z } from 'zod';
import { MapEffectsSchema } from '../map-effect';
import { MonsterEnvironmentsSchema, RollTablesSchema } from '../roll-tables';
import { CustomDiceTermsSchema, CustomDieScoreSchema, CustomRollFaceSchema } from './custom-dice';
import { ActorDiceStylesSchema, DiceRoleStylesSchema, DiceRollEffectsSchema, DiceRollFinishesSchema, InteractiveDicePolicySchema, SharedDiceAccessSchema, SharedDiceGroupPlaybackSchema, SharedDiceSchema, SharedDieEffectSchema, SharedDieFinishSchema, SharedDieFlickSchema, SharedDiePlaybackSchema, DiceStyleSchema, WorldDiceDesignsSchema, MAX_PENDING_TRAY_ROLLS, MAX_SHARED_THROW_DICE } from './shared-dice';
import { MAX_ADJUSTMENT_EFFECTS, MAX_ADJUSTMENTS, MAX_COMBATANTS, MAX_COINS, MAX_TABLE_CREATURES, MAX_ITEM_QUANTITY, MAX_HIT_POINTS, MAX_INITIATIVE, MAX_MAP_LIGHTS, MAX_MAP_WALLS, MAX_SAVE_TARGETS, MAX_SERVICE_UNITS, MAX_CRAFTING_PROJECTS, MAX_SPELL_OPTIONS, MAX_SUMMONED, MAX_SPELL_PARTS, MAX_TURN_TRIGGER_ITEMS, MIN_INITIATIVE } from './constants';
import { AttackUseSchema, ChatTextSchema, ChosenRiderSchema, ConcentrationSchema, ConditionSpellSchema, HitDiceSpentSchema, HitDieSchema, NpcHitDieSchema, NpcHitDiceSpentSchema, SpellSlotRefSchema, SpellSlotsSpentSchema, ResourcesSpentSchema, ConditionStateSchema, DeathSavesSchema, NpcLoyaltySchema, RollAgainstSchema, HitPointStateSchema, TokenHitPointStateSchema, InstanceIdSchema, LabelSchema, TableConditionSchema, TurnExpirySchema, SheetRollTargetSchema, NpcRollTargetSchema, MapCellPxSchema, MapCellsSchema, MapGridOffsetPxSchema, NameSchema, PointSchema, Sha256Schema, TokenElevationSchema, TokenLookSchema, TokenMiniatureSchema, TokenRotationSchema, UuidSchema } from './common';
import { WallSegmentSchema } from '../collision';
import { defaultMapLighting, MapLightingConfigSchema, MapLightSourceSchema, MapPropLightSettingsSchema, PropLightOverridesSchema } from '../lighting';
import { SELECTABLE_VISION_MODE_IDS, TOGGLEABLE_VISION_STATUSES } from 'rules-engine/vision';
import { MAX_TRAVEL_HOURS } from 'rules-engine/travel';
import { MapFogSchema, VisionFeetSchema } from './fog';
import { ItemSchema, SpellSchema } from 'rules-engine/schemas';
import { ContentCatalogSchema } from './content';
import { encounterQuantityBounds } from '../encounter-quantities';

export const SelectableVisionModeSchema = z.enum(SELECTABLE_VISION_MODE_IDS);
export const ToggleableVisionStatusSchema = z.enum(TOGGLEABLE_VISION_STATUSES);
export const DetectionFilterKindSchema = z.enum([
  'none',
  'outline',
  'outline_wave',
  'ping',
  'glow_yellow',
  'glow_magenta',
  'glow_green',
  'glow_cyan',
  'glow_teal',
  'glow_red',
  'glow_orange',
]);

/** Os efeitos temporários do combate (notas 0042, 0083, 0088, 0105 e 0142). */
export const TimedEffectKindSchema = z.enum(['sap', 'vex', 'slow', 'stunning', 'resistance', 'stored_element', 'roll_advantage', 'studied', 'steady', 'hamstring', 'staggering', 'sundering', 'defended', 'enfeebled', 'suppressed']);
export type TimedEffectKind = z.infer<typeof TimedEffectKindSchema>;

/** `SessionState` (docs/network-protocol.md, seção 5). */

export const RoleSchema = z.enum(['gm', 'player']);
export type Role = z.infer<typeof RoleSchema>;

export const VisibilitySchema = z.enum(['public', 'gm']);
export type Visibility = z.infer<typeof VisibilitySchema>;

export const RollRequestTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ability'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('save'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('skill'), skill: SkillSchema }),
]);

const RollRequestSchema = z.strictObject({
  id: UuidSchema,
  target: RollRequestTargetSchema,
  visibility: VisibilitySchema,
  recipients: z.array(z.strictObject({
    playerId: UuidSchema,
    characterId: UuidSchema,
    status: z.enum(['pending', 'rolled', 'cancelled']),
  })).min(1).max(MAX_COMBATANTS),
});
export type RollRequest = z.infer<typeof RollRequestSchema>;

export const PlayerSchema = z.strictObject({
  displayName: NameSchema,
  role: RoleSchema,
  connected: z.boolean(),
  sharedRollFinish: SharedDieFinishSchema.optional(),
});
export type Player = z.infer<typeof PlayerSchema>;

const entryBase = {
  id: UuidSchema,
  at: z.int().nonnegative(),
  authorId: UuidSchema,
  /** Tokens ocultos citados na entrada quando ela aconteceu (nota 0071). Nunca chega aos jogadores. */
  concealed: z.array(z.strictObject({ tokenId: UuidSchema, name: NameSchema })).max(MAX_COMBATANTS).optional(),
};

/** Textos curtos do log de uma rolagem (rótulos da conta, fontes, notas). */
const LogText = z.string().min(1).max(200);
const LogList = z.array(LogText).max(50);
const RecordedDiceTermSchema = z.strictObject({
  sides: z.int().min(1).max(100),
  count: z.int().min(1).max(200),
  total: z.int(),
  sign: z.union([z.literal(1), z.literal(-1)]).optional(),
  keep: z.enum(['kh1', 'kl1']).optional(),
  results: z.array(z.strictObject({
    face: z.int().min(1).max(100),
    status: z.enum(['kept', 'discarded', 'rerolled']),
    effective: z.int().min(1).max(100).optional(),
  })).min(1).max(200),
});
const RecordedDiceTermsSchema = z.array(RecordedDiceTermSchema).max(100);
export type RecordedDiceTerm = z.infer<typeof RecordedDiceTermSchema>;

const DieSchema = z.strictObject({
  sides: z.int().positive(), value: z.int().positive(), rolled: z.int().positive().optional(),
  custom: CustomRollFaceSchema.optional(),
  /** Face determinada pela regra, não pelo gerador aleatório. */
  fixed: z.literal(true).optional(),
});
const DamageGroupSchema = z.strictObject({
  dice: z.string().min(1).max(100),
  type: DamageTypeSchema,
  source: LogText.optional(),
  rolls: z.array(DieSchema).max(200),
  total: z.int(),
  diceTerms: RecordedDiceTermsSchema.optional(),
});
const PlaybackRollSchema = z.strictObject({
  rolls: z.array(DieSchema).min(1).max(200),
  total: z.int(),
  diceTerms: RecordedDiceTermsSchema.optional(),
});
const D20ModifierDiceSchema = z.array(z.strictObject({
  rolls: z.array(DieSchema).min(1).max(200),
  subtract: z.boolean(),
})).min(1).max(50).optional();
const EnvironmentRollSchema = PlaybackRollSchema.extend({
  targetTokenIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS).optional(),
});
const EnvironmentResultSchema = z.strictObject({
  targetTokenId: UuidSchema, targetName: NameSchema, total: z.int().nonnegative(),
  defenses: LogList, proposalId: UuidSchema.optional(),
  damageRoll: z.array(DamageGroupSchema.pick({ type: true, rolls: true, total: true })).min(1).max(20).optional(),
  checkRoll: z.strictObject({ dice: z.array(z.int().min(1).max(20)).min(1).max(2), total: z.int() }).optional(),
});
/**
 * Uma parte da magia já calculada para quem conjurou (notas 0055 e 0056):
 * dados no círculo usado. `count`: ataques ou projéteis (ataque, dano
 * direto) ou o máximo de alvos (salvaguarda, cura, condição; sem ele, sem
 * limite).
 */
const SpellEffectDamageSchema = z.array(z.strictObject({ dice: EffectDiceSchema, type: z.union([DamageTypeSchema, z.array(DamageTypeSchema).min(2).max(13)]) })).max(10);
const SpellEffectCountSchema = z.int().min(1).max(MAX_SAVE_TARGETS);
const SpellEffectConditionsSchema = z.array(ConditionSchema).max(15);
export const SpellEffectPartSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    label: LabelSchema.optional(),
    ...teleportPartFields,
  }),
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('attack'),
    damage: SpellEffectDamageSchema,
    count: SpellEffectCountSchema,
    attackKind: z.enum(['melee', 'ranged']),
    onMiss: z.literal('half').optional(),
    onHitConditions: SpellEffectConditionsSchema,
    conditionsEnd: SpellConditionEndSchema.optional(),
    /** Somado à primeira rolagem de dano só (Empowered Evocation; nota 0103). */
    bonusOnce: z.int().min(1).max(30).optional(),
    /** Quem conjura recupera metade do dano aplicado (Vampiric Touch; nota 0140). */
    drain: z.literal('half').optional(),
  }),
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('save'),
    damage: SpellEffectDamageSchema,
    count: SpellEffectCountSchema.optional(),
    ability: AbilitySchema,
    onSuccess: z.enum(['half', 'none']),
    onFailConditions: SpellEffectConditionsSchema,
    conditionChoice: z.literal(true).optional(),
    onFailEffects: z.array(EffectSchema).max(MAX_ADJUSTMENT_EFFECTS).default([]),
    options: z.array(z.strictObject({ label: LabelSchema, effects: z.array(EffectSchema).max(MAX_ADJUSTMENT_EFFECTS) })).max(MAX_SPELL_OPTIONS).default([]),
    conditionsEnd: SpellConditionEndSchema.optional(),
    /** No sucesso, Desvantagem no próximo ataque do alvo (Ray of Enfeeblement; nota 0142). */
    onSuccessNextAttack: z.literal('disadvantage').optional(),
    /** O alvo que falhou repete a salvaguarda (nota 0144), com o dano já calculado. */
    repeat: z
      .strictObject({
        at: z.enum(['turn_end', 'turn_start', 'action']).optional(),
        onDamage: z.enum(['normal', 'advantage']).optional(),
        damage: SpellEffectDamageSchema.optional(),
        whileCondition: TableConditionSchema.optional(),
        ability: AbilitySchema.optional(),
        /** As etapas (nota 0145). */
        stage: RepeatStageSchema.optional(),
      })
      .optional(),
    /** Quem é imune a esta condição passa sozinho (Sleep; nota 0145). */
    autoSuccessIfImmune: ConditionSchema.optional(),
    /** A área que fica no mapa (nota 0146). */
    zone: z.strictObject({ enter: z.literal(true).optional() }).optional(),
    breaksConcentration: z.literal(true).optional(),
  }),
  z.strictObject({ label: LabelSchema.optional(), kind: z.literal('damage'), damage: SpellEffectDamageSchema, count: SpellEffectCountSchema, bonusOnce: z.int().min(1).max(30).optional() }),
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('heal'),
    count: SpellEffectCountSchema.optional(),
    /** Expressão de dados já calculada, ou `full` (todos os PV). */
    healing: z.union([EffectDiceSchema, z.literal('full')]),
    temporary: z.literal(true).optional(),
    endConditions: SpellEffectConditionsSchema,
    /** O total dividido entre os alvos (`amounts` no `spell.effect`; Mass Heal, nota 0140). */
    split: z.literal(true).optional(),
  }),
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('condition'),
    count: SpellEffectCountSchema.optional(),
    conditions: SpellEffectConditionsSchema.min(1),
    conditionsEnd: SpellConditionEndSchema.optional(),
  }),
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('buff'),
    count: SpellEffectCountSchema.optional(),
    effects: z.array(EffectSchema).max(MAX_ADJUSTMENT_EFFECTS),
    options: z.array(z.strictObject({ label: LabelSchema, effects: z.array(EffectSchema).max(MAX_ADJUSTMENT_EFFECTS) })).max(MAX_SPELL_OPTIONS),
    /** Efeitos numa arma empunhada do alvo (`weaponId` no `spell.effect`). */
    weapon: z.strictObject({ nonmagical: z.literal(true).optional(), itemIds: z.array(IdSchema).optional(), spellcastingAbility: z.literal(true).optional() }).optional(),
    effectsEnd: z.enum(['caster_turn_start', 'caster_turn_end']).optional(),
    endConditions: SpellEffectConditionsSchema,
    /** PV máximos a mais, rolados por alvo, que também curam (Heroes' Feast; nota 0140). */
    hpMax: DiceSchema.optional(),
    /** Reação a uma entrada (Shield; nota 0141): `trigger` no `spell.cast`. */
    reaction: z.strictObject({ recheckAttack: z.literal(true), negates: z.array(IdSchema).max(10) }).optional(),
    /** Efeitos em quem conjura, ligados à mesma magia (Hunter's Mark; nota 0142). */
    casterEffects: z.array(EffectSchema).max(MAX_ADJUSTMENT_EFFECTS).default([]),
  }),
  /** Restauração (nota 0140): uma das opções, pelo `option` do `spell.effect`. */
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('cure'),
    count: SpellEffectCountSchema.optional(),
    options: z
      .array(
        z.strictObject({
          label: LabelSchema,
          conditions: z.array(TableConditionSchema).min(1).max(15).optional(),
          exhaustion: z.int().min(1).max(6).optional(),
          curses: z.enum(['one', 'all']).optional(),
          hpMax: z.literal(true).optional(),
        }),
      )
      .min(1)
      .max(MAX_SPELL_OPTIONS),
  }),
  /** De volta da morte (nota 0139): estabilizar quem está com 0 PV, ou reviver quem morreu. */
  z.strictObject({
    label: LabelSchema.optional(),
    kind: z.literal('revive'),
    count: SpellEffectCountSchema.optional(),
    mode: z.enum(['stabilize', 'revive']),
    hp: z.union([z.int().min(1).max(MAX_HIT_POINTS), z.literal('full')]).optional(),
    diedWithin: LabelSchema.optional(),
    penalty: z.int().min(1).max(10).optional(),
    endConditions: SpellEffectConditionsSchema,
    endAfflictions: z.literal(true).optional(),
  }),
  /** Ataque com a arma de quem conjura (True Strike; nota 0143): `weaponId` e o tipo escolhido no `spell.effect`. */
  z.strictObject({ label: LabelSchema.optional(), kind: z.literal('weapon_attack'), count: SpellEffectCountSchema.optional(), damageType: DamageTypeSchema, extra: DiceSchema.optional() }),
]);
export type SpellEffectPart = z.infer<typeof SpellEffectPartSchema>;

const SpellCastEffectSchema = z.strictObject({
  spellId: IdSchema,
  ability: AbilitySchema,
  saveDc: z.int().min(1).max(40),
  attackBonus: z.int().min(-20).max(40),
  parts: z.array(SpellEffectPartSchema).min(1).max(MAX_SPELL_PARTS),
  area: AreaSchema.optional(),
  /** A aparência escolhida para a magia (nota 0278); cada tela desenha. */
  animation: SpellAnimationSchema.optional(),
  /** O efeito da campanha ligado à magia (nota 0290). */
  mapEffect: UuidSchema.optional(),
});

/** Host-owned mechanical snapshot of a placed spell zone, not its chat message. */
export const SpellZoneCastSchema = z.strictObject({
  id: UuidSchema,
  characterId: UuidSchema.optional(),
  tokenId: UuidSchema.optional(),
  characterName: NameSchema,
  spellName: NameSchema,
  concentration: z.boolean(),
  effect: SpellCastEffectSchema,
});
export type SpellZoneCast = z.infer<typeof SpellZoneCastSchema>;

/**
 * O que a falha numa salvaguarda forçada faz (notas 0069 e 0091): condições
 * da ação do monstro, efeitos e condições da magia, ou de um item ou
 * característica. Fica na falha que espera e na entrada `save_roll`, para o
 * Host refazer a conta quando a salvaguarda muda depois.
 */
const SaveFailureFields = {
  /** Condições da ação do monstro `actorTokenId`. */
  impose: z.strictObject({ actorTokenId: UuidSchema, actionId: IdSchema }).optional(),
  /** Efeitos e condições da magia. */
  spell: z.strictObject({ entryId: UuidSchema, part: z.int().min(0).max(MAX_SPELL_PARTS - 1), option: z.int().min(0).optional(), condition: TableConditionSchema.optional(), zone: SpellZoneCastSchema.optional() }).optional(),
  /** Condições de um item usado (nota 0074) ou de uma característica (nota 0082), com o uso cujo dano não as encerra. */
  /** `destroy`: a falha destrói o alvo (a fenda dos talismãs, a Mace of Disruption; nota 0147). */
  item: z
    .strictObject({ label: LabelSchema, conditions: z.array(TableConditionSchema).max(15), origin: z.strictObject({ creatureType: CreatureTypeSchema.optional(), magical: z.boolean().optional() }).optional(), endsOnDamage: UuidSchema.optional(), until: TurnExpirySchema.optional(), destroy: z.literal(true).optional() })
    .refine((i) => i.conditions.length > 0 || i.destroy === true, { message: 'condições ou destroy' })
    .optional(),
  /** A forma da magia `entryId` (Polymorph; nota 0124). */
  form: z.strictObject({ entryId: UuidSchema, monsterId: IdSchema }).optional(),
  /** A salvaguarda repetida `id` (nota 0144): no sucesso, o que veio dela acaba. */
  repeat: z.strictObject({ id: UuidSchema }).optional(),
  /** A Exaustão de um perigo (nota 0132), com a causa que a prende. */
  exhaustion: z.strictObject({ label: LabelSchema, cause: ExhaustionCauseSchema.optional() }).optional(),
  /** O contágio ou a maldição (nota 0133): pega (`infect`) ou começa a rir (`laugh`, Cackle Fever). */
  affliction: z.strictObject({ id: IdSchema, event: z.enum(['infect', 'laugh']) }).optional(),
  /** A salvaguarda ao cair a 0 PV (Undead Fortitude; nota 0094): na falha, o monstro fica a 0 PV; no sucesso, com 1. */
  zeroHp: z.literal(true).optional(),
  /** O Counterspell (nota 0138): na falha, a magia `entryId` (o `spell_cast`) se dissipa; `by`, quem anulou. */
  counter: z.strictObject({ entryId: UuidSchema, by: NameSchema }).optional(),
};
export const SaveFailureSchema = z.strictObject(SaveFailureFields);
export type SaveFailure = z.infer<typeof SaveFailureSchema>;

/** Parte de magia usada por uma entrada (`spell.effect`): o `spell_cast` e o índice da parte. */
const SpellOfSchema = z.strictObject({ entryId: UuidSchema, part: z.int().min(0).max(MAX_SPELL_PARTS - 1) });
/** O d20 de uma rolagem, no log. */
const RollTurnSchema = z.strictObject({ round: z.int().positive(), turn: z.int().nonnegative() }).optional();

const d20Fields = {
  modifierDice: D20ModifierDiceSchema,
  mode: z.enum(['normal', 'advantage', 'disadvantage']),
  dice: z.array(z.int().min(1).max(20)).min(1).max(4),
  natural: z.int().min(1).max(20),
  modifier: z.int(),
  total: z.int(),
  critical: z.boolean(),
  fumble: z.boolean(),
  advantage: LogList,
  disadvantage: LogList,
  notes: LogList,
  reminders: LogList,
};

/**
 * Invocação oferecida por uma magia conjurada ou por um item (nota 0119): as
 * criaturas com nome, tamanho e quantas cabem no círculo usado, como o motor
 * calcula (`SummonView`). `random`: o Host sorteia a criatura.
 */
export const SummonOfferSchema = z.strictObject({
  options: z.array(z.strictObject({ monsterId: IdSchema, name: NameSchema, size: SizeSchema, count: z.int().min(1).max(MAX_SUMMONED) })).max(40),
  random: z.literal(true).optional(),
  range: z.int().min(5).max(1000),
  initiative: z.enum(['after', 'own']),
  vanish: z.literal(true).optional(),
  concentration: z.literal(true).optional(),
  unique: z.literal(true).optional(),
  duration: LabelSchema.optional(),
  withSummoner: z.literal(true).optional(),
  maxActive: z.int().min(1).max(MAX_SUMMONED).optional(),
  note: z.string().min(1).max(300).optional(),
  /**
   * O bloco dentro da magia (nota 0126): as variantes, quantas criaturas (ou
   * o limite pelo modificador, somando os pesos), as Resistências para quem
   * conjura escolher, o Life Bond e os números de quem conjurou no círculo usado.
   */
  block: z
    .strictObject({
      name: NameSchema,
      size: SizeSchema,
      variants: z.array(z.strictObject({ id: IdSchema, name: NameSchema, size: SizeSchema, weight: z.int().min(1).max(3) })).max(10),
      count: z.union([z.int().min(1).max(MAX_SUMMONED), z.literal('ability_modifier')]),
      sharedResistances: z.array(DamageTypeSchema).min(1).max(13).optional(),
      lifeBond: z.literal(true).optional(),
      params: z.strictObject({ level: z.int().min(1).max(9), attackBonus: z.int().min(-10).max(30), saveDc: z.int().min(1).max(40), abilityModifier: z.int().min(-5).max(10) }).optional(),
    })
    .optional(),
});
export type SummonOffer = z.infer<typeof SummonOfferSchema>;

/** Maestrias com ação de seguimento (`mastery.use`, nota 0038). */
export const MasteryActionSchema = z.enum(['cleave', 'graze', 'topple']);
export type MasteryActionKind = z.infer<typeof MasteryActionSchema>;

/** O grupo de um sorteio (nota 0327): os personagens da mesa ou, antes de eles existirem, a quantidade e o nível. */
export const PartyRequestSchema = z.union([
  z.strictObject({ characterIds: z.array(UuidSchema).min(1).max(20) }),
  z.strictObject({ count: z.int().min(1).max(20), level: z.int().min(1).max(20) }),
]);
export type PartyRequest = z.infer<typeof PartyRequestSchema>;

/** Um item pronto para um inventário e as moedas de um tesouro (nota 0328). */
export const TreasureItemSchema = z.strictObject({
  itemId: IdSchema, variantId: IdSchema.optional(), baseItemId: IdSchema.optional(), spellId: IdSchema.optional(), quantity: z.int().min(1).max(MAX_ITEM_QUANTITY),
});
export type TreasureItem = z.infer<typeof TreasureItemSchema>;
const CoinAmountSchema = z.int().min(0).max(MAX_COINS);
export const TreasureCoinsSchema = z.strictObject({ cp: CoinAmountSchema, sp: CoinAmountSchema, ep: CoinAmountSchema, gp: CoinAmountSchema, pp: CoinAmountSchema });
export type TreasureCoins = z.infer<typeof TreasureCoinsSchema>;
export const MAX_TREASURE_ITEMS = 50;
export const TreasureRequestSchema = z.strictObject({ party: PartyRequestSchema, size: z.enum(['pocket', 'small', 'large']) });
export type TreasureRequest = z.infer<typeof TreasureRequestSchema>;

/** O pedido de `encounter.generate` (nota 0327). */
export const EncounterRequestSchema = z.strictObject({
  party: PartyRequestSchema,
  difficulty: z.enum(['low', 'moderate', 'high']),
  environment: EnvironmentSchema.optional(),
  creatureType: CreatureTypeSchema.optional(),
  minCr: z.number().min(0).max(30).optional(),
  maxCr: z.number().min(0).max(30).optional(),
}).refine(({ minCr, maxCr }) => minCr === undefined || maxCr === undefined || minCr <= maxCr, 'O ND mínimo passa do máximo');
export type EncounterRequest = z.infer<typeof EncounterRequestSchema>;

const ChatFreeRollDieSchema = z.strictObject({ sides: z.int().positive(), value: z.int().positive(),
  custom: CustomRollFaceSchema.optional(), worldStyle: DiceStyleSchema.optional() });
const ChatFreeRollSchema = z.strictObject({
    kind: z.literal('roll'),
    ...entryBase,
    formula: z.string().min(1),
    label: LabelSchema.optional(),
    visibility: VisibilitySchema,
    diceTerms: RecordedDiceTermsSchema.optional(),
    sharedThrow: SharedDiePlaybackSchema.optional(),
    sharedGroup: SharedDiceGroupPlaybackSchema.optional(),
    rolls: z.array(ChatFreeRollDieSchema),
    total: z.int(),
    tableResult: z.string().min(1).max(2000).optional(),
    /** De qual tabela da campanha veio e as criaturas que dão um encontro (nota 0326). Só o mestre recebe. */
    tableOutcome: z.strictObject({
      tableId: UuidSchema, creatures: z.array(z.strictObject({ monsterId: IdSchema, count: z.int().min(1).max(1_000_000) })).max(MAX_TABLE_CREATURES),
      /** Os itens prontos e as moedas (nota 0328); ausentes nas rolagens antigas. */
      items: z.array(TreasureItemSchema).max(MAX_TREASURE_ITEMS).optional(), coins: TreasureCoinsSchema.optional(),
    }).optional(),
    trayPresented: z.literal(true).optional(),
    revealWith: UuidSchema.optional(),
});
const PendingTrayRollSchema = z.strictObject({
  id: UuidSchema, authorId: UuidSchema, formula: z.string().min(1).max(100), label: LabelSchema.optional(),
  slots: z.array(z.strictObject({ sides: z.int().positive(), thrown: z.boolean() })).min(1).max(MAX_SHARED_THROW_DICE),
  expiresAt: z.int().nonnegative(), lastThrowId: UuidSchema.optional(),
  // Saved only by the Host. Neither the network nor the Host's renderer receives it.
  result: ChatFreeRollSchema.optional(),
});
export type PendingTrayRoll = z.infer<typeof PendingTrayRollSchema>;
export function publicTrayRoll(pending: PendingTrayRoll): Omit<PendingTrayRoll, 'result'> {
  const copy = { ...pending };
  delete copy.result;
  return copy;
}

export const ChatEntrySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('message'), ...entryBase, text: ChatTextSchema }),
  ChatFreeRollSchema,
  z.strictObject({ kind: z.literal('tray_throw'), ...entryBase,
    rolls: z.array(ChatFreeRollDieSchema).min(1).max(MAX_SHARED_THROW_DICE), flick: SharedDieFlickSchema.optional(),
    sharedThrow: SharedDiePlaybackSchema.optional(), sharedGroup: SharedDiceGroupPlaybackSchema.optional(),
  }),
  /** Rolagem do mestre vista por um jogador (seção 2.12): sem fórmula, rótulo nem resultado. */
  z.strictObject({
    kind: z.literal('hidden_roll'),
    ...entryBase,
    /** Entrada sobre um token oculto: ocupa a posição no log, mas não aparece na tela (nota 0071). */
    silent: z.boolean().optional(),
  }),
  /** Teste d20 a partir da ficha (`roll.d20`): atributo, perícia, salvaguarda, iniciativa, morte ou ataque. */
  z.strictObject({
    kind: z.literal('d20_roll'),
    rollTurn: RollTurnSchema,
    ...entryBase,
    sheetLaunch: SharedDieFlickSchema.optional(),
    diceTerms: RecordedDiceTermsSchema.optional(),
    diceFinish: SharedDieFinishSchema.optional(),
    diceStyles: ActorDiceStylesSchema.optional(),
    characterId: UuidSchema,
    characterName: NameSchema,
    target: SheetRollTargetSchema,
    /** Nome do ataque (arma), quando o alvo é um ataque. */
    label: LabelSchema.optional(),
    visibility: VisibilitySchema,
    modifierDice: D20ModifierDiceSchema,
    mode: z.enum(['normal', 'advantage', 'disadvantage']),
    dice: z.array(z.int().min(1).max(20)).min(1).max(4),
    natural: z.int().min(1).max(20),
    modifier: z.int(),
    total: z.int(),
    critical: z.boolean(),
    fumble: z.boolean(),
    /** A conta do modificador. */
    parts: z.array(z.strictObject({ label: LogText, value: z.int() })).max(50),
    advantage: LogList,
    disadvantage: LogList,
    /** O que as regras do d20 fizeram (rolar de novo, mínimo, conta como 20). */
    notes: LogList,
    /** O que pode valer e a ficha não decide sozinha (circunstâncias). */
    reminders: LogList,
  }),
  /** Teste d20 avulso de um NPC, sem CD nem consequência de combate. */
  z.strictObject({
    kind: z.literal('npc_d20_roll'),
    rollTurn: RollTurnSchema,
    ...entryBase,
    diceFinish: SharedDieFinishSchema.optional(),
    diceStyles: ActorDiceStylesSchema.optional(),
    tokenId: UuidSchema,
    actorName: NameSchema,
    label: LabelSchema.optional(),
    target: z.union([NpcRollTargetSchema, z.strictObject({ kind: z.literal('death_save') })]),
    visibility: VisibilitySchema,
    ...d20Fields,
    diceTerms: RecordedDiceTermsSchema.optional(),
    parts: z.array(z.strictObject({ label: LogText, value: z.int() })).max(50),
  }),
  /** Dano de uma arma da ficha (`roll.damage`). */
  z.strictObject({
    kind: z.literal('damage_roll'),
    ...entryBase,
    sheetLaunch: SharedDieFlickSchema.optional(),
    diceFinish: SharedDieFinishSchema.optional(),
    diceStyles: ActorDiceStylesSchema.optional(),
    characterId: UuidSchema,
    characterName: NameSchema,
    label: LabelSchema,
    visibility: VisibilitySchema,
    critical: z.boolean(),
    groups: z.array(DamageGroupSchema).min(1).max(20),
    bonus: z.int(),
    total: z.int().nonnegative(),
    dieMinimum: z.strictObject({ value: z.int().positive(), source: LogText }).optional(),
  }),
  /** Ataque contra um token (`attack.make`): o d20 contra a CA e, no acerto, o dano depois das defesas do alvo. */
  z.strictObject({
    kind: z.literal('attack_roll'),
    rollTurn: RollTurnSchema,
    ...entryBase,
    sheetLaunch: SharedDieFlickSchema.optional(),
    diceTerms: RecordedDiceTermsSchema.optional(),
    diceFinish: SharedDieFinishSchema.optional(),
    diceStyles: ActorDiceStylesSchema.optional(),
    attackerName: NameSchema,
    /** O token de quem atacou, se estava no mapa, e se o ataque foi corpo a corpo ou à distância (as reações dos monstros; nota 0095). */
    attackerTokenId: UuidSchema.optional(),
    range: z.enum(['melee', 'ranged']).optional(),
    /** Nome do ataque (arma ou ação do monstro). */
    label: LabelSchema,
    targetTokenId: UuidSchema,
    targetName: NameSchema,
    visibility: VisibilitySchema,
    ...d20Fields,
    hit: z.boolean(),
    mirrorDice: z.array(z.int().min(1).max(6)).min(1).max(10).optional(),
    reflectionDie: DieSchema.optional(),
    damage: z
      .strictObject({
        groups: z.array(DamageGroupSchema).min(1).max(20),
        penaltyRolls: z.array(PlaybackRollSchema).min(1).max(50).optional(),
        discardedWeaponRoll: z.strictObject({ type: DamageTypeSchema, rolls: z.array(DieSchema).min(1).max(200), diceTerms: RecordedDiceTermsSchema.optional() }).optional(),
        bonus: z.int(),
        /** Dano depois de imunidades, resistências e vulnerabilidades do alvo. */
        total: z.int().nonnegative(),
        /** O que as defesas fizeram ("Resistência a Fogo: 10 → 5"). */
        defenses: LogList,
        /** Proposta para o mestre aplicar nos PV. */
        proposalId: UuidSchema,
      })
      .optional(),
    /** O efeito da campanha ligado à arma (nota 0290). */
    mapEffect: UuidSchema.optional(),
    /** Arma da ficha que fez o ataque (ausente em ações de monstro). */
    weapon: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema }).optional(),
    /** Maestria da arma: o que ela faz agora e a ação de seguimento, se houver. */
    mastery: z.strictObject({ property: WeaponMasterySchema, action: MasteryActionSchema.optional(), notes: LogList }).optional(),
    /** Segundo ataque do Cleave: o `attack_roll` de origem. */
    masteryOf: UuidSchema.optional(),
    /** Ataque de magia (`spell.effect`): o `spell_cast` e a parte. */
    spellOf: SpellOfSchema.optional(),
    /** O ataque de magia que errou e foi rolado de novo (Seeking Spell; nota 0110). */
    rerollOf: UuidSchema.optional(),
  }),
  /** Salvaguarda forçada (`save.force`): a CD, o dano rolado uma vez e o resultado de cada alvo. */
  z.strictObject({
    kind: z.literal('save_roll'),
    rollTurn: RollTurnSchema,
    ...entryBase,
    /** Quem causa o efeito (token do monstro, ou quem pediu, num efeito informado). */
    actorName: NameSchema,
    label: LabelSchema,
    ability: AbilitySchema,
    dc: z.int().min(1).max(40),
    onSuccess: z.enum(['half', 'none']),
    visibility: VisibilitySchema,
    /** Dano rolado uma vez para todos os alvos (antes de sucesso e defesas). */
    damage: z.strictObject({ groups: z.array(DamageGroupSchema).min(1).max(20), total: z.int().nonnegative() }).optional(),
    /** Condições que a falha impõe (aplicar é da Fase 5). */
    conditions: z.array(ConditionSchema).max(15),
    /** Salvaguarda do Topple: o `attack_roll` de origem. */
    masteryOf: UuidSchema.optional(),
    /** Salvaguarda de magia (`spell.effect`): o `spell_cast` e a parte. */
    spellOf: SpellOfSchema.optional(),
    /** Contra o quê (as Vantagens circunstanciais) e a Vantagem ou Desvantagem declarada, para rolar de novo (nota 0091). */
    against: RollAgainstSchema.optional(),
    declared: z.strictObject({ advantage: z.literal(true).optional(), disadvantage: z.literal(true).optional() }).optional(),
    /** O que a falha faz, para o Host aplicar ou desfazer quando a salvaguarda muda depois (nota 0091). */
    failure: SaveFailureSchema.optional(),
    results: z
      .array(
        z.strictObject({
          targetTokenId: UuidSchema,
          targetName: NameSchema,
          mode: d20Fields.mode,
          dice: d20Fields.dice,
          diceFinish: SharedDieFinishSchema.optional(),
          diceStyles: ActorDiceStylesSchema.optional(),
          diceTerms: RecordedDiceTermsSchema.optional(),
          modifierDice: D20ModifierDiceSchema,
          natural: d20Fields.natural,
          modifier: z.int(),
          total: z.int(),
          success: z.boolean(),
          advantage: LogList,
          disadvantage: LogList,
          notes: LogList,
          reminders: LogList,
          damage: z.strictObject({ total: z.int().nonnegative(), defenses: LogList, proposalId: UuidSchema.optional() }).optional(),
        }),
      )
      .min(1)
      .max(MAX_SAVE_TARGETS),
  }),
  /** Dano do Graze (`mastery.use`): o modificador do ataque, mesmo errando, depois das defesas do alvo. */
  z.strictObject({
    kind: z.literal('mastery_damage'),
    ...entryBase,
    /** O `attack_roll` de origem. */
    masteryOf: UuidSchema,
    property: z.literal('graze'),
    attackerName: NameSchema,
    label: LabelSchema,
    targetTokenId: UuidSchema,
    targetName: NameSchema,
    visibility: VisibilitySchema,
    damageType: DamageTypeSchema,
    /** O modificador do atributo do ataque (o dano antes das defesas). */
    amount: z.int().positive(),
    total: z.int().nonnegative(),
    defenses: LogList,
    proposalId: UuidSchema.optional(),
  }),
  /** Dano de magia sem ataque nem salvaguarda (`spell.effect`, Magic Missile): cada projétil rolado e depois das defesas do alvo. */
  z.strictObject({
    kind: z.literal('spell_damage'),
    ...entryBase,
    spellOf: SpellOfSchema,
    casterName: NameSchema,
    label: LabelSchema,
    visibility: VisibilitySchema,
    results: z
      .array(
        z.strictObject({
          targetTokenId: UuidSchema,
          targetName: NameSchema,
          groups: z.array(DamageGroupSchema).min(1).max(20),
          total: z.int().nonnegative(),
          defenses: LogList,
          proposalId: UuidSchema.optional(),
          reflectionDie: DieSchema.optional(),
          /** Estes mesmos dados já aparecem no resultado ao qual o projétil foi redirecionado. */
          duplicateDamage: z.literal(true).optional(),
        }),
      )
      .min(1)
      .max(MAX_SAVE_TARGETS),
  }),
  /**
   * Dano de um traço de monstro (nota 0094): em quem o acertou corpo a corpo
   * (Corrosive Form, `of`: o ataque) ou em quem se agarra com ele no início
   * do turno (Barbed Hide). Rolado uma vez; cada alvo, depois das defesas,
   * vira proposta para o mestre.
   */
  z.strictObject({
    kind: z.literal('trait_damage'),
    ...entryBase,
    of: UuidSchema.optional(),
    traitName: LabelSchema,
    sourceTokenId: UuidSchema,
    sourceName: NameSchema,
    visibility: VisibilitySchema,
    group: DamageGroupSchema,
    /** Os outros tipos do mesmo dano (a digestão do Remorhaz: ácido e fogo; nota 0097). */
    more: z.array(DamageGroupSchema).max(4).optional(),
    results: z
      .array(
        z.strictObject({
          targetTokenId: UuidSchema,
          targetName: NameSchema,
          total: z.int().nonnegative(),
          defenses: LogList,
          proposalId: UuidSchema.optional(),
        }),
      )
      .min(1)
      .max(MAX_SAVE_TARGETS),
  }),
  /**
   * Cura ou condição sem salvaguarda de uma magia (`spell.effect`, nota 0056):
   * a cura rolada uma vez para todos e, por alvo, o que mudou. As condições
   * postas ou tiradas também vão em `condition_changed`.
   */
  z.strictObject({
    kind: z.literal('spell_applied'),
    ...entryBase,
    spellOf: SpellOfSchema,
    revealWith: UuidSchema.optional(),
    casterName: NameSchema,
    label: LabelSchema,
    /** Marca uma resolução de teleporte confirmada; não contém coordenadas. */
    teleportAnimation: z.union([z.literal(true),TeleportAnimationSchema]).optional(),
    /** A cura: os dados (ausentes em `full`), o total e se são PV temporários. */
    healing: z
      .strictObject({ dice: z.string().min(1).max(100).optional(), rolls: z.array(DieSchema).max(200), total: z.int().nonnegative(), full: z.boolean(), temporary: z.boolean(), rollUnused: z.literal(true).optional(), diceTerms: RecordedDiceTermsSchema.optional() })
      .optional(),
    results: z
      .array(z.strictObject({ targetTokenId: UuidSchema, targetName: NameSchema, notes: LogList, hpMaxRoll: PlaybackRollSchema.optional() }))
      .min(1)
      .max(MAX_SAVE_TARGETS),
  }),
  /**
   * Dado de inspiração somado a uma rolagem da ficha (`inspiration.use`, nota 0079):
   * o dado guardado (Bardic Inspiration) ou o próprio (Peerless Skill).
   */
  z.strictObject({
    kind: z.literal('inspiration_roll'),
    ...entryBase,
    /** A entrada `d20_roll`, `save_roll` ou `concentration_save`. */
    entryOf: UuidSchema,
    characterId: UuidSchema,
    characterName: NameSchema,
    /** "Bardic Inspiration" ou o uso próprio ("Peerless Skill"). */
    featureName: LabelSchema,
    /** Quem deu o dado guardado. */
    giverName: NameSchema.optional(),
    visibility: VisibilitySchema,
    dice: DiceSchema,
    value: z.int(),
    /** O total da rolagem com o dado. */
    total: z.int(),
    /** Contra a CD (salvaguarda que esperava, nota 0080): passou com o dado. */
    success: z.boolean().optional(),
    /** Apenas as faces novas, incluindo d20 descartado numa nova rolagem. */
    recordedDice: z.array(DieSchema.extend({ discarded: z.literal(true).optional() })).min(1).max(200).optional(),
    diceTerms: RecordedDiceTermsSchema.optional(),
    /** Alvo da salvaguarda original, usado apenas pelo Host ao filtrar as faces. */
    rollTargetTokenId: UuidSchema.optional(),
    /** O uso não somou um dado: rolou de novo (`value` é o novo d20) ou virou 20 (nota 0087). */
    effect: z.enum(['reroll', 'twenty']).optional(),
    notes: LogList,
  }),
  /** O mestre decidiu a falha de um alvo com Resistência Lendária: usou, ou aceitou a falha (nota 0069). */
  z.strictObject({
    kind: z.literal('legendary_resistance'),
    ...entryBase,
    saveEntryId: UuidSchema,
    tokenId: UuidSchema,
    name: NameSchema,
    label: LabelSchema,
    used: z.boolean(),
  }),
  /** Recarga de uma ação de monstro rolada pelo Host no início do turno (nota 0064): só para quem vê os PV do token. */
  z.strictObject({
    kind: z.literal('recharge_roll'),
    ...entryBase,
    tokenId: UuidSchema,
    name: NameSchema,
    actionName: LabelSchema,
    roll: z.int().min(1).max(6),
    min: z.int().min(2).max(6),
  }),
  /** Efeito de magia que saiu da ficha (nota 0060): a Concentração acabou, ou o dono ou o mestre o tirou. */
  z.strictObject({
    kind: z.literal('spell_effect_ended'),
    ...entryBase,
    revealWith: UuidSchema.optional(),
    /** Ausente quando o efeito estava num token sem personagem (`tokenId`). */
    characterId: UuidSchema.optional(),
    tokenId: UuidSchema.optional(),
    /** Nome do personagem ou do token. */
    characterName: NameSchema,
    effectName: LabelSchema,
    /** `duration`: o turno chegou; `replaced`: quem conjurou usou a magia de novo. */
    /** `broken`: uma condição, a armadura ou a morte encerrou o estado (nota 0078). */
    /** `triggered`: o efeito valeu e acabou (Death Ward; nota 0139). */
    /** `saved`: salvou na salvaguarda repetida (nota 0144). */
    reason: z.enum(['concentration', 'removed', 'duration', 'replaced', 'broken', 'triggered', 'saved']),
  }),
  /** Iniciativa rolada pelo Host (`combat.start`, `combat.add`): o resultado de cada token. */
  z.strictObject({
    kind: z.literal('initiative_roll'),
    ...entryBase,
    results: z
      .array(
        z.strictObject({
          tokenId: UuidSchema,
          name: NameSchema,
          mode: d20Fields.mode,
          dice: d20Fields.dice,
          diceFinish: SharedDieFinishSchema.optional(),
          diceStyles: ActorDiceStylesSchema.optional(),
          diceTerms: RecordedDiceTermsSchema.optional(),
          modifierDice: D20ModifierDiceSchema,
          natural: d20Fields.natural,
          modifier: z.int(),
          total: z.int(),
          /** Surpresa, regras do d20 da ficha, token sem bônus conhecido. */
          notes: LogList,
        }),
      )
      .max(MAX_COMBATANTS),
  }),
  /** Condição posta ou tirada, ou nível de Exaustão novo (`condition.*`, `exhaustion.set`). */
  z.strictObject({
    kind: z.literal('condition_changed'),
    ...entryBase,
    /** Resultado que causou a condição; usado só para sincronizar o chat com a animação. */
    revealWith: UuidSchema.optional(),
    /** O token ou o personagem que mudou (token de personagem grava no personagem). */
    target: z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema })]),
    targetName: NameSchema,
    change: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('added'), condition: TableConditionSchema }),
      z.strictObject({ kind: z.literal('removed'), condition: TableConditionSchema }),
      z.strictObject({ kind: z.literal('exhaustion'), from: z.int().min(0).max(6), to: z.int().min(0).max(6) }),
    ]),
    /** Imunidade ignorada pelo mestre, morte no nível 6 de Exaustão. */
    notes: LogList,
  }),
  /** Efeito temporário de maestria (Sap, Vex, Slow) que começou ou terminou. */
  z.strictObject({
    kind: z.literal('timed_effect'),
    ...entryBase,
    event: z.enum(['started', 'ended']),
    effect: TimedEffectKindSchema,
    /** O tipo da Resistência (nota 0088). */
    damageType: DamageTypeSchema.optional(),
    sourceName: NameSchema,
    targetTokenId: UuidSchema,
    targetName: NameSchema,
  }),
  /** Magia conjurada (nota 0053), com o texto para a mesa ler. */
  z.strictObject({
    kind: z.literal('spell_cast'),
    ...entryBase,
    /** Quem conjurou: o personagem, ou o token de um monstro (nota 0067). */
    characterId: UuidSchema.optional(),
    tokenId: UuidSchema.optional(),
    /** A magia do compêndio (nota 0138): o Counterspell confere os componentes. */
    spellId: IdSchema.optional(),
    /** Classe escolhida nesta conjuração; preservada no registro. */
    classId: IdSchema.optional(),
    /** Nome de quem conjurou. */
    characterName: NameSchema,
    spellName: NameSchema,
    /** Círculo da magia (0 = truque). */
    level: z.int().min(0).max(9),
    /** Círculo efetivo no momento da conjuração, inclusive por Pacto, bloco ou item. */
    castLevel: z.int().min(0).max(9).optional(),
    counter: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('save'), entryId: UuidSchema }),
      z.strictObject({ kind: z.literal('automatic'), entryId: UuidSchema, targetLevel: z.int().min(0).max(9) }),
      z.strictObject({
        kind: z.literal('ability_check'), entryId: UuidSchema, targetLevel: z.int().min(4).max(9),
        ability: AbilitySchema, dc: z.int().min(14).max(19), success: z.boolean(),
        mode: d20Fields.mode, dice: d20Fields.dice, natural: d20Fields.natural, modifier: z.int(), total: z.int(),
        diceTerms: RecordedDiceTermsSchema.optional(), modifierDice: D20ModifierDiceSchema,
        advantage: LogList, disadvantage: LogList, notes: LogList,
      }),
    ]).optional(),
    /** `item`: pelo item, com as cargas dele (nota 0075). */
    using: z.union([z.strictObject({ slot: SpellSlotRefSchema }), z.literal('free'), z.literal('ritual'), z.strictObject({ item: LabelSchema })]),
    /** Última carga de um item de NPC; só o mestre e o dono recebem os dados. */
    itemChargeRoll: PlaybackRollSchema.optional(),
    slotRefundDie: DieSchema.optional(),
    castingTime: LabelSchema,
    range: LabelSchema,
    duration: LabelSchema,
    concentration: z.boolean(),
    description: z.string().min(1).max(6000),
    /** O que a conjuração gastou ("Espaço de 3º círculo (1/3)", "Misty Step (0/1)"). */
    notes: LogList,
    /** As opções de Metamagic usadas (nota 0109): o Careful e o Heightened valem nas salvaguardas da magia. */
    metamagic: z.array(MetamagicOptionSchema).min(1).max(2).optional(),
    /**
     * Overchannel (nota 0110): o número do uso desde o descanso longo, o turno
     * em que foi conjurada (no combate) e, do segundo uso em diante, o dano em
     * quem conjurou, com a proposta.
     */
    overchannel: z
      .strictObject({
        use: z.int().min(1).max(1000),
        turn: z.strictObject({ round: z.int().positive(), turnTokenId: UuidSchema }).optional(),
        backlash: z
          .strictObject({ dice: DiceSchema, type: DamageTypeSchema, rolls: z.array(DieSchema).max(200), total: z.int().nonnegative(), proposalId: UuidSchema.optional(), diceTerms: RecordedDiceTermsSchema.optional() })
          .optional(),
      })
      .optional(),
    /**
     * Magia estruturada (nota 0055): quem conjurou e as partes calculadas no
     * círculo usado, para `spell.effect`. Ausente nas magias só de texto.
     */
    effect: SpellCastEffectSchema.optional(),
    /** As criaturas que a magia cria (nota 0119), no círculo usado; a entrada `summoned` com `entryOf` diz que já foram postas. */
    summon: SummonOfferSchema.extend({ spellId: IdSchema }).optional(),
    /** A forma que a magia dá (Shapechange, nota 0121; Polymorph, True Polymorph e Animal Shapes, nota 0124), com o Nível de Desafio máximo já calculado. */
    shape: ShapeSchema.omit({ maxCr: true })
      .extend({
        spellId: IdSchema,
        /** Um número, ou `target`: o do alvo (o Nível de Desafio do monstro, o nível do personagem; nota 0124). */
        maxCr: z.union([z.number().min(0).max(30), z.literal('target')]),
        /** A CD da salvaguarda do alvo que não quer mudar (nota 0124). */
        dc: z.int().min(1).max(40).optional(),
      })
      .optional(),
  }),
  /** Item consumível usado (nota 0074), com o texto para a mesa ler. O que ele faz vai nas entradas seguintes (`spellOf` aponta para esta). */
  z.strictObject({
    kind: z.literal('item_used'),
    ...entryBase,
    activityUses: z.strictObject({ available: z.int().nonnegative(), max: z.int().positive() }).optional(),
    characterId: UuidSchema,
    characterName: NameSchema,
    itemName: LabelSchema,
    costs: z.array(z.strictObject({ label: LabelSchema, amount: z.int().positive(), left: z.int().nonnegative() })).max(8).optional(),
    /** Unidades que restam. */
    left: z.int().nonnegative(),
    duration: LabelSchema.optional(),
    description: z.string().min(1).max(6000),
    /** A linha rolada na tabela do item (Wand of Wonder; nota 0147), e a da sub-rolagem. */
    table: z
      .strictObject({
        roll: z.int().min(1).max(100),
        text: z.string().min(1).max(600),
        rolls: z.array(DieSchema).max(200).optional(),
        diceTerms: RecordedDiceTermsSchema.optional(),
        sub: z.strictObject({
          roll: z.int().min(1).max(100), text: z.string().min(1).max(600), rolls: z.array(DieSchema).max(200).optional(),
          diceTerms: RecordedDiceTermsSchema.optional(),
        }).optional(),
      })
      .optional(),
  }),
  /** Característica usada (nota 0078). O que ela faz vai nas entradas seguintes (`spellOf` aponta para esta). */
  z.strictObject({
    kind: z.literal('feature_used'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    featureName: LabelSchema,
    /** A característica da ficha (`featureUses`), para "uma por ataque" (nota 0083). */
    featureId: IdSchema.optional(),
    /** O `attack_roll` que a permitiu (características usadas no acerto). */
    attackOf: UuidSchema.optional(),
    action: LabelSchema.optional(),
    duration: LabelSchema.optional(),
    notes: LogList,
  }),
  /** Teste para ler um pergaminho de círculo alto (nota 0076): na falha, ele se perde. */
  z.strictObject({
    kind: z.literal('scroll_check'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    spellName: NameSchema,
    ability: AbilitySchema,
    dc: z.int().min(10).max(30),
    mode: d20Fields.mode,
    dice: d20Fields.dice,
    diceTerms: RecordedDiceTermsSchema.optional(),
    modifierDice: D20ModifierDiceSchema,
    natural: d20Fields.natural,
    modifier: z.int(),
    total: z.int(),
    success: z.boolean(),
    advantage: LogList,
    disadvantage: LogList,
    notes: LogList,
  }),
  /** Cargas gastas ou devolvidas à mão, e o que a última carga fez (nota 0075). */
  z.strictObject({
    kind: z.literal('item_charges'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    itemName: LabelSchema,
    event: z.enum(['spent', 'restored', 'last', 'destroyed']),
    amount: z.int().nonnegative(),
    available: z.int().nonnegative(),
    max: z.int().positive(),
    /** O d20 da última carga. */
    d20: z.int().min(1).max(20).optional(),
    diceTerms: RecordedDiceTermsSchema.optional(),
    notes: LogList,
  }),
  /** Amanhecer: as cargas que cada item recuperou (nota 0075). */
  z.strictObject({
    kind: z.literal('dawn'),
    ...entryBase,
    activityRecovery: z.array(z.string().max(600)).max(200).optional(),
    items: z
      .array(
        z.strictObject({
          characterId: UuidSchema,
          characterName: NameSchema,
          itemName: LabelSchema,
          dice: z.string().min(1).max(100),
          rolled: z.int().nonnegative(),
          roll: PlaybackRollSchema.optional(),
          available: z.int().nonnegative(),
          max: z.int().positive(),
        }),
      )
      .max(200),
  }),
  /** Recurso gasto ou recuperado (nota 0052). */
  z.strictObject({
    kind: z.literal('resource'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    resourceName: NameSchema,
    event: z.enum(['spent', 'restored']),
    amount: z.int().min(1).max(1000),
    /** Usos que restam depois da mudança, e o máximo. */
    available: z.int().min(0).max(1000),
    max: z.int().min(0).max(1000),
  }),
  /** Espaço de magia gasto ou recuperado (nota 0051). */
  z.strictObject({
    kind: z.literal('spell_slot'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    /** `converted`: o espaço virou pontos; `created`: os pontos criaram o espaço (Font of Magic; nota 0109). */
    event: z.enum(['spent', 'restored', 'converted', 'created']),
    slot: SpellSlotRefSchema,
    /** Quantos restam desse tipo depois da mudança, e o total. */
    available: z.int().min(0).max(20),
    total: z.int().min(0).max(20),
    /** Na troca: os pontos ganhos ou gastos, o recurso e quantos restam dele. */
    points: z.strictObject({ amount: z.int().min(0).max(20), resource: LabelSchema, left: z.int().min(0).max(1000) }).optional(),
  }),
  /** Descanso que começou, terminou ou foi interrompido (nota 0050). */
  z.strictObject({
    kind: z.literal('rest'),
    ...entryBase,
    event: z.enum(['started', 'finished', 'interrupted']),
    rest: z.enum(['short', 'long']),
    characters: z.array(z.strictObject({ characterId: UuidSchema, name: NameSchema })).max(MAX_COMBATANTS),
    /** O que cada um recuperou, quem saiu do descanso e por quê. */
    notes: LogList,
  }),
  /** Dado de Vida gasto no descanso curto, rolado pelo Host. */
  z.strictObject({
    kind: z.literal('hit_die'),
    ...entryBase,
    sheetLaunch: SharedDieFlickSchema.optional(),
    characterId: UuidSchema,
    characterName: NameSchema,
    die: HitDieSchema,
    roll: z.int().min(1).max(12),
    conModifier: z.int(),
    healed: z.int().nonnegative(),
    /** A regra concedeu o máximo sem rolar o dado. */
    fixedMaximum: z.literal(true).optional(),
    diceTerms: RecordedDiceTermsSchema.optional(),
    /** Metade da cura: a Weakness da Sewer Plague (nota 0133). */
    halved: z.literal(true).optional(),
  }),
  /** Dado de Vida de NPC: privado ao mestre e donos do token. */
  z.strictObject({
    kind: z.literal('npc_hit_die'), ...entryBase, tokenId: UuidSchema, tokenName: NameSchema,
    die: NpcHitDieSchema, roll: z.int().min(1).max(20), conModifier: z.int(),
    healed: z.int().nonnegative(), diceTerms: RecordedDiceTermsSchema.optional(),
    blocked: z.string().max(100).optional(),
  }).refine(entry => entry.roll <= entry.die, 'Dado de Vida inválido'),
  /** Concentração que começou, terminou ou resistiu ao dano sem salvaguarda (nota 0045). */
  z.strictObject({
    kind: z.literal('concentration'),
    ...entryBase,
    revealWith: UuidSchema.optional(),
    /** O personagem, ou o token do monstro (nota 0068). */
    characterId: UuidSchema.optional(),
    tokenId: UuidSchema.optional(),
    characterName: NameSchema,
    spellName: NameSchema,
    event: z.enum(['started', 'ended', 'kept']),
    /** Por que terminou (só em `ended`). */
    /** `countered`: a magia foi anulada pelo Counterspell (nota 0138). */
    reason: z.enum(['replaced', 'ended', 'failed_save', 'incapacitated', 'dead', 'countered']).optional(),
    notes: LogList,
  }),
  /** Salvaguarda de Constituição para manter a Concentração, rolada pelo Host ao sofrer dano. */
  z.strictObject({
    kind: z.literal('concentration_save'),
    ...entryBase,
    /** O personagem, ou o token do monstro (nota 0068). */
    characterId: UuidSchema.optional(),
    tokenId: UuidSchema.optional(),
    characterName: NameSchema,
    spellName: NameSchema,
    dc: z.int().min(10).max(30),
    mode: d20Fields.mode,
    dice: d20Fields.dice,
    diceTerms: RecordedDiceTermsSchema.optional(),
    modifierDice: D20ModifierDiceSchema,
    natural: d20Fields.natural,
    modifier: z.int(),
    total: z.int(),
    success: z.boolean(),
    advantage: LogList,
    disadvantage: LogList,
    notes: LogList,
  }),
  /** Salvaguarda contra a Morte rolada pelo Host (início do turno, ou `roll.d20` fora do combate; nota 0044). */
  z.strictObject({
    kind: z.literal('death_save'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    mode: d20Fields.mode,
    dice: d20Fields.dice,
    modifierDice: D20ModifierDiceSchema,
    natural: d20Fields.natural,
    modifier: z.int(),
    total: z.int(),
    diceTerms: RecordedDiceTermsSchema.optional(),
    outcome: z.enum(['success', 'failure', 'two_failures', 'revived']),
    /** O estado depois da rolagem. */
    deathSaves: DeathSavesSchema,
    /** Vantagens, regras do d20, Estável, morte. */
    notes: LogList,
  }),
  /** Mudança nas Salvaguardas contra a Morte fora da rolagem: dano, cura, Exaustão 6 ou o mestre. */
  z.strictObject({
    kind: z.literal('death_state'),
    ...entryBase,
    revealWith: UuidSchema.optional(),
    characterId: UuidSchema,
    characterName: NameSchema,
    cause: z.enum(['damage', 'healing', 'gm', 'exhaustion', 'destroyed']),
    deathSaves: DeathSavesSchema,
    notes: LogList,
  }),
  /** Lembretes e cura de um combatente num momento do combate (efeitos `reminder` e `turn_start_heal`, nota 0043). */
  z.strictObject({
    kind: z.literal('turn_trigger'),
    ...entryBase,
    on: TriggerMomentSchema,
    tokenId: UuidSchema,
    name: NameSchema,
    items: z
      .array(
        z.strictObject({
          /** A característica que gerou o item ("Heroic Rally (Champion)"). */
          source: LabelSchema,
          /** O lembrete (pt-BR); ausente na cura. */
          text: z.string().min(1).max(500).optional(),
          /** PV recuperados de fato pela cura do início do turno. */
          healed: z.int().positive().optional(),
          /** Dados de um traço rolado pelo Host no início do turno. */
          roll: PlaybackRollSchema.optional(),
        }),
      )
      .min(1)
      .max(MAX_TURN_TRIGGER_ITEMS),
  }),
  /** Marco do combate: começou, rodada nova, terminou. */
  z.strictObject({
    kind: z.literal('combat_event'),
    ...entryBase,
    event: z.enum(['started', 'round', 'ended']),
    round: z.int().min(1),
  }),
  /** Dano aplicado pelo mestre nos PV de um token (`damage.apply`). */
  z.strictObject({
    kind: z.literal('damage_applied'),
    ...entryBase,
    targetTokenId: UuidSchema,
    targetName: NameSchema,
    amount: z.int().nonnegative(),
    revealWith: UuidSchema.optional(),
    /** Atribuição interna, capturada pelo Host ao aplicar a proposta; nunca enviada aos jogadores. */
    damageSource: z.strictObject({ entryId: UuidSchema, tokenId: UuidSchema, turn: z.strictObject({ round: z.int().positive(), tokenId: UuidSchema }).optional() }).optional(),
    /** O valor proposto, quando o mestre aplicou outro. */
    proposed: z.int().nonnegative().optional(),
    /** Caiu a 0 PV, dano massivo. */
    notes: LogList,
    /** O dano disparou o Split do monstro (nota 0120): a Reação que o mestre pode usar. */
    split: z.strictObject({ actionId: IdSchema, name: LabelSchema }).optional(),
  }),
  /**
   * Reação ao sofrer dano usada numa proposta (`damage.react`, nota 0088): o
   * dano proposto antes e depois, a rolagem da redução e o tipo que ganhou
   * Resistência. Os PV só mudam quando o mestre aplica a proposta.
   */
  z.strictObject({
    kind: z.literal('damage_reaction'),
    ...entryBase,
    proposalId: UuidSchema,
    characterId: UuidSchema,
    characterName: NameSchema,
    targetTokenId: UuidSchema,
    reactionName: LabelSchema,
    before: z.int().nonnegative(),
    after: z.int().nonnegative(),
    /** A rolagem da redução (Deflect Attacks, Stone's Endurance). */
    roll: z.strictObject({ dice: DiceSchema, values: z.array(z.int().positive()).max(20), total: z.int(), diceTerms: RecordedDiceTermsSchema.optional() }).optional(),
    /** O tipo que ganhou Resistência (Superior Hunter's Defense). */
    damageType: DamageTypeSchema.optional(),
    notes: LogList,
  }),
  /**
   * Uso na rolagem de outra criatura (`roll.react`, nota 0090): a entrada
   * mudada e a parte (o d20 ou o dano), quem usou, os dados e o valor (com o
   * sinal), o total antes e depois. Secreta como a rolagem de origem.
   */
  /**
   * Reação de um monstro numa entrada do chat (nota 0095), usada pelo mestre:
   * CA a mais contra um ataque (Parry, Shield, Protection), com `hit` antes e
   * depois, ou soma numa rolagem (Burst of Ingenuity), com `target`.
   */
  /**
   * Efeito direto de uma ação de monstro (nota 0097): War Cry, Shimmering
   * Shield, Vanish, Psychic Drain, Rampage e o Swallow sem salvaguarda. Os PV
   * temporários rolados, a cura do monstro e o que mudou vão nas notas.
   */
  z.strictObject({
    kind: z.literal('monster_action'),
    ...entryBase,
    /** Correções e recuperação de cargas: log visível somente ao mestre e dono do NPC. */
    privateInventory: z.literal(true).optional(),
    inventoryRolls: z.array(PlaybackRollSchema).min(1).max(50).optional(),
    scrollRoll: PlaybackRollSchema.optional(),
    healingRoll: PlaybackRollSchema.optional(),
    tokenId: UuidSchema,
    monsterName: NameSchema,
    actionName: LabelSchema,
    target: z.strictObject({ tokenId: UuidSchema, name: NameSchema }).optional(),
    tempHp: z.strictObject({ dice: z.string().min(1).max(100), rolls: z.array(DieSchema).max(200), total: z.int().nonnegative(), diceTerms: RecordedDiceTermsSchema.optional() }).optional(),
    healed: z.int().nonnegative().optional(),
    notes: LogList,
  }),
  /**
   * Magia conjurada como reação a uma entrada (Shield; nota 0141): o ataque
   * conferido de novo (`hit`) ou o dano da magia anulada, com as notas.
   */
  z.strictObject({
    kind: z.literal('spell_reaction'),
    ...entryBase,
    entryOf: UuidSchema,
    characterId: UuidSchema,
    characterName: NameSchema,
    spellName: NameSchema,
    hit: z.strictObject({ before: z.boolean(), after: z.boolean() }).optional(),
    notes: LogList,
  }),
  /**
   * Magia anulada pelo Counterspell (nota 0138): o `spell_cast` `entryOf` se
   * dissipou pela salvaguarda `saveEntryId` ou pela interrupção por círculo
   * `counterCastId`. Só a variante por salvaguarda devolve o espaço.
   */
  z.strictObject({
    kind: z.literal('spell_countered'),
    ...entryBase,
    entryOf: UuidSchema,
    saveEntryId: UuidSchema.optional(),
    counterCastId: UuidSchema.optional(),
    casterName: NameSchema,
    spellName: NameSchema,
    by: NameSchema,
    notes: LogList,
  }).refine(e => (e.saveEntryId === undefined) !== (e.counterCastId === undefined), { message: 'Indique a salvaguarda ou a conjuração que anulou a magia' }),
  z.strictObject({
    kind: z.literal('monster_reaction'),
    ...entryBase,
    entryOf: UuidSchema,
    tokenId: UuidSchema,
    monsterName: NameSchema,
    actionName: LabelSchema,
    visibility: VisibilitySchema,
    target: z.strictObject({ tokenId: UuidSchema, name: NameSchema }).optional(),
    hit: z.strictObject({ before: z.boolean(), after: z.boolean() }).optional(),
    notes: LogList,
  }),
  /**
   * Empowered Spell (nota 0110): os dados do dano de uma magia rolados de novo
   * (`result`: o projétil, num `spell_damage`) e, por alvo com proposta, o
   * dano antes e depois das defesas.
   */
  /** Criaturas invocadas (nota 0119): os tokens postos no mapa, de quem e de onde. */
  z.strictObject({
    kind: z.literal('summoned'),
    ...entryBase,
    /** O `spell_cast` da magia que invocou. */
    entryOf: UuidSchema.optional(),
    characterId: UuidSchema.optional(),
    tokenId: UuidSchema.optional(),
    summonerName: NameSchema,
    sourceName: LabelSchema,
    creatures: z.array(z.strictObject({ tokenId: UuidSchema, name: NameSchema })).min(1).max(MAX_SUMMONED),
    randomDraw: z.strictObject({ sourceTokenId: UuidSchema, die: DieSchema, gmOnly: z.literal(true).optional() }).optional(),
    notes: LogList,
  }),
  /** A forma de um personagem (nota 0121): começou, trocou ou acabou, com os PV temporários e o motivo do fim. */
  z.strictObject({
    kind: z.literal('form_changed'),
    ...entryBase,
    /** O personagem, ou o token do monstro (nota 0124), que mudou de forma. */
    characterId: UuidSchema.optional(),
    tokenId: UuidSchema.optional(),
    characterName: NameSchema,
    sourceName: LabelSchema,
    event: z.enum(['started', 'changed', 'ended']),
    formName: NameSchema.optional(),
    tempHp: z.int().nonnegative().optional(),
    reason: z.enum(['ended', 'incapacitated', 'dead', 'concentration', 'replaced', 'temp_hp', 'saved']).optional(),
    notes: LogList,
  }),
  /**
   * Armadilha disparada (nota 0128): pelo painel do mestre ou escondida no
   * mapa (`hidden`), a faixa de nível, quem a disparou e, sem salvaguarda, o
   * dano em cada alvo com a proposta (com salvaguarda, vem a `save_roll`).
   */
  z.strictObject({
    kind: z.literal('trap_triggered'),
    ...entryBase,
    trapName: NameSchema,
    levels: LabelSchema,
    hidden: z.boolean(),
    triggeredBy: NameSchema.optional(),
    setupRoll: EnvironmentRollSchema.optional(),
    results: z.array(EnvironmentResultSchema).max(MAX_COMBATANTS).default([]),
    notes: LogList,
  }),
  /** Um perigo aplicado (nota 0132): o nome, as notas e, sem salvaguarda, o dano de cada alvo (a salvaguarda vem numa `save_roll`). */
  z.strictObject({
    kind: z.literal('hazard_applied'),
    ...entryBase,
    hazardName: NameSchema,
    setupRoll: EnvironmentRollSchema.optional(),
    results: z.array(EnvironmentResultSchema).max(MAX_COMBATANTS).default([]),
    notes: LogList,
  }),
  /**
   * Maldição ou contágio (nota 0133): pegou, resistiu, os efeitos começaram, a salvaguarda para combater
   * (no descanso, ao amanhecer, na recuperação), a pomada, o demônio assumiu ou devolveu o controle, o riso, o fim.
   */
  z.strictObject({
    kind: z.literal('affliction'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    afflictionName: NameSchema,
    roll: PlaybackRollSchema.optional(),
    event: z.enum(['infected', 'resisted', 'symptoms', 'fight', 'care', 'seized', 'regained', 'laughter_ended', 'ended']),
    notes: LogList,
  }),
  /**
   * Viagem (nota 0134): começou, mudou, acabou, as horas que passaram (com a
   * distância), a distância do encontro ou os testes de forragear, navegar e
   * buscar contra a CD do terreno, com o ritmo.
   */
  z.strictObject({
    kind: z.literal('travel'),
    ...entryBase,
    event: z.enum(['started', 'changed', 'ended', 'advanced', 'encounter', 'check']),
    label: LabelSchema,
    notes: LogList,
    /** Faces e total antes de converter para distância em pés. */
    encounterRoll: PlaybackRollSchema.optional(),
    checks: z
      .array(
        z.strictObject({
          characterId: UuidSchema,
          characterName: NameSchema,
          skill: SkillSchema,
          dice: z.array(z.int().min(1).max(20)).min(1).max(3),
          natural: d20Fields.natural.optional(),
          diceTerms: RecordedDiceTermsSchema.optional(),
          modifierDice: D20ModifierDiceSchema,
          total: z.int(),
          dc: z.int().min(1).max(40),
          success: z.boolean(),
          mode: z.enum(['normal', 'advantage', 'disadvantage']),
        }),
      )
      .max(MAX_COMBATANTS)
      .optional(),
  }),
  /** Montaria (nota 0136): montou, desmontou ou caiu (a salvaguarda vem numa `save_roll`). */
  z.strictObject({
    kind: z.literal('mount'),
    ...entryBase,
    riderName: NameSchema,
    mountName: NameSchema,
    event: z.enum(['mounted', 'dismounted', 'fell']),
    notes: LogList,
  }),
  /** Fabricação (nota 0135): o projeto começou, avançou, ficou pronto, foi cancelado, ou faltaram os materiais. */
  z.strictObject({
    kind: z.literal('crafting'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    itemName: z.string().min(1).max(200),
    event: z.enum(['started', 'worked', 'completed', 'cancelled', 'unavailable']),
    materialsRoll: z.int().min(1).max(100).optional(),
    progress: z.strictObject({ done: z.int().nonnegative(), total: z.int().positive() }).optional(),
    notes: LogList,
  }),
  /** Um encontro sorteado pelo Host dentro do orçamento de XP (nota 0327). Só o mestre recebe. */
  z.strictObject({
    kind: z.literal('encounter_generated'),
    ...entryBase,
    request: EncounterRequestSchema,
    xp: z.int().positive(),
    /** Coube na dificuldade pedida; `false` quando as criaturas do filtro não alcançam. */
    onTarget: z.boolean(),
    creatures: z.array(z.strictObject({ monsterId: IdSchema, name: NameSchema, count: z.int().min(1).max(MAX_COMBATANTS) })).min(1).max(3),
  }),
  /** Um tesouro sorteado pelo Host conforme o nível do grupo (nota 0328). Só o mestre recebe. */
  z.strictObject({
    kind: z.literal('treasure_generated'),
    ...entryBase,
    request: TreasureRequestSchema,
    coins: TreasureCoinsSchema,
    items: z.array(TreasureItemSchema.extend({ name: z.string().min(1).max(300) })).max(MAX_TREASURE_ITEMS),
  }),
  /** Uma bugiganga rolada (nota 0131): o d100 e o item que entrou no inventário. */
  z.strictObject({
    kind: z.literal('trinket_rolled'),
    ...entryBase,
    characterName: NameSchema,
    roll: z.int().min(1).max(100),
    diceTerms: RecordedDiceTermsSchema.optional(),
    itemName: z.string().min(1).max(200),
  }),
  /** Um personagem pagou um serviço (nota 0130): quantos dias, milhas ou vezes e o total na moeda do preço. */
  z.strictObject({
    kind: z.literal('service_paid'),
    ...entryBase,
    characterName: NameSchema,
    itemName: NameSchema,
    quantity: z.int().min(1).max(MAX_SERVICE_UNITS),
    per: z.enum(['day', 'mile']).optional(),
    total: CostSchema,
  }),
  /** A criatura invocada saiu da mesa (nota 0119): dispensada, a 0 PV, com a Concentração encerrada ou trocada por outra. */
  z.strictObject({
    kind: z.literal('summon_ended'),
    ...entryBase,
    name: NameSchema,
    sourceName: LabelSchema,
    reason: z.enum(['dismissed', 'zero_hp', 'concentration', 'replaced', 'summoner_gone']),
  }),
  z.strictObject({
    kind: z.literal('metamagic_roll'),
    ...entryBase,
    entryOf: UuidSchema,
    option: z.literal('empowered'),
    characterId: UuidSchema,
    characterName: NameSchema,
    name: LabelSchema,
    visibility: VisibilitySchema,
    diceTerms: RecordedDiceTermsSchema.optional(),
    rerolled: z
      .array(z.strictObject({ result: z.int().nonnegative().optional(), group: z.int().nonnegative(), die: z.int().nonnegative(), sides: z.int().positive(), before: z.int().positive(), after: z.int().positive(), custom: CustomRollFaceSchema.optional(), beforeScore: CustomDieScoreSchema.optional() }))
      .min(1)
      .max(20),
    targets: z.array(z.strictObject({ tokenId: UuidSchema, name: NameSchema, before: z.int().nonnegative(), after: z.int().nonnegative() })).max(MAX_SAVE_TARGETS),
    notes: LogList,
  }),
  z.strictObject({
    kind: z.literal('roll_reaction'),
    ...entryBase,
    entryOf: UuidSchema,
    part: z.enum(['roll', 'damage']),
    /** Numa salvaguarda forçada, o alvo cujo resultado mudou e se ele salvou antes e depois (nota 0091). */
    target: z.strictObject({ tokenId: UuidSchema, name: NameSchema, before: z.boolean(), after: z.boolean() }).optional(),
    /** Rolou de novo (Countercharm): `rolled` são os d20 novos e `value` é o total novo menos o antigo. */
    reroll: z.strictObject({ mode: z.enum(['normal', 'advantage', 'disadvantage']), natural: z.int().min(1).max(20) }).optional(),
    characterId: UuidSchema,
    characterName: NameSchema,
    featureName: LabelSchema,
    visibility: VisibilitySchema,
    dice: DiceSchema,
    rolled: z.array(z.int().positive()).max(20),
    diceTerms: RecordedDiceTermsSchema.optional(),
    modifierDice: D20ModifierDiceSchema,
    value: z.int(),
    before: z.int(),
    after: z.int(),
    notes: LogList,
  }),
  /**
   * Decisão sobre um uso ao cair a 0 PV (`zero_hp.resolve`, nota 0089): não
   * usou, ou usou, com a salvaguarda (Relentless Rage) e os PV que ficou.
   */
  z.strictObject({
    kind: z.literal('zero_hp'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    /** O uso escolhido; sem ele, não usou nenhum. */
    featureName: LabelSchema.optional(),
    used: z.boolean(),
    save: z
      .strictObject({ ability: AbilitySchema, dc: z.int().min(1).max(30), mode: z.enum(['normal', 'advantage', 'disadvantage']), dice: z.array(z.int().min(1).max(20)).min(1).max(2), natural: z.int().min(1).max(20), modifier: z.int(), total: z.int(), success: z.boolean(), modifierDice: D20ModifierDiceSchema, diceTerms: RecordedDiceTermsSchema.optional() })
      .optional(),
    /** Os PV depois do uso (sem eles, a salvaguarda falhou). */
    hp: z.int().min(1).optional(),
    notes: LogList,
  }),
  /** Atributos rolados pelo Host para um personagem (`character.roll_scores`): seis vezes 4d6, descartando o menor. */
  z.strictObject({
    kind: z.literal('ability_roll'),
    ...entryBase,
    characterId: UuidSchema,
    characterName: NameSchema,
    sets: z
      .array(z.strictObject({ dice: z.array(z.int().min(1).max(6)).length(4), dropped: z.int().min(0).max(3), total: z.int().min(3).max(18) }))
      .length(ABILITY_ROLL_SETS),
  }),
]);
export type ChatEntry = z.infer<typeof ChatEntrySchema>;

/**
 * Armadilha escondida no mapa (nota 0128): a do compêndio, a faixa de nível
 * (`tier`: 0 é a base), o quadrado em células e se está armada. Dispara
 * quando um token entra no quadrado; só o mestre a vê.
 */
export const MapTrapSchema = z.strictObject({
  id: UuidSchema,
  trapId: IdSchema,
  tier: z.int().min(0).max(3),
  x: z.int().min(0),
  y: z.int().min(0),
  /** O lado do quadrado, em células. */
  size: z.int().min(1).max(10),
  armed: z.boolean(),
  /** Quantas vezes já disparou (os dardos param no terceiro). */
  triggered: z.int().min(0).max(1000).default(0),
});
export type MapTrap = z.infer<typeof MapTrapSchema>;

export const MAX_SCENE_PINS = 100;
export const MAX_PIN_TEXT = 500;
export const PinContentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: z.string().trim().min(1).max(MAX_PIN_TEXT) }),
  z.strictObject({ kind: z.literal('image'), image: Sha256Schema }),
]);
export const ScenePinSchema = z.strictObject({
  id: UuidSchema,
  position: PointSchema,
  content: PinContentSchema,
  revealed: z.boolean(),
});
export type ScenePin = z.infer<typeof ScenePinSchema>;

export const MapSchema = z.strictObject({
  id: UuidSchema,
  name: NameSchema,
  /** Em células. */
  width: MapCellsSchema,
  height: MapCellsSchema,
  background: Sha256Schema.nullable(),
  /** Pixels da imagem de fundo por célula do grid, ou `null` (mapa sem fundo ou legado esticado). */
  cellPx: MapCellPxSchema.nullable(),
  /** Deslocamento horizontal/vertical da imagem de fundo em pixels em relação ao grid (0 quando omitido). */
  gridOffsetX: MapGridOffsetPxSchema.optional(),
  gridOffsetY: MapGridOffsetPxSchema.optional(),
  /** SHA-256 do documento JSON de um mapa 3D (`VttMapDocument`), ou `null` (mapa 2D). */
  scene3d: Sha256Schema.nullable().default(null),
  /** Névoa de guerra manual e automática do mapa (nota 0058). */
  fog: MapFogSchema,
  /** Segmentos de parede, porta, janela e penhasco para colisão e oclusão (nota 0081). */
  walls: z.array(WallSegmentSchema).max(MAX_MAP_WALLS).default([]),
  /** Configuração de ambiente e horário do mapa (nota 0081). */
  lighting: MapLightingConfigSchema.default(() => defaultMapLighting()),
  /** Fontes de luz e zonas de escuridão mágica em tempo de execução (nota 0081). */
  lights: z.array(MapLightSourceSchema).max(MAX_MAP_LIGHTS).default([]),
  /** Overrides em tempo de execução de tochas/braseiros já existentes no mapa 3D (nota 0081). */
  propLightOverrides: PropLightOverridesSchema.default({}),
  propLightSettings: MapPropLightSettingsSchema.optional(),
  /** Armadilhas escondidas (nota 0128); para os jogadores, sempre vazia. */
  traps: z.array(MapTrapSchema).max(100).default([]),
  pins: z.array(ScenePinSchema).max(MAX_SCENE_PINS).default([]),
});
export type GameMap = z.infer<typeof MapSchema>;

/**
 * Ajuste do mestre (bênção, maldição, item caseiro): efeitos do catálogo
 * (docs/effects-spec.md) por cima do cálculo base, sem mexer nas escolhas.
 */
export const SessionAdjustmentSchema = z.strictObject({
  id: UuidSchema,
  name: NameSchema,
  effects: z.array(EffectSchema).max(MAX_ADJUSTMENT_EFFECTS),
  /** Set only by adjustment.add. Legacy/generated records stay non-toggleable. */
  gmManual: z.literal(true).optional(),
  /** Payload retained in place while disabled; only effects contribute to rules. */
  suspendedEffects: z.array(EffectSchema).min(1).max(MAX_ADJUSTMENT_EFFECTS).optional(),
  /** Efeito de magia (nota 0060): quem conjurou e a magia. Com Concentração, sai quando ela acaba; o dono do personagem também pode tirar. */
  spell: ConditionSpellSchema.optional(),
  /** Arma do inventário a que os efeitos pertencem (nota 0063). */
  weapon: InstanceIdSchema.optional(),
  /** Estado de uma característica (Rage; nota 0078): o dono encerra, e o Host também, pelo que está em `endsOn`. */
  feature: z.strictObject({ id: IdSchema, endsOn: z.array(z.enum(['incapacitated', 'unconscious', 'heavy_armor'])).max(3), noSpells: z.literal(true).optional() }).optional(),
  /** Termina no início ou no fim de um turno (Shield). */
  until: TurnExpirySchema.optional(),
  /** Vale só no próximo ataque com a arma `weapon`, acerte ou erre (True Strike; nota 0143). */
  oneAttack: z.literal(true).optional(),
}).refine(adjustment => {
  const standalone = !adjustment.spell && !adjustment.feature && !adjustment.weapon && !adjustment.until && !adjustment.oneAttack;
  if (adjustment.gmManual && !standalone) return false;
  return adjustment.suspendedEffects ? adjustment.gmManual === true && adjustment.effects.length === 0 : adjustment.effects.length > 0;
}, 'Estado de ajuste inválido');
export type SessionAdjustment = z.infer<typeof SessionAdjustmentSchema>;

/**
 * Personagem que caiu a 0 PV sem morrer e tem um uso para isso (nota 0089):
 * espera o dono ou o mestre decidir, até a próxima mudança de PV. `options`
 * valem do momento da queda (a CD da Relentless Rage); `restore` são os
 * estados de característica que a queda encerrou (a Rage), devolvidos se ele
 * voltar a ter PV.
 */
export interface PendingZeroHp {
  id: string;
  characterId: string;
  characterName: string;
  options: { featureId: string; name: string; dc?: number | undefined }[];
  restore: SessionAdjustment[];
  /** Níveis de Exaustão aplicados na queda (regra homebrew anti-ioiô), revertidos se evitar cair a 0 PV. */
  exhaustionAdded?: number | undefined;
}
/** Anotado: o tipo inferido (com os ajustes) passaria do limite que o compilador serializa no estado. */
export const PendingZeroHpSchema: z.ZodType<PendingZeroHp> = z.strictObject({
  id: UuidSchema,
  characterId: UuidSchema,
  characterName: NameSchema,
  options: z.array(z.strictObject({ featureId: IdSchema, name: LabelSchema, dc: z.int().min(1).max(30).optional() })).min(1).max(10),
  restore: z.array(SessionAdjustmentSchema).max(MAX_ADJUSTMENTS),
  exhaustionAdded: z.int().min(1).max(6).optional(),
});

/** Usos gastos das ações e traços de um monstro, pelo id do bloco, e se ele está no covil (nota 0064). */
export const MonsterUsesSchema = z.strictObject({
  spent: z.record(IdSchema, z.int().min(1).max(20)),
  lair: z.boolean(),
});
export type MonsterUses = z.infer<typeof MonsterUsesSchema>;
export const NO_MONSTER_USES: MonsterUses = { spent: {}, lair: false };

/**
 * De onde vem a criatura invocada (nota 0119): quem invocou (o personagem ou o
 * token), o nome e a chave da fonte (a magia ou o item: `unique` troca a
 * anterior da mesma chave), a Concentração que a mantém e se some a 0 PV.
 */
export const TokenSummonSchema = z.strictObject({
  by: z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema })]),
  source: LabelSchema,
  key: IdSchema,
  concentration: z.strictObject({ spellId: z.string().min(1).max(64), castingId: UuidSchema.optional() }).optional(),
  vanish: z.literal(true).optional(),
  duration: LabelSchema.optional(),
  /** Sai quando quem invocou morre ou sai da mesa (as árvores do Treant; nota 0120). */
  withSummoner: z.literal(true).optional(),
});
export type TokenSummon = z.infer<typeof TokenSummonSchema>;

/**
 * Forma ativa de um personagem ou de um monstro (notas 0121 e 0124): o bloco
 * do compêndio, de onde veio (a característica ou a magia conjurada), se os
 * itens continuam valendo, se guarda INT, SAB e CAR e a conjuração, e a
 * Concentração de quem conjurou que a mantém.
 */
export const CreatureFormSchema = z.strictObject({
  monsterId: IdSchema,
  name: NameSchema,
  source: z.union([z.strictObject({ featureId: IdSchema }), z.strictObject({ spellId: IdSchema, entryId: UuidSchema })]),
  sourceName: LabelSchema,
  keepItems: z.boolean(),
  keepMental: z.boolean(),
  spells: z.boolean(),
  /** Quem se concentra na magia que mantém a forma (o próprio, no Shapechange; quem conjurou, no Polymorph). */
  concentration: ConditionSpellSchema.optional(),
  /** Os PV temporários da forma somem quando ela acaba (as magias; o Wild Shape não). */
  vanishTempHp: z.literal(true).optional(),
  /** Acaba quando os PV temporários acabam (Polymorph). */
  endsWithoutTempHp: z.literal(true).optional(),
  /** O alvo não encerra a forma: só o mestre ou o fim da magia (Polymorph, True Polymorph). */
  locked: z.literal(true).optional(),
  /** O tipo de criatura passa a ser o da forma (True Polymorph). */
  takesType: z.literal(true).optional(),
  /** Num token de monstro: o tamanho dele antes da forma, para voltar. */
  size: SizeSchema.optional(),
  /** Posta pela falha na salvaguarda `save_roll` desta entrada, para desfazer se ela virar sucesso. */
  fromSave: UuidSchema.optional(),
  /** O bloco inteiro troca pelo da forma (Incubus Form, Succubus Form; nota 0125). */
  swap: z.literal(true).optional(),
});
export type CreatureForm = z.infer<typeof CreatureFormSchema>;

export const NpcInventorySchema = z.strictObject({ revision: z.int().positive(), inventory: InventorySchema, defensiveItemIds: z.array(InstanceIdSchema).max(500).refine(ids => new Set(ids).size === ids.length).optional(), weaponProficientIds: z.array(InstanceIdSchema).max(500).refine(ids => new Set(ids).size === ids.length).optional(), scrollPermissions: z.array(z.strictObject({ instanceId: InstanceIdSchema, ability: AbilitySchema, maxLevel: z.int().min(0).max(9) })).max(500).refine(rows => new Set(rows.map(row => row.instanceId)).size === rows.length).optional(), saveItemIds: z.array(InstanceIdSchema).max(500).refine(ids => new Set(ids).size === ids.length).optional(), passiveItemIds: z.array(InstanceIdSchema).max(500).refine(ids => new Set(ids).size === ids.length).optional(), armorLoadout: z.strictObject({ armorId: InstanceIdSchema.nullable(), shieldId: InstanceIdSchema.nullable(), armorTrained: z.boolean().optional(), shieldTrained: z.boolean().optional() }).optional() });

/** Biografia privada de personagem ou NPC: dono e mestre. Campos omitidos equivalem a texto vazio. */
export const BIOGRAPHY_FIELDS = ['appearance', 'biography', 'trait', 'ideal', 'bond', 'flaw', 'alignment', 'gender', 'age', 'height', 'weight', 'eyes', 'skin', 'hair', 'faith'] as const;
export const BiographyFieldSchema = z.enum(BIOGRAPHY_FIELDS);
export type BiographyField = z.infer<typeof BiographyFieldSchema>;
const BiographyLongText = z.string().max(4000);
const BiographyShortText = z.string().max(120);
export const CharacterBiographySchema = z.strictObject({
  appearance: BiographyLongText.optional(), biography: BiographyLongText.optional(),
  trait: BiographyLongText.optional(), ideal: BiographyLongText.optional(),
  bond: BiographyLongText.optional(), flaw: BiographyLongText.optional(),
  alignment: BiographyShortText.optional(), gender: BiographyShortText.optional(),
  age: BiographyShortText.optional(), height: BiographyShortText.optional(),
  weight: BiographyShortText.optional(), eyes: BiographyShortText.optional(),
  skin: BiographyShortText.optional(), hair: BiographyShortText.optional(), faith: BiographyShortText.optional(),
});
export type CharacterBiography = z.infer<typeof CharacterBiographySchema>;
export const BiographyEditsSchema = z.array(z.strictObject({
  field: BiographyFieldSchema, expected: BiographyLongText, value: BiographyLongText,
})).min(1).max(BIOGRAPHY_FIELDS.length)
  .refine((edits) => new Set(edits.map((e) => e.field)).size === edits.length, 'campo repetido')
  .refine((edits) => edits.every(({ field, expected, value }) =>
    CharacterBiographySchema.safeParse({ [field]: value }).success &&
    CharacterBiographySchema.safeParse({ [field]: expected }).success), 'texto excede o limite do campo');

/** Diário de personagem ou NPC: privado (dono/mestre) ou compartilhado com a mesa. */
export const MAX_JOURNAL_ENTRIES = 20;
export const JournalDraftSchema = z.strictObject({
  title: z.string().trim().min(1).max(120),
  content: z.string().max(4000),
  visibility: z.enum(['private', 'shared']),
});
export type JournalDraft = z.infer<typeof JournalDraftSchema>;
export const JournalEntrySchema = JournalDraftSchema.extend({
  id: UuidSchema,
  revision: z.int().positive(),
  updatedAt: z.int().nonnegative(),
});
export const CharacterJournalSchema = z.array(JournalEntrySchema).max(MAX_JOURNAL_ENTRIES)
  .refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length, 'entrada repetida');
export type CharacterJournalEntry = z.infer<typeof JournalEntrySchema>;
export const JournalOrderSchema = z.array(UuidSchema).max(MAX_JOURNAL_ENTRIES).refine(ids => new Set(ids).size === ids.length);

export const SheetFolderSchema = z.string().trim().min(1).max(60);
export const SheetPlayersSchema = z.array(UuidSchema).max(256);
const sheetFields = {
  folder: SheetFolderSchema.optional(),
  readerIds: SheetPlayersSchema.optional(),
};
const ownedSheetFields = {
  ...sheetFields, ownerId: UuidSchema, editorIds: SheetPlayersSchema.optional(),
};
export const CampaignSheetSchema = z.strictObject({
  ...ownedSheetFields,
  id: UuidSchema, name: NameSchema, notes: z.string().max(10000), revision: z.int().positive(),
  image: Sha256Schema.optional(),
  source: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('item'), definition: ItemSchema }),
    z.strictObject({ kind: z.literal('spell'), definition: SpellSchema }),
  ]),
});
export type CampaignSheet = z.infer<typeof CampaignSheetSchema>;

export const TokenSchema = z.strictObject({
  id: UuidSchema,
  diceFinish: SharedDieFinishSchema.optional(),
  diceStyles: ActorDiceStylesSchema.optional(),
  mapId: UuidSchema,
  name: NameSchema,
  position: PointSchema,
  size: SizeSchema,
  monsterId: z.string().min(1).nullable(),
  image: Sha256Schema.nullable(),
  /** Enquadramento e moldura da imagem no mapa; ausente usa o padrão (nota 0394). */
  look: TokenLookSchema.optional(),
  /** Modelo 3D nos mapas 3D; ausente usa a peça padrão (nota 0397). */
  miniature: TokenMiniatureSchema.optional(),
  /** Retrato da ficha de NPC: ausente herda a imagem do mapa; null limpa somente o retrato. */
  npcPortrait: Sha256Schema.nullable().optional(),
  ...sheetFields,
  ownerIds: z.array(UuidSchema),
  npcInventory: NpcInventorySchema.optional(),
  npcHitDiceSpent: NpcHitDiceSpentSchema.optional(),
  npcBiography: CharacterBiographySchema.optional(),
  /** Texto público separado da biografia privada, visível apenas com identificação precisa do NPC. */
  npcPublicBiography: BiographyLongText.optional(),
  /** Presente apenas em PdMs importantes, por instância. */
  npcDeathSaves: DeathSavesSchema.optional(),
  /** Nota privada do mestre; ausente quando não configurada. */
  npcLoyalty: NpcLoyaltySchema.optional(),
  npcJournal: CharacterJournalSchema.optional(),
  /** Personagem representado pelo token, ou `null` (monstro, objeto). */
  characterId: UuidSchema.nullable(),
  /**
   * PV do próprio token (monstros, objetos), com o máximo; `null` se não tem
   * (token de personagem: os PV são do personagem). Para jogadores que não são
   * donos do token, chega sempre `null` (seção 2.12).
   */
  hp: TokenHitPointStateSchema.nullable(),
  /** Condições do token; vazias num token de personagem (valem as do personagem). */
  conditions: ConditionStateSchema,
  /** Efeitos de magia sobre o token (nota 0062); vazios num token de personagem (vão nos ajustes dele). */
  spellEffects: z.array(SessionAdjustmentSchema).max(MAX_ADJUSTMENTS).default([]),
  /** Magia em que o monstro se concentra (nota 0068); `null` num token de personagem (vale a dele). */
  concentration: ConcentrationSchema.nullable().default(null),
  /** Usos limitados do monstro; para quem não vê os PV do token, chega vazio (seção 2.12). */
  uses: MonsterUsesSchema.default(NO_MONSTER_USES),
  /** Alcance de visão próprio em pés (5–300), ou `null` para usar o padrão do mapa (nota 0056). */
  visionFeet: VisionFeetSchema.nullable(),
  /** Modo de visão preferido do token (`vision-5e`: `blindsight`, `darkvision`, `devilsSight`, `truesight`), ou `null` para automático. */
  visionMode: SelectableVisionModeSchema.nullable().default(null),
  /** Status especiais de visão alternáveis no token (`vision-5e`, ex.: `inaudible`, `ethereal`, `burrowing`). */
  visionStatuses: z.array(ToggleableVisionStatusSchema).max(16).default([]),
  /** Nível de detecção entregue ao cliente pela filtragem de visibilidade (`precise` ou `imprecise`). */
  detectionLevel: z.enum(['precise', 'imprecise']).optional(),
  /** Filtros/auras de detecção ativos neste token para o visualizador (`vision-5e`). */
  detectionFilters: z.array(DetectionFilterKindSchema).max(8).optional(),
  /** Orientação do token em graus (0..359, sentido horário). */
  rotation: TokenRotationSchema.default(0),
  /** Elevação do token em pés (−1000..1000). */
  elevation: TokenElevationSchema.default(0),
  /** Se o token está oculto dos jogadores pelo mestre (seção 2.12, nota 0070). */
  hidden: z.boolean(),
  /** Se o token está marcado como morto (automático a 0 PV em monstros ou override do mestre; nota 0070). */
  dead: z.boolean(),
  /** Criatura invocada (nota 0119), ou `null`. */
  summon: TokenSummonSchema.nullable().default(null),
  /** Forma ativa do monstro (nota 0124), ou `null`; vale o bloco dela, com os PV do token. */
  form: CreatureFormSchema.nullable().default(null),
  /** Forma do próprio Shape-Shift do monstro (nota 0125) e o tamanho do token antes dela, ou `null` (a forma verdadeira). */
  shift: z.strictObject({ formId: IdSchema, size: SizeSchema }).nullable().default(null),
  /** Montado (nota 0136): o token da montaria e se ela é controlada (age na iniciativa de quem monta), ou `null`. */
  mounted: z.strictObject({ tokenId: UuidSchema, controlled: z.boolean() }).nullable().default(null),
  /** Debaixo d'água (nota 0136): os ataques com arma e a Resistência a fogo. */
  underwater: z.boolean().default(false),
  /** O tamanho mudado por efeito (Enlarge/Reduce; nota 0143): o de antes e o posto, ou `null`. */
  resized: z.strictObject({ from: SizeSchema, to: SizeSchema }).nullable().default(null),
});
export type Token = z.infer<typeof TokenSchema>;

/** Descanso em andamento: o tipo e quem descansa (nota 0050). */
export const SessionRestSchema = z.strictObject({
  kind: z.enum(['short', 'long']),
  characterIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS),
});
export type SessionRest = z.infer<typeof SessionRestSchema>;

/**
 * Viagem em andamento (nota 0134): a etapa escolhida pelo mestre, quem viaja
 * e o dia corrente (as horas, as horas contadas para a viagem estendida, que
 * dobram em grande altitude, e as de galope). O "Amanhecer" começa outro dia.
 */
export const SessionTravelSchema = TravelSetupSchema.extend({
  vehicleId: UuidSchema.optional(),
  characterIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS),
  hours: z.int().min(0).max(MAX_TRAVEL_HOURS),
  exertion: z.int().min(0).max(2 * MAX_TRAVEL_HOURS),
  gallopHours: z.int().min(0).max(MAX_TRAVEL_HOURS),
});
export type SessionTravel = z.infer<typeof SessionTravelSchema>;

/** Valor de atributo rolado (3 a 18). */
const RolledScoreSchema = z.int().min(3).max(18);

/**
 * Personagem da campanha: as escolhas de construção e o inventário (o motor
 * calcula a ficha). `baseScores` fica `null` até os atributos serem definidos;
 * `rolledScores` guarda os valores rolados pelo Host, os únicos aceitos no método `rolled`.
 */
/** Dado de inspiração que o personagem guarda (nota 0079): o dado e quem deu. */
export const InspirationDieSchema = z.strictObject({ dice: DiceSchema, name: LabelSchema, giverId: UuidSchema, giverName: NameSchema });
export type InspirationDie = z.infer<typeof InspirationDieSchema>;

/** O alvo que uma característica marcou (Quivering Palm, nota 0085). */
export const CharacterMarkSchema = z.strictObject({ tokenId: UuidSchema, targetName: NameSchema });

export const WizardPreparationIdsSchema = z.array(IdSchema).max(100).refine(ids => new Set(ids).size === ids.length, 'magia repetida');
export const WizardPreparationSchema = z.strictObject({ spellIds: WizardPreparationIdsSchema, revision: z.int().positive(), canChange: z.boolean() });

export const EquipmentClaimSchema = z.strictObject({
  key: z.string().min(1).max(500),
  sourceName: z.string().min(1).max(100),
  grant: EquipmentGrantSchema,
  choices: z.array(EquipmentChoiceLockSchema).max(20),
  at: z.int().nonnegative(),
});
export const SessionCharacterSchema = z.strictObject({
  equipmentClaims: z.array(EquipmentClaimSchema).max(200).refine(rows => new Set(rows.map(row => row.key)).size === rows.length).optional(),
  id: UuidSchema,
  diceFinish: SharedDieFinishSchema.optional(),
  diceStyles: ActorDiceStylesSchema.optional(),
  ...ownedSheetFields,
  name: NameSchema,
  baseScores: BaseScoresSchema.nullable(),
  rolledScores: z.array(RolledScoreSchema).length(ABILITY_ROLL_SETS).nullable(),
  steps: CharacterSchema.shape.steps,
  /** Estado separado das escolhas: muda o tempo todo, só por `Intent` ao Host. */
  inventory: InventorySchema,
  /** PV sofridos e temporários; o máximo vem da ficha. */
  hp: HitPointStateSchema,
  /** Ajustes do mestre, na ordem em que foram aplicados. */
  adjustments: z.array(SessionAdjustmentSchema).max(MAX_ADJUSTMENTS),
  /** Condições postas na mesa e o nível de Exaustão (entram na ficha). */
  conditions: ConditionStateSchema,
  /** Salvaguardas contra a Morte (nota 0044). */
  deathSaves: DeathSavesSchema,
  /** Magia em que se concentra, ou `null` (nota 0045). */
  concentration: ConcentrationSchema.nullable(),
  /** Dados de Vida gastos por tamanho; o descanso longo devolve todos (nota 0050). */
  hitDiceSpent: HitDiceSpentSchema,
  /** Espaços de magia gastos; os descansos devolvem (nota 0051). */
  spellSlotsSpent: SpellSlotsSpentSchema,
  wizardPreparation: WizardPreparationSchema.optional(),
  druidPreparation: WizardPreparationSchema.optional(),
  /** Preferred class for already-known, independently acquired spells. */
  spellClassSources: z.record(IdSchema, IdSchema).optional(),
  /** Usos gastos dos recursos da ficha; os descansos devolvem (nota 0052). */
  resourcesSpent: ResourcesSpentSchema,
  /** Dado de inspiração guardado (Bardic Inspiration, nota 0079): um de cada vez. */
  inspiration: InspirationDieSchema.nullable().default(null),
  /** Quem cada característica marcou, um por marca (Quivering Palm, nota 0085). */
  marks: z.record(IdSchema, CharacterMarkSchema).default({}),
  /** Inspiração Heroica: rola de novo um d20 do personagem (nota 0112). */
  heroicInspiration: z.boolean().default(false),
  /** A forma ativa (Wild Shape, Shapechange; nota 0121), ou `null`. */
  form: CreatureFormSchema.nullable().default(null),
  /** Retrato/token do personagem (SHA-256 de uma imagem no `AssetStore`), ou `null`. */
  portrait: Sha256Schema.nullable().default(null),
  /** Os projetos de fabricação em andamento (nota 0135). */
  crafting: z.array(CraftingProjectSchema).max(MAX_CRAFTING_PROJECTS).default([]),
  /** Ausente na visão de terceiros; presente (mesmo vazio) para dono/mestre. */
  biography: CharacterBiographySchema.optional(),
  movementEncumbrance: z.boolean().optional(),
  /** Lista filtrada para cada jogador. Ausente em estados anteriores à migração. */
  journal: CharacterJournalSchema.optional(),
});
export type SessionCharacter = z.infer<typeof SessionCharacterSchema>;

/** Dano proposto por um ataque, esperando o mestre aplicar ou descartar. Só o mestre vê. */
/** O dano por tipo de uma proposta, depois das defesas do alvo (nota 0088). */
const DamagePartsSchema = z
  .array(z.strictObject({ type: DamageTypeSchema, amount: z.int().nonnegative(), resisted: z.boolean(), vulnerable: z.boolean(), /** Antes das defesas (absorção; nota 0094). */ incoming: z.int().nonnegative().optional() }))
  .max(20);

export const DamageProposalSchema = z.strictObject({
  id: UuidSchema,
  /** Entrada `attack_roll`, `save_roll`, `mastery_damage`, `spell_damage` ou `trait_damage` que gerou a proposta. */
  entryId: UuidSchema,
  targetTokenId: UuidSchema,
  targetName: NameSchema,
  amount: z.int().nonnegative(),
  /** O dano por tipo, depois das defesas do alvo, para as reações ao dano (nota 0088). */
  parts: DamagePartsSchema,
  /** A reação ao dano já usada nesta proposta (uma por proposta). */
  reaction: z.strictObject({ characterId: UuidSchema, name: LabelSchema }).optional(),
});
export type DamageProposal = z.infer<typeof DamageProposalSchema>;

/**
 * Salvaguarda que falhou num alvo com Resistência Lendária: as consequências
 * esperam o mestre usar a resistência ou aceitar a falha (nota 0069).
 */
export const PendingSaveSchema = z.strictObject({
  id: UuidSchema,
  /** A entrada `save_roll` ou `concentration_save`. */
  entryId: UuidSchema,
  targetTokenId: UuidSchema,
  targetName: NameSchema,
  label: LabelSchema,
  /** Dano na falha e no sucesso, depois das defesas; o id da proposta é o do resultado. */
  damage: z
    .strictObject({ proposalId: UuidSchema, failed: z.int().nonnegative(), saved: z.int().nonnegative(), failedParts: DamagePartsSchema, savedParts: DamagePartsSchema })
    .optional(),
  ...SaveFailureFields,
  /** Concentração que acaba na falha. */
  concentration: IdSchema.optional(),
  concentrationCastingId: UuidSchema.optional(),
});
export type PendingSave = z.infer<typeof PendingSaveSchema>;

/**
 * Ataque de um personagem que errou com um dado de inspiração à mão: o
 * resultado espera quem atacou usar o dado ou aceitar o erro (nota 0079).
 * O d20 já foi rolado; o resto (dano, maestria, efeitos) só quando decidir.
 */
export const PendingAttackSchema = z.strictObject({
  id: UuidSchema,
  sheetLaunch: SharedDieFlickSchema.optional(),
  /** Quem pediu o ataque e com que papel: a resolução segue como se fosse ele. */
  authorId: UuidSchema,
  role: RoleSchema,
  characterId: UuidSchema,
  characterName: NameSchema,
  instanceId: InstanceIdSchema,
  label: LabelSchema,
  targetTokenId: UuidSchema,
  targetName: NameSchema,
  advantage: z.boolean().optional(),
  disadvantage: z.boolean().optional(),
  riders: z.array(ChosenRiderSchema).max(10).optional(),
  /** Segundo ataque do Cleave: o `attack_roll` de origem. */
  cleaveOf: UuidSchema.optional(),
  /** De onde vem o ataque e o tipo de dano do pacto (nota 0104). */
  use: AttackUseSchema.optional(),
  damageType: DamageTypeSchema.optional(),
  mastery: WeaponMasterySchema.optional(),
  /** O ataque de uma magia com a arma (True Strike; nota 0143): a parte do `spell_cast`. */
  spellOf: SpellOfSchema.optional(),
  /** O d20 rolado e o que as regras do d20 fizeram; o modo, para rolar de novo (nota 0087). */
  roll: z.strictObject({
    mode: z.enum(['normal', 'advantage', 'disadvantage']),
    dice: z.array(z.int().min(1).max(20)).min(1).max(4),
    modifierDice: D20ModifierDiceSchema,
    natural: z.int().min(1).max(20),
    die: z.int(),
    total: z.int(),
    notes: LogList,
    diceTerms: RecordedDiceTermsSchema.optional(),
  }),
});
export type PendingAttack = z.infer<typeof PendingAttackSchema>;

/**
 * Salvaguarda de um personagem que falhou com um dado de inspiração à mão
 * (nota 0080): as consequências esperam o dono usar o dado ou aceitar.
 */
export const PendingInspirationSchema = z.strictObject({
  id: UuidSchema,
  characterId: UuidSchema,
  characterName: NameSchema,
  label: LabelSchema,
  dc: z.int().min(1).max(40),
  /** O d20 rolado e o que as regras do d20 fizeram. */
  roll: z.strictObject({
    mode: z.enum(['normal', 'advantage', 'disadvantage']),
    dice: z.array(z.int().min(1).max(20)).min(1).max(4),
    modifierDice: D20ModifierDiceSchema,
    natural: z.int().min(1).max(20),
    modifier: z.int(),
    total: z.int(),
    notes: LogList,
    diceTerms: RecordedDiceTermsSchema.optional(),
  }),
  wait: z.discriminatedUnion('kind', [
    /** Salvaguarda forçada (`save.force`, magia, item): as consequências da falha, como na Resistência Lendária. */
    z.strictObject({ kind: z.literal('save'), save: PendingSaveSchema.omit({ id: true }) }),
    /** Salvaguarda de Concentração: a entrada `concentration_save` e a magia que acaba na falha. */
    z.strictObject({ kind: z.literal('concentration'), entryId: UuidSchema, spellId: IdSchema, castingId: UuidSchema.optional() }),
    /** Salvaguarda contra a Morte: o `death_save` só entra quando decidir. */
    z.strictObject({ kind: z.literal('death') }),
  ]),
});
export type PendingInspiration = z.infer<typeof PendingInspirationSchema>;

export const InitiativeSchema = z.int().min(MIN_INITIATIVE).max(MAX_INITIATIVE);

/** Combatente: o token e a iniciativa (`null` para quem não pode ver, seção 2.12). */
export const CombatOptionsSchema = z.strictObject({
  autoBegin: z.boolean().optional(),
  autoDefeat: z.boolean().optional(),
  autoEnd: z.boolean().optional(),
  hideFirst: z.boolean().optional(),
  shareInitiative: z.boolean().optional(),
  shareParty: z.boolean().optional(),
});

export const EncounterPlaceholderLinkSchema = z.strictObject({
  encounterId: UuidSchema, variant: NameSchema, row: z.int().min(0).max(MAX_COMBATANTS-1),
  slot: z.int().min(0).max(MAX_COMBATANTS-1), monsterId: IdSchema,
});
export type EncounterPlaceholderLink = z.infer<typeof EncounterPlaceholderLinkSchema>;
export const CombatantSchema = z.strictObject({
  /** Private Host link for a tokenless initiative position reserved by a saved template. */
  placeholder: EncounterPlaceholderLinkSchema.optional(),
  hidden: z.boolean().optional(),
  defeated: z.boolean().optional(),
  surprised: z.boolean().optional(),
  event: z.strictObject({ name: NameSchema, image: Sha256Schema.optional(), expires: z.int().positive().optional(), duration: z.int().positive().optional() }).optional(),
  spent: z.strictObject({ action: z.boolean().optional(), bonus: z.boolean().optional(), reaction: z.boolean().optional() }).optional(),
  revealed: z.boolean().optional(),
  pendingRoll: z.boolean().optional(),
  tokenId: UuidSchema,
  initiative: InitiativeSchema.nullable(),
  /** Desempate: o modificador da iniciativa (`null` como a iniciativa). */
  modifier: z.int().nullable(),
  /** Age logo depois deste combatente, na mesma iniciativa (a criatura invocada; nota 0119). */
  follows: UuidSchema.optional(),
}).refine(c => !c.placeholder || (!!c.event && c.event.expires === undefined && c.event.duration === undefined && !c.pendingRoll && !c.follows && c.initiative !== null && c.modifier !== null), "Marcador de criatura inválido");
export type Combatant = z.infer<typeof CombatantSchema>;

/** Efeito temporário de uma maestria, preso ao próximo turno do atacante (nota 0042). */
export const TimedEffectSchema = z
  .strictObject({
    id: UuidSchema,
    /**
     * `stunning`: o sucesso do Stunning Strike, Vantagem no próximo ataque de qualquer um contra o alvo (nota 0083).
     * `resistance`: Resistência do alvo a `damageType` até o fim do turno (Superior Hunter's Defense, nota 0088).
     * Nota 0105: `studied` (Vantagem no próximo ataque de quem errou contra o alvo; Studied Attacks), `steady`
     * (Vantagem no próximo ataque de quem usou, que é a fonte e o alvo; Steady Aim), `hamstring` (−15 ft),
     * `staggering` (Desvantagem na próxima salvaguarda do alvo) e `sundering` (+5 no próximo ataque de outra
     * criatura contra o alvo), do Brutal Strike. Nota 0106: `defended`, o alvo (quem acertou) tem Desvantagem nos
     * ataques contra a fonte até o fim do turno (Multiattack Defense). Nota 0142: `enfeebled`, o sucesso no
     * Ray of Enfeeblement, Desvantagem no próximo ataque do alvo até o início do próximo turno da fonte.
     */
    kind: TimedEffectKindSchema,
    sourceTokenId: UuidSchema,
    targetTokenId: UuidSchema,
    until: TurnExpirySchema,
    damageType: DamageTypeSchema.optional(),
    stored: z.strictObject({ type: InterceptionElementSchema, dice: z.string().regex(/^[1-9]d(?:4|6|8|10|12)$/) }).optional(),
  })
  .refine(e => e.kind === 'stored_element'
    ? e.stored !== undefined && e.until.at === 'turn_end' && e.until.tokenId === e.sourceTokenId && e.sourceTokenId === e.targetTokenId
    : e.stored === undefined, { message: 'Carga elemental inválida' })
  .refine((e) => (e.kind === 'resistance') === (e.damageType !== undefined), { message: 'damageType só (e sempre) na Resistência' });
export type TimedEffect = z.infer<typeof TimedEffectSchema>;

/** Combate em andamento: a rodada, o combatente da vez, a ordem de turnos e os efeitos temporários. */
export const CombatSchema = z
  .strictObject({
    round: z.int().min(1),
    turn: z.int().min(0),
    /** Na visão de um jogador, a vez é de um token oculto: `turn` não vale (seção 2.12, nota 0071). */
    hiddenTurn: z.boolean().optional(),
    preparing: z.boolean().optional(),
    options: CombatOptionsSchema.optional(),
    ping: z.strictObject({ tokenId: UuidSchema, id: UuidSchema }).optional(),
    events: z.array(z.strictObject({ name: NameSchema, expires: z.int().positive(), hidden: z.boolean().optional() })).max(20).optional(),
    combatants: z.array(CombatantSchema).min(1).max(MAX_COMBATANTS),
    /** Combates gravados antes da versão 13 não têm o campo: começam sem efeitos. */
    effects: z.array(TimedEffectSchema).max(MAX_COMBATANTS * 4).default([]),
    /** Dano extra e características de uma vez por turno já usados, no turno da rodada e do combatente anotados (notas 0077 e 0083). */
    usedRiders: z.array(z.strictObject({ characterId: UuidSchema, riderId: IdSchema, round: z.int().min(1), turnTokenId: UuidSchema })).max(200).optional(),
    /**
     * Os ataques do personagem da vez no turno (nota 0104): os da ação Attack,
     * as ações a mais (Action Surge) e se já fez o ataque extra da Light. Vale
     * só no turno anotado (a rodada e o token).
     */
    turnAttacks: z
      .strictObject({ characterId: UuidSchema, round: z.int().min(1), turnTokenId: UuidSchema, attacks: z.int().min(0).max(50), actions: z.int().min(1).max(10), light: z.boolean() })
      .optional(),
    /** O dano por tipo que os monstros com membros decepáveis sofreram no turno em andamento (Loathsome Limbs; nota 0120). */
    turnDamage: z.array(z.strictObject({ tokenId: UuidSchema, damageType: DamageTypeSchema, amount: z.int().min(1) })).max(200).optional(),
    /** As salvaguardas das áreas de magia já feitas no turno (nota 0146): uma por gabarito, criatura e turno. */
    zoneSaves: z.array(z.strictObject({ templateId: UuidSchema, spellOf: SpellOfSchema.optional(), tokenId: UuidSchema, round: z.int().min(1), turnTokenId: UuidSchema })).max(200).optional(),
    /** Quem já usou a Reação: um personagem (nota 0088) ou um monstro (`tokenId`, nota 0095); volta no início do próprio turno. */
    usedReactions: z
      .array(
        z
          .strictObject({ characterId: UuidSchema.optional(), tokenId: UuidSchema.optional(), round: z.int().min(1) })
          .refine((r) => (r.characterId === undefined) !== (r.tokenId === undefined), { message: 'um personagem ou um token' }),
      )
      .max(MAX_COMBATANTS)
      .optional(),
  })
  .refine((c) => c.turn < c.combatants.length, { message: 'turno fora da ordem' })
  .refine((c) => new Set(c.combatants.map((x) => x.tokenId)).size === c.combatants.length, { message: 'token repetido no combate' });
export type Combat = z.infer<typeof CombatSchema>;

/** Um ponto do grid em quadrados (pode ser fracionário: uma interseção). */
const GridPointSchema = z.strictObject({ x: z.number().min(-1).max(1001), y: z.number().min(-1).max(1001) });

/**
 * Gabarito de área no mapa (nota 0099): a área, o ponto escolhido e de quem
 * parte (o Cone, a Linha, a Emanação), a origem (a parte da magia ou a ação
 * do monstro) e os alvos que o Host propõe (quem tem alguma célula dentro).
 * `lasting`: permanece após resolver; `lifetime` acompanha duração e término
 * das magias. Áreas livres continuam até alguém tirar.
 */
export const AreaTemplateSchema = z.strictObject({
  id: UuidSchema,
  mapId: UuidSchema,
  authorId: UuidSchema,
  label: LabelSchema,
  area: AreaSchema,
  at: GridPointSchema,
  fromTokenId: UuidSchema.optional(),
  source: z.union([z.strictObject({ entryId: UuidSchema, part: z.int().min(0).max(MAX_SPELL_PARTS - 1) }), z.strictObject({ tokenId: UuidSchema, actionId: IdSchema }), z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, activityId: IdSchema.optional() }), z.strictObject({ characterId: UuidSchema, featureId: IdSchema })]).optional(),
  /** Índice do gabarito da parte; ausência equivale ao primeiro. */
  areaIndex: z.int().min(0).max(9).optional(),
  targets: z.array(UuidSchema).max(500),
  lasting: z.boolean(),
  /** Host-only cast mechanics for automatic saves, retained for the template lifetime. */
  spellZone: SpellZoneCastSchema.optional(),
  lifetime: z.strictObject({
    remainingSeconds: z.int().positive().optional(),
    // Metadados de controle do Host, omitidos nas visões dos jogadores.
    anchor: z.strictObject({ tokenId: UuidSchema, round: z.int().positive() }).optional(),
    concentration: z.strictObject({ spellId: IdSchema, castingId: UuidSchema.optional(), caster: z.union([z.strictObject({ tokenId: UuidSchema }), z.strictObject({ characterId: UuidSchema })]) }).optional(),
  }).optional(),
});
export type AreaTemplate = z.infer<typeof AreaTemplateSchema>;

export const MAX_PARTY_GROUPS = 20;
export const GroupMemberIdsSchema = z.array(UuidSchema).max(MAX_COMBATANTS)
  .refine((ids) => new Set(ids).size === ids.length, 'membro repetido');
export const GroupDetailsSchema = z.strictObject({
  name: NameSchema, description: z.string().max(4000), memberIds: GroupMemberIdsSchema,
});
export const PartyGroupSchema = GroupDetailsSchema.extend({
  id: UuidSchema, revision: z.int().positive(),
  inventory: InventorySchema.refine((inventory) =>
    (inventory.containers?.length ?? 0) === 0 && inventory.items.length <= 500 &&
    inventory.items.every((entry) => !entry.equipped && !entry.attuned && !entry.pact), 'estoque coletivo inválido'),
});
export type PartyGroup = z.infer<typeof PartyGroupSchema>;

export const MAX_REGISTERED_VEHICLES = 20;
export const VehicleOccupantSchema = z.strictObject({
  characterId: UuidSchema, role: z.enum(['crew', 'passenger']), station: z.string().max(100),
});
export const VehicleDetailsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(4000),
  occupants: z.array(VehicleOccupantSchema).max(MAX_COMBATANTS)
    .refine((entries) => new Set(entries.map((e) => e.characterId)).size === entries.length, 'ocupante repetido'),
  hiredCrew: z.int().min(0).max(1000),
});
export const VehicleRecordSchema = VehicleDetailsSchema.extend({
  id: UuidSchema, revision: z.int().positive(), itemId: IdSchema, typeName: NameSchema,
  speedMph: z.number().positive().max(100), crewRequired: z.int().nonnegative().max(1000),
  passengerCapacity: z.int().nonnegative().max(1000), cargoTons: z.number().nonnegative(),
  ac: z.int().min(1).max(40), hpMax: z.int().positive().max(MAX_HIT_POINTS),
  hp: z.int().nonnegative().max(MAX_HIT_POINTS), damageThreshold: z.int().positive().optional(),
  cargo: InventorySchema.refine((inventory) => (inventory.containers?.length ?? 0) === 0 &&
    inventory.items.length <= 500 && inventory.items.every((e) => !e.equipped && !e.attuned && !e.pact)),
  cargoWeight: z.number().nonnegative(),
  cargoUnknown: z.int().nonnegative(),
}).refine((vehicle) => vehicle.hp <= vehicle.hpMax, 'PV acima do máximo');
export type RegisteredVehicle = z.infer<typeof VehicleRecordSchema>;

export const MAX_SAVED_ENCOUNTERS = 40;
export const EncounterCombatEventSchema = z.strictObject({
  name: NameSchema, initiative: InitiativeSchema, duration: z.int().min(0).max(100), hidden: z.boolean(), image: Sha256Schema.optional(),
});
const EncounterPlanMemberBaseSchema = z.strictObject({
  key: z.string().min(1).max(36), include: z.boolean(), surprised: z.boolean(), hidden: z.boolean(),
});
const EncounterPlanInitiativeSchema = z.strictObject({ total: InitiativeSchema, modifier: z.int(), source: z.enum(['roll', 'manual']) });
const EncounterPlanMemberSchema = EncounterPlanMemberBaseSchema.extend({ initiative: EncounterPlanInitiativeSchema.optional() });
export const EncounterCombatPlanSchema = z.strictObject({
  members: z.array(EncounterPlanMemberSchema).max(MAX_COMBATANTS).refine(rows => new Set(rows.map(row => row.key)).size === rows.length, 'Membro repetido'),
  events: z.array(EncounterCombatEventSchema).max(MAX_COMBATANTS),
});
export const EncounterPlanDraftSchema = z.strictObject({
  members: z.array(EncounterPlanMemberBaseSchema.extend({ manualInitiative: InitiativeSchema.nullable().optional() })).max(MAX_COMBATANTS).refine(rows => new Set(rows.map(row => row.key)).size === rows.length, 'Membro repetido'),
  events: z.array(EncounterCombatEventSchema).max(MAX_COMBATANTS),
});
export type EncounterCombatPlan = z.infer<typeof EncounterCombatPlanSchema>;
export type EncounterPlanDraft = z.infer<typeof EncounterPlanDraftSchema>;
const BlueprintItemSchema = z.strictObject({
  itemId: IdSchema, baseItemId: IdSchema.optional(), variantId: IdSchema.optional(), spellId: IdSchema.optional(),
  quantity: z.int().min(1).max(MAX_ITEM_QUANTITY),
});
const BlueprintEnemySchema = z.strictObject({
  monsterId: IdSchema, min: z.int().min(0).max(MAX_COMBATANTS),
  quantityFormula: z.string().max(100).optional(),
  // Each possible creature has a relative position in world units.
  positions: z.array(PointSchema).min(1).max(MAX_COMBATANTS),
  equipment: z.array(BlueprintItemSchema.extend({ equipped: z.boolean().optional() })).max(20),
}).refine(row => row.min <= row.positions.length, 'Quantidade mínima maior que a máxima')
  .refine(row => {
    if (row.quantityFormula === undefined) return true;
    const bounds = encounterQuantityBounds(row.quantityFormula);
    return bounds?.formula === row.quantityFormula && bounds.min === row.min && bounds.max === row.positions.length;
  }, 'Fórmula incompatível com os limites das quantidades');
const BlueprintVariantSchema = z.strictObject({
  name: NameSchema,
  enemies: z.array(BlueprintEnemySchema).min(1).max(MAX_COMBATANTS),
  rolledQuantities: z.array(z.int().min(0).max(MAX_COMBATANTS)).max(MAX_COMBATANTS).optional(),
  preparedHp: z.array(z.strictObject({ row: z.int().min(0).max(MAX_COMBATANTS - 1), slot: z.int().min(0).max(MAX_COMBATANTS - 1),
    max: z.int().min(1).max(MAX_HIT_POINTS) })).max(MAX_COMBATANTS)
    .refine(rows => new Set(rows.map(r => String(r.row) + ':' + String(r.slot))).size === rows.length, 'PV de posição repetida').optional(),
  combatPlan: EncounterCombatPlanSchema.optional(),
  loot: z.array(BlueprintItemSchema.extend({ chance: z.int().min(0).max(100) })).max(50),
}).refine(v => v.enemies.reduce((n, row) => n + row.positions.length, 0) <= MAX_COMBATANTS &&
  v.enemies.some(row => row.min > 0), 'Composição vazia ou acima do limite de combatentes')
  .refine(v => v.rolledQuantities === undefined || (v.rolledQuantities.length === v.enemies.length &&
    v.rolledQuantities.every((count, i) => count >= (v.enemies[i]?.min ?? MAX_COMBATANTS + 1) && count <= (v.enemies[i]?.positions.length ?? -1))), 'Pré-rolagem incompatível com a composição')
  .refine(v => v.combatPlan === undefined || v.combatPlan.members.every(m =>
    v.enemies.some((row, i) => row.positions.some((_, j) => m.key === String(i) + ':' + String(j)))), 'Membro do plano fora da composição')
  .refine(v => v.preparedHp === undefined || v.preparedHp.every(h =>
    h.slot < (v.rolledQuantities?.[h.row] ?? v.enemies[h.row]?.positions.length ?? 0)), 'PV preparados fora da composição');
export const EncounterBlueprintSchema = z.strictObject({
  variants: z.array(BlueprintVariantSchema).min(1).max(6)
    .refine(rows => new Set(rows.map(row => row.name)).size === rows.length, 'Variante repetida'),
});
export type EncounterBlueprint = z.infer<typeof EncounterBlueprintSchema>;

export const EncounterDetailsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100), description: z.string().max(4000),
  mapId: UuidSchema, tokenIds: z.array(UuidSchema).max(MAX_COMBATANTS)
    .refine((ids) => new Set(ids).size === ids.length, 'token repetido'),
});
export const SavedEncounterSchema = EncounterDetailsSchema.safeExtend({
  /** Resumo privado, separado da descrição completa; ausente em encontros antigos. */
  summary: z.string().max(1000).optional(),
  id: UuidSchema, revision: z.int().positive(),
  blueprint: EncounterBlueprintSchema.optional(),
  combatPlan: EncounterCombatPlanSchema.optional(),
  image: Sha256Schema.nullable().optional(),
  inventory: InventorySchema.refine((inventory) => (inventory.containers?.length ?? 0) === 0 &&
    inventory.items.length <= 500 && inventory.items.every((entry) => !entry.equipped && !entry.attuned && !entry.pact)),
});
export type SavedEncounter = z.infer<typeof SavedEncounterSchema>;

export const MAX_FACTIONS = 30;
export const FactionMemberSchema = z.strictObject({
  characterId: UuidSchema, rank: z.string().trim().max(100), renown: z.int().min(0).max(10000),
});
export const FactionRelationSchema = z.enum(['allied', 'neutral', 'hostile']);
export const FactionDetailsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  motto: z.string().max(200), description: z.string().max(4000),
  visibility: z.enum(['public', 'members', 'gm']).optional(),
  memberVisibility: z.enum(['all', 'self']).optional(),
  members: z.array(FactionMemberSchema).max(MAX_COMBATANTS)
    .refine((entries) => new Set(entries.map((e) => e.characterId)).size === entries.length, 'membro repetido'),
});
export const FactionRecordSchema = FactionDetailsSchema.extend({
  id: UuidSchema, revision: z.int().positive(),
  relationships: z.record(UuidSchema, FactionRelationSchema),
});
export type RegisteredFaction = z.infer<typeof FactionRecordSchema>;
export type FactionRelation = z.infer<typeof FactionRelationSchema>;

export const MAX_BASTION_FACILITIES = 24;
export const BASTION_ORDERS = ['Craft', 'Empower', 'Harvest', 'Maintain', 'Recruit', 'Research', 'Trade'] as const;
export const BastionOrderSchema = z.enum(BASTION_ORDERS);
export const BastionFacilityDetailsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(['basic', 'special']),
  size: z.enum(['cramped', 'roomy', 'vast']),
  hirelings: z.int().min(0).max(100), defenders: z.int().min(0).max(100),
  disabled: z.boolean(), notes: z.string().max(2000),
});
export const MAX_BASTION_TEMPLATES = 40;
export const BastionRewardSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('manual') }),
  z.strictObject({ kind: z.literal('gold'), gp: z.int().positive().max(1000000) }),
  z.strictObject({ kind: z.literal('defenders'), count: z.int().positive().max(100) }),
  z.strictObject({ kind: z.literal('item'), itemId: IdSchema, quantity: z.int().positive().max(9999) }),
]);
export const BastionTemplateDetailsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(['basic', 'special']), size: z.enum(['cramped', 'roomy', 'vast']),
  minimumLevel: z.int().min(1).max(20), hirelings: z.int().min(0).max(100),
  costGp: z.int().min(0).max(1000000), days: z.int().min(0).max(3650),
  order: BastionOrderSchema.nullable(), orderCostGp: z.int().min(0).max(1000000),
  reward: BastionRewardSchema,
}).refine((rule) => rule.kind === 'basic'
  ? rule.order === null && rule.reward.kind === 'manual' && rule.orderCostGp === 0
  : rule.minimumLevel >= 5 && rule.hirelings > 0 && rule.order !== null &&
    (rule.reward.kind !== 'defenders' || rule.order === 'Recruit'), 'definição de instalação inválida');
export const BastionTemplateSchema = BastionTemplateDetailsSchema.safeExtend({ id: UuidSchema, revision: z.int().positive() });
export type BastionTemplate = z.infer<typeof BastionTemplateSchema>;

export const BastionFacilitySchema = BastionFacilityDetailsSchema.extend({
  id: UuidSchema, costGp: z.int().min(0).max(1000000),
  daysRemaining: z.int().min(0).max(3650),
  order: BastionOrderSchema.nullable(),
  /** Cópia imutável da regra na aquisição; editar o catálogo não altera instalações existentes. */
  template: BastionTemplateSchema.optional(),
});
export const BastionTurnResultSchema = z.strictObject({
  facilityId: UuidSchema, outcome: z.string().trim().min(1).max(500),
});
export const BastionRecordSchema = z.strictObject({
  id: UuidSchema, characterId: UuidSchema, revision: z.int().positive(),
  name: z.string().trim().min(1).max(100), description: z.string().max(4000),
  turn: z.int().min(0).max(1000000), days: z.int().min(0).max(7000000),
  facilities: z.array(BastionFacilitySchema).max(MAX_BASTION_FACILITIES)
    .refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length, 'instalação repetida'),
  history: z.array(z.strictObject({
    turn: z.int().positive(), at: z.int().nonnegative(),
    notes: z.string().max(1000),
    results: z.array(z.strictObject({
      facilityId: UuidSchema, facilityName: z.string().max(100),
      order: BastionOrderSchema, outcome: z.string().max(500),
    })).max(MAX_BASTION_FACILITIES),
    completed: z.array(z.string().max(100)).max(MAX_BASTION_FACILITIES),
  })).max(12),
});
export type RegisteredBastion = z.infer<typeof BastionRecordSchema>;
export type BastionOrder = z.infer<typeof BastionOrderSchema>;

/** Preferências exclusivamente visuais; nunca configurações de autoridade ou regras. */
export const SyncedSheetPreferencesSchema = z.strictObject({
  colorScheme: z.enum(['theme-dark', 'theme-light']),
  useContextMenu: z.boolean(),
  swapAbilityScoreAndBonus: z.boolean(),
  inlineActivitiesPosition: z.enum(['top', 'bottom']),
  characterSheetTabOrganization: z.enum(['default', 'compact']),
  referenceTooltipCondition: z.boolean(),
  referenceTooltipCreatureType: z.boolean(),
  referenceTooltipFavorite: z.boolean(),
  referenceTooltipSkill: z.boolean(),
  referenceTooltipTool: z.boolean(),
  referenceTooltipMastery: z.boolean(),
  referenceTooltipProperty: z.boolean(),
});
export const SyncedSheetPreferenceRecordSchema = z.strictObject({
  revision: z.int().positive(), settings: SyncedSheetPreferencesSchema,
});
export type SyncedSheetPreferences = z.infer<typeof SyncedSheetPreferencesSchema>;

/** Optional campaign-level selection of existing limited-use resources. */
export const BankedInspirationSchema = z.strictObject({
  enabled: z.boolean(),
  gmOnly: z.boolean(),
  sources: z.record(UuidSchema, IdSchema),
});
export type BankedInspiration = z.infer<typeof BankedInspirationSchema>;

export const SessionStateSchema = z.strictObject({
  sharedDice: SharedDiceSchema.optional(),
  sharedDiceAccess: SharedDiceAccessSchema.optional(),
  interactiveDicePolicy: InteractiveDicePolicySchema.optional(),
  sharedDiceDefaultFinish: SharedDieFinishSchema.optional(),
  sharedDiceDefaultEffect: SharedDieEffectSchema.optional(),
  customDiceTerms: CustomDiceTermsSchema.optional(),
  diceRollFinishes: DiceRollFinishesSchema.optional(),
  diceRoleStyles: DiceRoleStylesSchema.optional(),
  worldDiceDesigns: WorldDiceDesignsSchema.optional(),
  pendingTrayRolls: z.array(PendingTrayRollSchema).max(MAX_PENDING_TRAY_ROLLS).optional(),
  diceRollEffects: DiceRollEffectsSchema.optional(),
  content: ContentCatalogSchema.optional(),
  /** Efeitos, vínculos e sons da campanha (nota 0290). Os jogadores recebem só a aparência em uso. */
  mapEffects: MapEffectsSchema.optional(),
  /** Tabelas aleatórias do mestre (nota 0324). Os jogadores não as recebem. */
  campaignSheets: z.record(UuidSchema, CampaignSheetSchema).optional(),
  storedNpcs: z.record(UuidSchema, TokenSchema).optional(),
  rollTables: RollTablesSchema.optional(),
  /** Os ambientes que o mestre mudou, por criatura (nota 0327); as outras seguem a sugestão. Os jogadores não recebem. */
  monsterEnvironments: MonsterEnvironmentsSchema.optional(),
  compendiumPackages: ActiveStudioPackagesSchema.optional(),
  bankedInspiration: BankedInspirationSchema.optional(),
  /** Regras homebrew opcionais da campanha (nota 0384). Ausente = padrões SRD 5.2.1. */
  homebrewRules: HomebrewRulesSchema.optional(),
  campaign: z.strictObject({ id: UuidSchema, name: NameSchema }),
  players: z.record(UuidSchema, PlayerSchema),
  chat: z.array(ChatEntrySchema),
  maps: z.record(UuidSchema, MapSchema),
  activeMapId: UuidSchema.nullable(),
  tokens: z.record(UuidSchema, TokenSchema),
  characters: z.record(UuidSchema, SessionCharacterSchema),
  /** Estoque e membros públicos da mesa; somente o mestre altera. */
  groups: z.record(UuidSchema, PartyGroupSchema).optional(),
  vehicles: z.record(UuidSchema, VehicleRecordSchema).optional(),
  /** Registro público da mesa, com relações recíprocas. */
  factions: z.record(UuidSchema, FactionRecordSchema).optional(),
  /** Bastiões públicos da mesa, com um registro por proprietário. */
  bastions: z.record(UuidSchema, BastionRecordSchema).optional(),
  bastionCatalog: z.record(UuidSchema, BastionTemplateSchema).optional(),
  sheetPreferences: z.record(UuidSchema, SyncedSheetPreferenceRecordSchema).optional(),
  /** Registro e saque do mestre; não compartilhado automaticamente. */
  encounters: z.record(UuidSchema, SavedEncounterSchema).optional(),
  /** Último pedido da sessão. Cada jogador recebe apenas a própria pendência. */
  rollRequest: RollRequestSchema.optional(),
  /** Danos propostos por ataques, para o mestre aplicar (estado da sessão: não é gravado na campanha). */
  proposals: z.record(UuidSchema, DamageProposalSchema),
  /** Falhas à espera da Resistência Lendária (nota 0069). Só o mestre vê; não são gravadas. */
  pendingSaves: z.record(UuidSchema, PendingSaveSchema).default({}),
  /** Ataques que esperam o dado de inspiração (nota 0079); públicos, contra tokens visíveis. */
  pendingAttacks: z.record(UuidSchema, PendingAttackSchema).default({}),
  /** Salvaguardas de personagens que esperam o dado de inspiração (nota 0080); públicas, de tokens visíveis. */
  pendingInspirations: z.record(UuidSchema, PendingInspirationSchema).default({}),
  /** Personagens a 0 PV que podem usar algo para isso (nota 0089); todos veem, não são gravados. */
  pendingZeroHp: z.record(UuidSchema, PendingZeroHpSchema).default({}),
  /** Gabaritos de área no mapa (nota 0099). Só áreas duradouras de magias são gravadas (nota 0252). */
  templates: z.record(UuidSchema, AreaTemplateSchema).default({}),
  /** Alvos marcados por cada jogador (playerId → tokenIds; nota 0122). Estado da sessão; não é gravado. */
  targets: z.record(UuidSchema, z.array(UuidSchema).max(500)).default({}),
  /** Combate em andamento, ou `null`. */
  combat: CombatSchema.nullable(),
  /** Descanso em andamento, ou `null` (nota 0050). */
  rest: SessionRestSchema.nullable(),
  /** Viagem em andamento, ou `null` (nota 0134). */
  travel: SessionTravelSchema.nullable().default(null),
});
export type SessionState = z.infer<typeof SessionStateSchema>;
