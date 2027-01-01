import { EquipmentGrantSchema, EquipmentChoiceLockSchema, HomebrewRulesSchema } from 'rules-engine/schemas';
import { ActiveStudioPackageSchema } from './studio-packages';
import { InterceptionElementSchema, AbilitySchema, AreaSchema, BaseScoresSchema, CharacterSchema, CreatureSchema, ConditionSchema, DamageTypeSchema, DiceSchema, EffectSchema, IdSchema, RandomTableSchema, MetamagicOptionSchema, SizeSchema, CraftChoiceSchema, ItemIdentificationSchema, ItemAppearanceSchema, ToolProficiencyOverrideSchema, TravelModeChoiceSchema, TravelSetupSchema, WeaponMasterySchema } from 'rules-engine/schemas';
import { MAX_TRAVEL_HOURS } from 'rules-engine/travel';
import { z } from 'zod';
import { EffectUseSchema, MapEffectDataSchema } from '../map-effect';
import { MonsterEnvironmentListSchema, RollTableImportSchema } from '../roll-tables';
import { StudioReferenceIntentDataSchema } from './studio-references';
import { AttackUseSchema, ChatTextSchema, ChosenRiderSchema, CreatureTargetSchema, DeathSavesSchema, NpcLoyaltySchema, HitDieSchema, NpcHitDieSchema, NpcHitDiceSpentSchema, SpellSlotRefSchema, InstanceIdSchema, TurnEdgeSchema, LabelSchema, MAX_EXHAUSTION_LEVEL, RollAgainstSchema, TableConditionSchema, ManualSheetRollTargetSchema, SheetRollTargetSchema, NpcRollTargetSchema, MapCellPxSchema, MapCellsSchema, MapGridOffsetPxSchema, NameSchema, PointSchema, Sha256Schema, TokenElevationSchema, TokenLookSchema, TokenMiniatureSchema, TokenRotationSchema, UuidSchema } from './common';
import { MAX_ADJUSTMENT_EFFECTS, MAX_COINS, MAX_COMBATANTS, MAX_FOG_PAINT_CELLS, MAX_FORMULA_DICE, MAX_FORMULA_LENGTH, MAX_HIT_POINTS, MAX_ITEM_QUANTITY, MAX_MAP_WALLS, MAX_MULTIATTACK_STEPS, MAX_PARTY_TRANSFER_TOKENS, MAX_PROP_LIGHT_OVERRIDES, MAX_ROUTE_WAYPOINTS, MAX_SAVE_TARGETS, MAX_SERVICE_UNITS, MAX_SPELL_OPTIONS, MAX_SPELL_PARTS, MAX_SUMMONED } from './constants';
import { MapLayerSchema, NewWallSegmentSchema, WallCoordSchema, WallKindSchema } from '../collision';
import { AmbientLightSchema, HexColorSchema, LightAttachmentSchema, LightOffsetSchema, LightRadiusFeetSchema, LightTintPercentSchema, MapEnvironmentSchema, NewMapLightSourceSchema, PropLightIdSchema, PropLightSettingsSchema, TimeOfDaySchema } from '../lighting';
import { FogCellSchema, FogModeSchema, VisionFeetSchema } from './fog';
import { DraftItemDefinitionSchema, ItemDefinitionPatchSchema, PublishedItemMetadataPatchSchema } from './item-definitions';
import { StyledChatDiceFormulaSchema, CustomDiceTermSchema, CustomDieDenominationSchema } from './custom-dice';
import { InlineRollRequestSchema } from './inline-rolls';
import { ContentPayloadSchema, EditableContentPayloadSchema, StoredEditableContentPayloadSchema, ContentKindSchema, HOMEBREW_ID_PREFIX, MAX_CONTENT_ENTRIES, MAX_CONTENT_TOTAL_SIZE } from './content';
import { DiceStyleRoleSchema, DiceStyleScopeSchema, DiceStyleSchema, DiceRollRoleSchema, InteractiveDicePolicySchema, InteractiveDicePreferenceSchema, SharedDiceAccessSchema, SharedDiceGroupDataSchema, SharedDieEffectSchema, SharedDieFinishSchema, SharedDieFlickSchema, SharedDieIdentitySchema, SharedDiePointSchema, SharedDieSidesSchema, WorldDiceAliasSchema, WorldDieDesignSchema, MAX_SHARED_THROW_DICE } from './shared-dice';
import { SheetFolderSchema, SheetPlayersSchema, EncounterRequestSchema, MAX_TREASURE_ITEMS, TreasureCoinsSchema, TreasureItemSchema, TreasureRequestSchema, PinContentSchema, RollRequestTargetSchema, CombatOptionsSchema, WizardPreparationIdsSchema, EncounterDetailsSchema, EncounterBlueprintSchema, EncounterCombatEventSchema, EncounterPlanDraftSchema, SyncedSheetPreferencesSchema, BiographyEditsSchema, JournalDraftSchema, JournalOrderSchema, GroupDetailsSchema, VehicleDetailsSchema, FactionDetailsSchema, FactionRelationSchema, BastionFacilityDetailsSchema, BastionOrderSchema, BastionTurnResultSchema, BastionTemplateDetailsSchema, MAX_BASTION_FACILITIES, InitiativeSchema, SelectableVisionModeSchema, ToggleableVisionStatusSchema, VisibilitySchema } from './state';

/** Catálogo de `Intent` (docs/network-protocol.md, seção 3). */

/** Quantidade de dados de uma fórmula (`2d6+1d4+3` → 3). */
export function countDice(formula: string): number {
  let count = 0;
  for (const [, n] of formula.matchAll(/(\d+)d\d+/g)) count += Number(n);
  return count;
}

/** Fórmula de `dice.roll`: formato de dados do motor, com limites para o Host não travar. */
export const FormulaSchema = DiceSchema.max(MAX_FORMULA_LENGTH).refine((f) => countDice(f) <= MAX_FORMULA_DICE, {
  message: `no máximo ${MAX_FORMULA_DICE} dados`,
});

const QuantitySchema = z.int().min(1).max(MAX_ITEM_QUANTITY);

const SpellEffectDataSchema = z.strictObject({
  /** O `spell_cast` com a magia estruturada. */
  entryId: UuidSchema,
  /** Índice da parte em `effect.parts`. */
  part: z.int().min(0).max(MAX_SPELL_PARTS - 1),
  /** Ataque e dano direto: um alvo por ataque ou projétil (pode repetir). Salvaguarda: alvos distintos. */
  targetTokenIds: z.array(UuidSchema).min(1).max(MAX_SAVE_TARGETS),
  /** Destino em unidades de mundo, somente para uma parte teleport. */
  destination: PointSchema.optional(),
  /** Tipo escolhido, quando a parte deixa a escolha para quem conjura (Chromatic Orb). */
  damageType: DamageTypeSchema.optional(),
  /** Condição escolhida, quando a salvaguarda deixa a escolha (Blindness/Deafness). */
  condition: TableConditionSchema.optional(),
  /** Opção escolhida de uma parte `buff` (Protection from Energy: o tipo de dano), pelo índice. */
  option: z.int().min(0).max(MAX_SPELL_OPTIONS - 1).optional(),
  /** Arma empunhada do alvo, quando a magia age numa arma (Magic Weapon). */
  weaponId: InstanceIdSchema.optional(),
  /** Ataque: Vantagem ou Desvantagem de quem ataca. Salvaguarda: dos alvos (Charm Person contra quem está lutando). */
  advantage: z.boolean().optional(),
  disadvantage: z.boolean().optional(),
  /** O gabarito de onde vieram os alvos (nota 0099): sai depois, se a magia é instantânea. */
  templateId: UuidSchema.optional(),
  /** Salvaguarda com o Careful Spell (nota 0109): os alvos que passam sozinhos, sem dano. */
  careful: z.array(UuidSchema).min(1).max(MAX_SAVE_TARGETS).optional(),
  /** Sculpt Spells (nota 0114): os alvos que passam sozinhos, até 1 + o círculo da magia. */
  sculpt: z.array(UuidSchema).min(1).max(MAX_SAVE_TARGETS).optional(),
  /** Salvaguarda com o Heightened Spell: o alvo com Desvantagem. */
  heightened: UuidSchema.optional(),
  /** Cura dividida (Mass Heal; nota 0140): os PV de cada alvo, na ordem de `targetTokenIds`. */
  amounts: z.array(z.int().min(0).max(MAX_HIT_POINTS)).min(1).max(MAX_SAVE_TARGETS).optional(),
});
const CastEffectsSchema = z.array(SpellEffectDataSchema.omit({ entryId: true, templateId: true })).min(1).max(MAX_SPELL_PARTS)
  .refine(parts => new Set(parts.map(part => part.part)).size === parts.length, { message: 'parte repetida' });

/** Tokens que entram no combate, e os surpresos entre eles (Desvantagem na iniciativa). */
const CombatJoinSchema = z
  .strictObject({
    tokenIds: z
      .array(UuidSchema)
      .min(1)
      .max(MAX_COMBATANTS)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'token repetido' }),
    surprisedTokenIds: z.array(UuidSchema).max(MAX_COMBATANTS).optional(),
  })
  .refine((d) => (d.surprisedTokenIds ?? []).every((id) => d.tokenIds.includes(id)), { message: 'surpreso fora da lista de tokens' });
const CombatPrepareSchema = CombatJoinSchema.safeExtend({
  preRoll: z.boolean().optional(),
  hiddenTokenIds: z.array(UuidSchema).max(MAX_COMBATANTS).optional(),
  events: z.array(EncounterCombatEventSchema).max(MAX_COMBATANTS).optional(),
}).refine(d => d.tokenIds.length + (d.events?.length ?? 0) <= MAX_COMBATANTS &&
  new Set(d.hiddenTokenIds ?? []).size === (d.hiddenTokenIds?.length ?? 0) &&
  (d.hiddenTokenIds ?? []).every(id => d.tokenIds.includes(id)), 'Combatentes demais ou ocultos fora da lista');
export const EncounterRecipientsSchema = z.array(UuidSchema).min(1).max(MAX_COMBATANTS)
  .refine(ids => new Set(ids).size === ids.length, 'destinatário repetido');
const CoinsSchema = z.int().min(0).max(MAX_COINS);

const NpcTransferPeerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('character'), characterId: UuidSchema }),
  z.strictObject({ kind: z.literal('npc'), tokenId: UuidSchema, expectedRevision: z.int().nonnegative() }),
]);
const NpcInventoryActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('scroll.approve'), instanceId: InstanceIdSchema, permission: z.strictObject({ ability: AbilitySchema, maxLevel: z.int().min(0).max(9) }).nullable() }),
  z.strictObject({ kind: z.literal('scroll.read'), instanceId: InstanceIdSchema }),
  z.strictObject({ kind: z.literal('item.cast'), instanceId: InstanceIdSchema, spellId: IdSchema, charges: z.int().nonnegative().max(1000) }),
  z.strictObject({ kind: z.literal('item.charges'), instanceId: InstanceIdSchema, change: z.enum(['spend', 'restore']), amount: z.int().positive().max(1000) }),
  z.strictObject({ kind: z.literal('armor.select'), loadout: z.strictObject({ armorId: InstanceIdSchema.nullable(), shieldId: InstanceIdSchema.nullable(), armorTrained: z.boolean().optional(), shieldTrained: z.boolean().optional() }).nullable() }),
  z.strictObject({ kind: z.literal('weapon.proficiency'), instanceId: InstanceIdSchema, proficient: z.boolean() }),
  z.strictObject({ kind: z.literal('weapon.attack'), instanceId: InstanceIdSchema, targetTokenId: UuidSchema, twoHanded: z.boolean(), mode: z.enum(['melee', 'ranged']).optional(), advantage: z.boolean().optional(), disadvantage: z.boolean().optional(), visibility: VisibilitySchema }),
  z.strictObject({ kind: z.literal('activity.use'), instanceId: InstanceIdSchema, activityId: IdSchema, self: z.boolean(), targetTokenIds: z.array(UuidSchema).max(MAX_SAVE_TARGETS), charges: z.int().min(1).max(10).optional() }),
  z.strictObject({ kind: z.literal('activity.uses'), instanceId: InstanceIdSchema, activityId: IdSchema, expectedAvailable: z.int().min(0).max(1000), available: z.int().min(0).max(1000) }),
  z.strictObject({ kind: z.literal('use.heal'), instanceId: InstanceIdSchema, potionAction: z.enum(['bonus', 'action']).optional() }),
  z.strictObject({ kind: z.literal('use.restore'), instanceId: InstanceIdSchema }),
  z.strictObject({ kind: z.literal('save.approve'), instanceId: InstanceIdSchema, approved: z.boolean() }),
  z.strictObject({ kind: z.literal('passive.approve'), instanceId: InstanceIdSchema, approved: z.boolean() }),
  z.strictObject({ kind: z.literal('defense.approve'), instanceId: InstanceIdSchema, approved: z.boolean() }),
  z.strictObject({ kind: z.literal('actor.transfer'), peer: NpcTransferPeerSchema, direction: z.enum(['deposit', 'withdraw']), instanceId: InstanceIdSchema, quantity: QuantitySchema, expectedQuantity: QuantitySchema }),
  z.strictObject({ kind: z.literal('actor.coins'), peer: NpcTransferPeerSchema, direction: z.enum(['deposit', 'withdraw']), coin: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']), quantity: z.int().positive().max(MAX_COINS), expectedQuantity: CoinsSchema }),
  z.strictObject({ kind: z.literal('add'), itemId: IdSchema, baseItemId: IdSchema.optional(), variantId: IdSchema.optional(), spellId: IdSchema.optional(), quantity: QuantitySchema }),
  z.strictObject({ kind: z.literal('remove'), instanceId: InstanceIdSchema }),
  z.strictObject({ kind: z.literal('update'), instanceId: InstanceIdSchema, quantity: QuantitySchema, equipped: z.boolean(), attuned: z.boolean() }),
  z.strictObject({ kind: z.literal('currency'), currency: z.strictObject({ cp: CoinsSchema, sp: CoinsSchema, ep: CoinsSchema, gp: CoinsSchema, pp: CoinsSchema }) }),
  z.strictObject({ kind: z.literal('container.open'), instanceId: InstanceIdSchema }),
  z.strictObject({ kind: z.literal('container.close'), containerId: InstanceIdSchema }),
  z.strictObject({ kind: z.literal('container.move'), containerId: InstanceIdSchema, destinationId: InstanceIdSchema.nullable() }),
  z.strictObject({ kind: z.literal('container.transfer'), instanceId: InstanceIdSchema, sourceId: InstanceIdSchema.nullable(), destinationId: InstanceIdSchema.nullable(), quantity: QuantitySchema, expectedQuantity: QuantitySchema }),
  z.strictObject({ kind: z.literal('container.coins'), sourceId: InstanceIdSchema.nullable(), destinationId: InstanceIdSchema.nullable(), coin: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']), quantity: z.int().positive().max(MAX_COINS), expectedQuantity: CoinsSchema }),
]);

export const MapPingDataSchema = z.strictObject({ mapId: UuidSchema, point: PointSchema });

const CharacterWeaponSourceSchema = z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema });
const HitDieSpendSchema = z.strictObject({ characterId: UuidSchema, die: HitDieSchema });

const SheetWeaponDamageSchema = z.strictObject({
  characterId: UuidSchema,
  instanceId: InstanceIdSchema,
  critical: z.boolean().optional(),
  versatile: z.boolean().optional(),
  visibility: VisibilitySchema,
});

const CharacterWeaponAttackSchema = z.strictObject({
  attacker: CharacterWeaponSourceSchema,
  targetTokenId: UuidSchema,
  advantage: z.boolean().optional(),
  disadvantage: z.boolean().optional(),
  visibility: VisibilitySchema,
  riders: z.array(ChosenRiderSchema).max(10).optional(),
  /** Ação Attack, ataque extra de arma Light ou outro ataque. */
  use: AttackUseSchema.optional(),
  /** Tipo alternativo admitido pela arma, e maestria substituta (Tactical Master). */
  damageType: DamageTypeSchema.optional(),
  mastery: WeaponMasterySchema.optional(),
});

export const InventoryIdentificationHolderSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('character'), id: UuidSchema }),
  z.strictObject({ kind: z.literal('npc'), id: UuidSchema, revision: z.int().positive() }),
  z.strictObject({ kind: z.literal('group'), id: UuidSchema, revision: z.int().positive() }),
  z.strictObject({ kind: z.literal('vehicle'), id: UuidSchema, revision: z.int().positive() }),
  z.strictObject({ kind: z.literal('encounter'), id: UuidSchema, revision: z.int().positive() }),
]);
export type InventoryIdentificationHolder = z.infer<typeof InventoryIdentificationHolderSchema>;

export const IntentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('inventory.appearance'), data: z.strictObject({
    holder: InventoryIdentificationHolderSchema, instanceId: InstanceIdSchema,
    appearance: ItemAppearanceSchema.nullable(), expectedAppearance: ItemAppearanceSchema.nullable(),
  }) }),
  z.strictObject({ kind: z.literal('inventory.identification'), data: z.strictObject({
    holder: InventoryIdentificationHolderSchema, instanceId: InstanceIdSchema,
    identification: ItemIdentificationSchema, expectedIdentification: ItemIdentificationSchema.nullable(),
  }) }),
  z.strictObject({ kind: z.literal('item_definition.revise'), data: z.strictObject({ publishedId: UuidSchema, expectedRevision: z.int().positive(), patch: PublishedItemMetadataPatchSchema }) }),
  z.strictObject({ kind: z.literal('item_definition.fork'), data: z.strictObject({ publishedId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('item_definition.create'), data: z.strictObject({ definition: DraftItemDefinitionSchema }) }),
  z.strictObject({ kind: z.literal('item_definition.patch'), data: z.strictObject({ draftId: UuidSchema, expectedRevision: z.int().positive(), patch: ItemDefinitionPatchSchema }) }),
  z.strictObject({ kind: z.literal('item_definition.replace'), data: z.strictObject({ draftId: UuidSchema, expectedRevision: z.int().positive(), definition: DraftItemDefinitionSchema }) }),
  z.strictObject({ kind: z.literal('item_definition.publish'), data: z.strictObject({ draftId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('item_definition.remove'), data: z.strictObject({ draftId: UuidSchema, expectedRevision: z.int().positive() }) }),
  // Catálogo de conteúdo de todos os tipos (nota 0232).
  z.strictObject({ kind: z.literal('content.create'), data: z.strictObject({ content: ContentPayloadSchema }) }),
  z.strictObject({ kind: z.literal('content.enable_package'), data: z.strictObject({ package: ActiveStudioPackageSchema, expectedRevision: Sha256Schema.optional(), migrationDigest: Sha256Schema.optional() }) }),
  z.strictObject({ kind: z.literal('content.disable_package'), data: z.strictObject({ revision: Sha256Schema }) }),
  z.strictObject({ kind: z.literal('content.import_batch'), data: z.strictObject({
    entries: z.array(ContentPayloadSchema).min(1).max(MAX_CONTENT_ENTRIES)
      .refine(entries => entries.reduce((sum, entry) => sum + JSON.stringify(entry.definition).length, 0) <= MAX_CONTENT_TOTAL_SIZE,
        'Pacote acima do limite de conteúdo homebrew'),
  }) }),
  z.strictObject({ kind: z.literal('content.override'), data: z.strictObject({ expected: StoredEditableContentPayloadSchema, content: EditableContentPayloadSchema, artwork: Sha256Schema.nullable().optional() }) }),
  z.strictObject({ kind: z.literal('content.clone'), data: z.strictObject({ kind: ContentKindSchema, sourceId: z.string().min(1).max(200), id: z.string().min(1).max(200).startsWith(HOMEBREW_ID_PREFIX) }) }),
  z.strictObject({ kind: z.literal('content.update'), data: z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive(), content: EditableContentPayloadSchema, artwork: Sha256Schema.nullable().optional() }) }),
  z.strictObject({ kind: z.literal('content.publish'), data: z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('content.publish_batch'), data: z.strictObject({
    entries: z.array(z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive() })).min(1).max(MAX_CONTENT_ENTRIES),
  }) }),
  z.strictObject({ kind: z.literal('monster.edit_variant'), data: z.strictObject({
    tokenId: UuidSchema, expectedMonsterId: z.string().min(1), expectedRevision: z.int().positive().nullable(),
    definition: CreatureSchema,
  }) }),
  z.strictObject({ kind: z.literal('content.remove'), data: z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('map_effect.create'), data: MapEffectDataSchema }),
  z.strictObject({ kind: z.literal('map_effect.update'), data: MapEffectDataSchema.extend({ id: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('map_effect.remove'), data: z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive() }) }),
  /** Liga uma magia ou arma a um efeito; `null` volta ao automático. */
  z.strictObject({ kind: z.literal('map_effect.use'), data: EffectUseSchema.extend({ effectId: UuidSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('effect_sound.add'), data: z.strictObject({ sha256: Sha256Schema, name: NameSchema }) }),
  z.strictObject({ kind: z.literal('effect_sound.remove'), data: z.strictObject({ sha256: Sha256Schema }) }),
  z.strictObject({ kind: z.literal('roll_table.create'), data: z.strictObject({ table: RandomTableSchema }) }),
  z.strictObject({ kind: z.literal('roll_table.update'), data: z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive(), table: RandomTableSchema }) }),
  z.strictObject({ kind: z.literal('roll_table.remove'), data: z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive() }) }),
  /** Entram todas ou nenhuma, com ids novos; um nome repetido ganha "(2)". */
  z.strictObject({ kind: z.literal('roll_table.import'), data: z.strictObject({ tables: RollTableImportSchema }) }),
  z.strictObject({ kind: z.literal('roll_table.roll'), data: z.strictObject({ id: UuidSchema, visibility: VisibilitySchema }) }),
  z.strictObject({ kind: z.literal('session.resync'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('studio.reference'), data: StudioReferenceIntentDataSchema }),
  z.strictObject({ kind: z.literal('chat.clear'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('chat.message'), data: z.strictObject({ text: ChatTextSchema }) }),
  z.strictObject({ kind: z.literal('dice.actor_style'), data: z.strictObject({
    target: z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema })]),
    scope: DiceStyleScopeSchema, style: DiceStyleSchema.nullable(),
  }) }),
  z.strictObject({ kind: z.literal('dice.actor_finish'), data: z.strictObject({
    target: z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema })]),
    finish: SharedDieFinishSchema.nullable(),
  }) }),
  z.strictObject({ kind: z.literal('dice.term_save'), data: CustomDiceTermSchema }),
  z.strictObject({ kind: z.literal('dice.term_remove'), data: z.strictObject({ denomination: CustomDieDenominationSchema }) }),
  z.strictObject({ kind: z.literal('dice.player_finish'), data: z.strictObject({ finish: SharedDieFinishSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('dice.roll_effect'), data: z.strictObject({ role: DiceRollRoleSchema, effect: SharedDieEffectSchema }) }),
  z.strictObject({ kind: z.literal('dice.world_design_save'), data: WorldDieDesignSchema }),
  z.strictObject({ kind: z.literal('dice.world_design_remove'), data: z.strictObject({ alias: WorldDiceAliasSchema }) }),
  z.strictObject({ kind: z.literal('dice.role_style'), data: z.strictObject({
    role: DiceStyleRoleSchema, scope: DiceStyleScopeSchema, style: DiceStyleSchema.nullable(),
  }) }),
  z.strictObject({ kind: z.literal('dice.roll_finish'), data: z.strictObject({ role: DiceRollRoleSchema, finish: SharedDieFinishSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('dice.tray_effect'), data: z.strictObject({ effect: SharedDieEffectSchema }) }),
  z.strictObject({ kind: z.literal('dice.tray_finish'), data: z.strictObject({ finish: SharedDieFinishSchema }) }),
  z.strictObject({ kind: z.literal('dice.interactive_policy'), data: z.strictObject({ policy: InteractiveDicePolicySchema }) }),
  z.strictObject({ kind: z.literal('dice.tray_access'), data: z.strictObject({ access: SharedDiceAccessSchema }) }),
  z.strictObject({ kind: z.literal('dice.place'), data: z.strictObject({ sides: SharedDieSidesSchema, finish: SharedDieFinishSchema.optional(), effect: SharedDieEffectSchema.optional() }) }),
  z.strictObject({ kind: z.literal('dice.restyle'), data: SharedDieIdentitySchema.extend({ finish: SharedDieFinishSchema }) }),
  z.strictObject({ kind: z.literal('dice.effect'), data: SharedDieIdentitySchema.extend({ effect: SharedDieEffectSchema }) }),
  z.strictObject({ kind: z.literal('dice.move'), data: SharedDieIdentitySchema.extend({ position: SharedDiePointSchema }) }),
  z.strictObject({ kind: z.literal('dice.remove'), data: SharedDieIdentitySchema }),
  z.strictObject({ kind: z.literal('dice.throw_group'), data: SharedDiceGroupDataSchema }),
  z.strictObject({ kind: z.literal('dice.tray_roll_start'), data: z.strictObject({ formula: StyledChatDiceFormulaSchema, label: LabelSchema.optional(), interactive: InteractiveDicePreferenceSchema.optional() }) }),
  z.strictObject({ kind: z.literal('dice.tray_roll_throw'), data: z.strictObject({
    id: UuidSchema, slot: z.int().min(0).max(MAX_SHARED_THROW_DICE - 1), flick: SharedDieFlickSchema.optional(),
    allRemaining: z.literal(true).optional(),
  }) }),
  z.strictObject({ kind: z.literal('dice.tray_roll_parked'), data: SharedDiceGroupDataSchema.extend({
    id: UuidSchema, dice: z.array(SharedDieIdentitySchema).min(1).max(MAX_SHARED_THROW_DICE)
      .refine(dice => new Set(dice.map(die => die.id)).size === dice.length),
  }) }),
  z.strictObject({ kind: z.literal('dice.tray_roll_finish'), data: z.strictObject({ id: UuidSchema }) }),
  z.strictObject({ kind: z.literal('dice.throw'), data: SharedDieIdentitySchema.extend({ flick: SharedDieFlickSchema.optional() }) }),
  z.strictObject({ kind: z.literal('dice.inline_roll'), data: InlineRollRequestSchema }),
  z.strictObject({ kind: z.literal('dice.npc_spell_inline_roll'), data: z.strictObject({ tokenId: UuidSchema, spellId: IdSchema, actionId: IdSchema.optional(), marker: z.string().min(1).max(240) }) }),
  z.strictObject({
    kind: z.literal('dice.roll'),
    data: z.strictObject({ formula: StyledChatDiceFormulaSchema, label: LabelSchema.optional(), visibility: VisibilitySchema, interactive: InteractiveDicePreferenceSchema.optional() }),
  }),
  z.strictObject({
    kind: z.literal('token.move'),
    data: z.strictObject({
      tokenId: UuidSchema,
      to: PointSchema,
      mode: z.enum(['drag', 'walk']).optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.route'),
    data: z.strictObject({
      tokenId: UuidSchema,
      mapId: UuidSchema,
      from: PointSchema,
      waypoints: z.array(PointSchema).min(1).max(MAX_ROUTE_WAYPOINTS),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.update'),
    data: z
      .strictObject({
        tokenId: UuidSchema,
        rotation: TokenRotationSchema.optional(),
        elevation: TokenElevationSchema.optional(),
        elevationMode: z.enum(['fly', 'climb']).optional(),
        image: Sha256Schema.nullable().optional(),
        expectedImage: Sha256Schema.nullable().optional(),
        npcPortrait: Sha256Schema.nullable().optional(),
        expectedNpcPortrait: Sha256Schema.nullable().optional(),
        /** `null` volta à aparência padrão. */
        look: TokenLookSchema.nullable().optional(),
        /** `null` volta à peça padrão. */
        miniature: TokenMiniatureSchema.nullable().optional(),
      })
      .refine((d) => d.look !== undefined || d.miniature !== undefined || d.rotation !== undefined || d.elevation !== undefined || d.image !== undefined || d.npcPortrait !== undefined, { message: 'nada para alterar' })
      .refine((d) => (d.image === undefined) === (d.expectedImage === undefined), { message: 'a imagem exige o retrato anterior' })
      .refine((d) => (d.npcPortrait === undefined) === (d.expectedNpcPortrait === undefined), { message: 'o retrato exige o valor anterior' })
      .refine((d) => d.elevationMode === undefined || d.elevation !== undefined, { message: 'o modo exige elevação' }),
  }),
  z.strictObject({
    kind: z.literal('token.target'),
    data: z.strictObject({
      tokenIds: z
        .array(UuidSchema)
        .max(500)
        .refine((ids) => new Set(ids).size === ids.length, { message: 'token repetido' }),
    }),
  }),
  z.strictObject({
    kind: z.literal('map.create'),
    data: z.strictObject({
      name: NameSchema,
      width: MapCellsSchema,
      height: MapCellsSchema,
      background: Sha256Schema.optional(),
      cellPx: MapCellPxSchema.optional(),
      gridOffsetX: MapGridOffsetPxSchema.optional(),
      gridOffsetY: MapGridOffsetPxSchema.optional(),
      scene3d: Sha256Schema.optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('map.update'),
    data: z
      .strictObject({
        mapId: UuidSchema,
        name: NameSchema.optional(),
        width: MapCellsSchema.optional(),
        height: MapCellsSchema.optional(),
        background: Sha256Schema.nullable().optional(),
        cellPx: MapCellPxSchema.nullable().optional(),
        gridOffsetX: MapGridOffsetPxSchema.optional(),
        gridOffsetY: MapGridOffsetPxSchema.optional(),
        scene3d: Sha256Schema.optional(),
      })
      .refine(
        (d) =>
          d.name !== undefined ||
          d.width !== undefined ||
          d.height !== undefined ||
          d.background !== undefined ||
          d.cellPx !== undefined ||
          d.gridOffsetX !== undefined ||
          d.gridOffsetY !== undefined ||
          d.scene3d !== undefined,
        { message: 'nada para alterar' },
      ),
  }),
  z.strictObject({ kind: z.literal('map.ping'), data: MapPingDataSchema }),
  z.strictObject({ kind: z.literal('pin.create'), data: z.strictObject({ mapId: UuidSchema, position: PointSchema, content: PinContentSchema }) }),
  z.strictObject({ kind: z.literal('pin.edit'), data: z.strictObject({ mapId: UuidSchema, pinId: UuidSchema, content: PinContentSchema }) }),
  z.strictObject({ kind: z.literal('pin.reveal'), data: z.strictObject({ mapId: UuidSchema, pinId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('pin.remove'), data: z.strictObject({ mapId: UuidSchema, pinId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('map.activate'), data: z.strictObject({ mapId: UuidSchema }) }),
  z.strictObject({
    kind: z.literal('map.transfer_party'),
    data: z.strictObject({
      fromMapId: UuidSchema,
      toMapId: UuidSchema,
      arrival: PointSchema,
      placements: z.array(z.strictObject({ tokenId: UuidSchema, position: PointSchema })).min(1).max(MAX_PARTY_TRANSFER_TOKENS),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.create'),
    data: z.strictObject({
      mapId: UuidSchema,
      name: NameSchema,
      position: PointSchema,
      size: SizeSchema,
      monsterId: z.string().min(1).optional(),
      image: Sha256Schema.optional(),
      ownerIds: z.array(UuidSchema).optional(),
      characterId: UuidSchema.optional(),
      /** PV máximos do token; sem isso, o de um monstro é a média do bloco de estatísticas. */
      hpMax: z.int().min(1).max(MAX_HIT_POINTS).optional(),
    }),
  }),
  z.strictObject({ kind: z.literal('token.remove'), data: z.strictObject({ tokenId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('sheet.access'), data: z.strictObject({
    type: z.enum(['character', 'npc', 'document']), id: UuidSchema, ownerId: UuidSchema,
    editorIds: SheetPlayersSchema, readerIds: SheetPlayersSchema, folder: SheetFolderSchema.nullable(), npcName: NameSchema.optional(),
  }) }),
  z.strictObject({ kind: z.literal('sheet.copy'), data: z.strictObject({ kind: z.enum(['creature', 'item', 'spell']), sourceId: IdSchema }) }),
  z.strictObject({ kind: z.literal('sheet.update'), data: z.strictObject({
    id: UuidSchema, revision: z.int().positive(), name: NameSchema, notes: z.string().max(10000),
  }) }),
  z.strictObject({ kind: z.literal('sheet.remove'), data: z.strictObject({ id: UuidSchema }) }),
  z.strictObject({ kind: z.literal('sheet.place'), data: z.strictObject({ id: UuidSchema, mapId: UuidSchema, position: PointSchema }) }),
  z.strictObject({ kind: z.literal('character.create'), data: z.strictObject({ name: NameSchema, ownerId: UuidSchema.optional() }) }),
  z.strictObject({
    kind: z.literal('character.update'),
    data: z
      .strictObject({
        characterId: UuidSchema,
        name: NameSchema.optional(),
        baseScores: BaseScoresSchema.optional(),
        steps: CharacterSchema.shape.steps.optional(),
        portrait: Sha256Schema.nullable().optional(),
      })
      .refine((d) => d.name !== undefined || d.baseScores !== undefined || d.steps !== undefined || d.portrait !== undefined, { message: 'nada para alterar' }),
  }),
  z.strictObject({ kind: z.literal('character.equipment_claim'), data: z.strictObject({ characterId: UuidSchema, key: z.string().min(1).max(500), expected: EquipmentGrantSchema, choices: z.array(EquipmentChoiceLockSchema).max(20) }) }),
  z.strictObject({ kind: z.literal('spell.prepare_wizard'), data: z.strictObject({ characterId: UuidSchema, expectedRevision: z.int().nonnegative(), spellIds: WizardPreparationIdsSchema }) }),
  z.strictObject({ kind: z.literal('spell.prepare_druid'), data: z.strictObject({ characterId: UuidSchema, expectedRevision: z.int().nonnegative(), spellIds: WizardPreparationIdsSchema }) }),
  z.strictObject({ kind: z.literal('character.biography'), data: z.strictObject({ characterId: UuidSchema, edits: BiographyEditsSchema }) }),
  z.strictObject({ kind: z.literal('npc.biography'), data: z.strictObject({ tokenId: UuidSchema, edits: BiographyEditsSchema }) }),
  z.strictObject({ kind: z.literal('npc.public_biography'), data: z.strictObject({ tokenId: UuidSchema, expected: z.string().max(4000), value: z.string().max(4000) }) }),
  z.strictObject({ kind: z.literal('npc.inventory'), data: z.strictObject({ tokenId: UuidSchema, expectedRevision: z.int().nonnegative(), action: NpcInventoryActionSchema }) }),
  z.strictObject({ kind: z.literal('npc.journal.create'), data: z.strictObject({ tokenId: UuidSchema, entry: JournalDraftSchema }) }),
  z.strictObject({ kind: z.literal('npc.journal.update'), data: z.strictObject({ tokenId: UuidSchema, entryId: UuidSchema, expectedRevision: z.int().positive(), entry: JournalDraftSchema }) }),
  z.strictObject({ kind: z.literal('npc.journal.remove'), data: z.strictObject({ tokenId: UuidSchema, entryId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('npc.journal.reorder'), data: z.strictObject({ tokenId: UuidSchema, expectedOrder: JournalOrderSchema, order: JournalOrderSchema }) }),
  z.strictObject({ kind: z.literal('journal.create'), data: z.strictObject({ characterId: UuidSchema, entry: JournalDraftSchema }) }),
  z.strictObject({ kind: z.literal('journal.update'), data: z.strictObject({ characterId: UuidSchema, entryId: UuidSchema, expectedRevision: z.int().positive(), entry: JournalDraftSchema }) }),
  z.strictObject({ kind: z.literal('journal.remove'), data: z.strictObject({ characterId: UuidSchema, entryId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('character.roll_scores'), data: z.strictObject({ characterId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('character.remove'), data: z.strictObject({ characterId: UuidSchema }) }),
  z.strictObject({
    kind: z.literal('inventory.add'),
    data: z.strictObject({
      characterId: UuidSchema,
      itemId: IdSchema,
      baseItemId: IdSchema.optional(),
      variantId: IdSchema.optional(),
      identification: ItemIdentificationSchema.optional(),
      /** A magia, num pergaminho (nota 0076). */
      spellId: IdSchema.optional(),
      quantity: QuantitySchema.optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('container.open'),
    data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema }),
  }),
  z.strictObject({ kind: z.literal('container.close'), data: z.strictObject({ characterId: UuidSchema, containerId: InstanceIdSchema }) }),
  z.strictObject({ kind: z.literal('container.move'), data: z.strictObject({ characterId: UuidSchema, containerId: InstanceIdSchema, destinationId: InstanceIdSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('container.transfer'), data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, sourceId: InstanceIdSchema.nullable(), destinationId: InstanceIdSchema.nullable(), quantity: QuantitySchema, expectedQuantity: QuantitySchema }) }),
  z.strictObject({ kind: z.literal('container.coins'), data: z.strictObject({ characterId: UuidSchema, sourceId: InstanceIdSchema.nullable(), destinationId: InstanceIdSchema.nullable(), coin: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']), quantity: z.int().positive().max(MAX_COINS), expectedQuantity: z.int().min(0).max(MAX_COINS) }) }),
  z.strictObject({
    kind: z.literal('inventory.remove'),
    data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, quantity: QuantitySchema.optional() }),
  }),
  z.strictObject({
    kind: z.literal('inventory.update'),
    data: z
      .strictObject({
        characterId: UuidSchema,
        instanceId: InstanceIdSchema,
        equipped: z.boolean().optional(),
        attuned: z.boolean().optional(),
        quantity: QuantitySchema.optional(),
        identification: ItemIdentificationSchema.optional(),
        expectedIdentification: ItemIdentificationSchema.nullable().optional(),
        trainingOverride: z.boolean().nullable().optional(),
        expectedTrainingOverride: z.boolean().nullable().optional(),
        toolProficiencyOverride: ToolProficiencyOverrideSchema.nullable().optional(),
        expectedToolProficiencyOverride: ToolProficiencyOverrideSchema.nullable().optional(),
        /** Vincula a arma ao pacto (`true`, desfazendo o vínculo anterior) ou desfaz (nota 0104). */
        pact: z.boolean().optional(),
      })
      .refine((d) => d.equipped !== undefined || d.attuned !== undefined || d.quantity !== undefined || d.pact !== undefined || d.identification !== undefined || d.trainingOverride !== undefined || d.toolProficiencyOverride !== undefined, { message: 'nada para alterar' })
      .refine(d => (d.identification !== undefined) === (d.expectedIdentification !== undefined), { message: 'Informe a identificação anterior' })
      .refine(d => (d.trainingOverride !== undefined) === (d.expectedTrainingOverride !== undefined), { message: 'Informe o treinamento anterior' })
      .refine(d => (d.toolProficiencyOverride !== undefined) === (d.expectedToolProficiencyOverride !== undefined), { message: 'Informe a proficiência anterior' }),
  }),
  z.strictObject({
    kind: z.literal('feature.use'),
    data: z.strictObject({
      characterId: UuidSchema,
      featureId: IdSchema,
      /** Alvo; ausente, quem usa. */
      targetTokenId: UuidSchema.optional(),
      /** Vários alvos (características de área ou "à sua escolha"; nota 0082). */
      targetTokenIds: z.array(UuidSchema).min(1).max(MAX_SAVE_TARGETS).optional(),
      /** Tipo de dano escolhido, quando a característica deixa a escolha (Divine Spark). */
      damageType: DamageTypeSchema.optional(),
      /** O `attack_roll` que acertou, nas características usadas no acerto (Stunning Strike; nota 0083). */
      entryId: UuidSchema.optional(),
      /** Reserva (Lay On Hands): PV a curar e condições a terminar. */
      amount: z.int().min(0).max(1000).optional(),
      conditions: z.array(TableConditionSchema).max(15).optional(),
      /** Arma da característica (Sacred Weapon). */
      weaponId: InstanceIdSchema.optional(),
      /** O espaço de magia que paga o uso (Font of Inspiration; nota 0111). */
      slot: SpellSlotRefSchema.optional(),
      /** Os círculos dos espaços a recuperar, um por espaço (Arcane Recovery; nota 0111). */
      slots: z.array(z.int().min(1).max(9)).min(1).max(20).optional(),
      /** A cura de cada alvo de `targetTokenIds`, na ordem (Preserve Life; nota 0112). */
      amounts: z.array(z.int().min(0).max(1000)).min(1).max(MAX_SAVE_TARGETS).optional(),
    }),
  }),
  /** Dá ou tira a Inspiração Heroica (nota 0112). */
  z.strictObject({ kind: z.literal('heroic.set'), data: z.strictObject({ characterId: UuidSchema, value: z.boolean() }) }),
  z.strictObject({ kind: z.literal('banked_inspiration.configure'), data: z.strictObject({ enabled: z.boolean(), gmOnly: z.boolean() }) }),
  z.strictObject({ kind: z.literal('homebrew_rules.configure'), data: HomebrewRulesSchema }),
  z.strictObject({ kind: z.literal('banked_inspiration.source'), data: z.strictObject({ characterId: UuidSchema, resourceId: IdSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('banked_inspiration.change'), data: z.strictObject({ characterId: UuidSchema, resourceId: IdSchema, direction: z.enum(['spend', 'restore']), expectedAvailable: z.int().nonnegative() }) }),
  z.strictObject({ kind: z.literal('item.read'), data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema }) }),
  z.strictObject({
    kind: z.literal('item.cast'),
    data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, spellId: IdSchema, charges: z.int().min(0).max(50).optional() }),
  }),
  z.strictObject({
    kind: z.literal('item.charges'),
    data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, change: z.enum(['spend', 'restore']), amount: z.int().min(1).max(50) }),
  }),
  z.strictObject({ kind: z.literal('item.activityUses'), data: z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, activityId: IdSchema, expectedAvailable: z.int().min(0).max(1000), available: z.int().min(0).max(1000) }) }),
  z.strictObject({ kind: z.literal('items.dawn'), data: z.strictObject({}) }),
  z.strictObject({
    kind: z.literal('item.use'),
    data: z.strictObject({
      characterId: UuidSchema,
      instanceId: InstanceIdSchema,
      activityId: IdSchema.optional(),
      /** Quem usa também é alvo (beber a poção), com ou sem token no mapa. */
      self: z.boolean(),
      targetTokenIds: z.array(UuidSchema).max(MAX_SAVE_TARGETS),
      /** A opção à escolha (Potion of Resistance: o tipo). */
      option: z.int().min(0).max(MAX_SPELL_OPTIONS - 1).optional(),
      /** O gabarito de onde vieram os alvos (nota 0102): sai depois. */
      templateId: UuidSchema.optional(),
      /** A arma do alvo que recebe os efeitos (Oil of Sharpness; nota 0116). */
      weaponId: InstanceIdSchema.optional(),
      /** As cargas gastas, quando o uso deixa escolher (Ring of the Ram: 1 a 3; nota 0117). */
      charges: z.int().min(1).max(10).optional(),
      /** Modo de uso de poção de cura quando a regra homebrew bonus/ação completa está ativa (nota 0384). */
      potionAction: z.enum(['bonus', 'action']).optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('inventory.currency'),
    data: z.strictObject({
      characterId: UuidSchema,
      currency: z.strictObject({ cp: CoinsSchema, sp: CoinsSchema, ep: CoinsSchema, gp: CoinsSchema, pp: CoinsSchema }),
    }),
  }),
  /** Rolar uma bugiganga (nota 0131): o Host rola 1d100 na tabela Trinkets e põe o item no inventário. */
  z.strictObject({ kind: z.literal('trinket.roll'), data: z.strictObject({ characterId: UuidSchema }) }),
  /** Pagar um serviço do compêndio (nota 0130): o Host desconta as moedas, com troco. `quantity`: dias, milhas ou vezes. */
  z.strictObject({
    kind: z.literal('inventory.pay'),
    data: z.strictObject({ characterId: UuidSchema, itemId: IdSchema, quantity: z.int().min(1).max(MAX_SERVICE_UNITS) }),
  }),
  z.strictObject({
    kind: z.literal('adjustment.add'),
    data: z.strictObject({ characterId: UuidSchema, name: NameSchema, effects: z.array(EffectSchema).min(1).max(MAX_ADJUSTMENT_EFFECTS) }),
  }),
  z.strictObject({ kind: z.literal('monster.use'), data: z.strictObject({ tokenId: UuidSchema, featureId: IdSchema, change: z.enum(['spend', 'restore']) }) }),
  z.strictObject({ kind: z.literal('save.resolve'), data: z.strictObject({ pendingId: UuidSchema, useResistance: z.boolean() }) }),
  /** Repete agora uma salvaguarda da criatura (nota 0144): fora do combate, ou a que se repete com uma ação (o dono ou o mestre). */
  z.strictObject({ kind: z.literal('save.repeat'), data: z.strictObject({ target: z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema })]), repeatId: UuidSchema }) }),
  /**
   * Soma o dado de inspiração a uma rolagem da ficha (`d20_roll`, nota 0079):
   * o guardado ou, com `selfId`, o uso próprio (Peerless Skill).
   */
  z.strictObject({ kind: z.literal('inspiration.use'), data: z.strictObject({ characterId: UuidSchema, entryId: UuidSchema, selfId: IdSchema.optional() }) }),
  /** Descarta o dado guardado (o dono ou o mestre). */
  z.strictObject({ kind: z.literal('inspiration.discard'), data: z.strictObject({ characterId: UuidSchema }) }),
  /** Decide a salvaguarda que falhou e espera a inspiração (nota 0080): sem `inspiration`, aceita a falha. */
  z.strictObject({
    kind: z.literal('inspiration.save'),
    data: z.strictObject({ pendingId: UuidSchema, inspiration: z.strictObject({ selfId: IdSchema.optional() }).optional() }),
  }),
  /** Decide o ataque que errou e espera a inspiração: sem `inspiration`, aceita o erro. */
  z.strictObject({
    kind: z.literal('attack.resolve'),
    data: z.strictObject({ pendingId: UuidSchema, inspiration: z.strictObject({ selfId: IdSchema.optional() }).optional() }),
  }),
  /** Conjura uma magia do bloco (nota 0067); `actionId`: pela ação que a conjura (Frightful Presence; nota 0096). */
  /** `extraSpellIds`: as outras magias da mesma ação, na ação que conjura mais de uma (Hellfire Spellcasting; nota 0138). */
  z.strictObject({
    kind: z.literal('monster.cast'),
    data: z.strictObject({ tokenId: UuidSchema, spellId: IdSchema, actionId: IdSchema.optional(), extraSpellIds: z.array(IdSchema).min(1).max(2).optional(), effects: CastEffectsSchema.optional() }),
  }),
  z.strictObject({ kind: z.literal('monster.hp_reset'), data: z.strictObject({
    tokenId: UuidSchema, monsterId: IdSchema, mode: z.enum(['roll', 'average']),
    expectedHp: z.strictObject({ max: z.int().min(1).max(MAX_HIT_POINTS), damage: z.int().min(0).max(MAX_HIT_POINTS), temp: z.int().min(0).max(MAX_HIT_POINTS), tempMax: z.int().min(-MAX_HIT_POINTS).max(MAX_HIT_POINTS).optional() }),
  }) }),
  z.strictObject({ kind: z.literal('monster.hp_temp_max'), data: z.strictObject({ tokenId: UuidSchema, value: z.int().min(-MAX_HIT_POINTS).max(MAX_HIT_POINTS), expected: z.int().min(-MAX_HIT_POINTS).max(MAX_HIT_POINTS), expectedBase: z.int().min(1).max(MAX_HIT_POINTS) }) }),
  z.strictObject({ kind: z.literal('monster.death_saves'), data: z.strictObject({ tokenId: UuidSchema, enabled: z.boolean() }) }),
  z.strictObject({ kind: z.literal('monster.loyalty'), data: z.strictObject({ tokenId: UuidSchema, value: NpcLoyaltySchema.nullable(), expected: NpcLoyaltySchema.nullable() }) }),
  z.strictObject({ kind: z.literal('monster.death_roll'), data: z.strictObject({ tokenId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('monster.death_set'), data: z.strictObject({ tokenId: UuidSchema, successes: z.int().min(0).max(3), failures: z.int().min(0).max(3) }) }),
  z.strictObject({ kind: z.literal('monster.rest'), data: z.strictObject({
    tokenId: UuidSchema, kind: z.enum(['short', 'long', 'refresh']).optional(),
    hitDice: z.strictObject({ count: z.int().min(1).max(200), die: NpcHitDieSchema,
      expectedCount: z.int().min(1).max(200), expectedSpent: NpcHitDiceSpentSchema }).optional(),
  }).refine(data => !data.hitDice || data.kind === 'short', 'Dados de Vida exigem descanso curto') }),
  z.strictObject({ kind: z.literal('monster.lair'), data: z.strictObject({ tokenId: UuidSchema, lair: z.boolean() }) }),
  z.strictObject({ kind: z.literal('token.effect_remove'), data: z.strictObject({ tokenId: UuidSchema, effectId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('adjustment.set_enabled'), data: z.strictObject({
    characterId: UuidSchema, adjustmentId: UuidSchema, expectedEnabled: z.boolean(), enabled: z.boolean(),
  }) }),
  z.strictObject({ kind: z.literal('adjustment.update'), data: z.strictObject({
    characterId: UuidSchema, adjustmentId: UuidSchema,
    expected: z.strictObject({ name: NameSchema, effects: z.array(EffectSchema).min(1).max(MAX_ADJUSTMENT_EFFECTS), enabled: z.boolean() }),
    name: NameSchema, effects: z.array(EffectSchema).min(1).max(MAX_ADJUSTMENT_EFFECTS),
  }) }),
  z.strictObject({ kind: z.literal('adjustment.remove'), data: z.strictObject({ characterId: UuidSchema, adjustmentId: UuidSchema }) }),
  z.strictObject({
    kind: z.literal('roll.npc_d20'),
    data: z.strictObject({ tokenId: UuidSchema, target: NpcRollTargetSchema, advantage: z.boolean().optional(), disadvantage: z.boolean().optional(), visibility: VisibilitySchema }),
  }),
  z.strictObject({ kind: z.literal('roll.request'), data: z.strictObject({
    previousId: UuidSchema.nullable(),
    characterIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS),
    target: RollRequestTargetSchema,
    visibility: VisibilitySchema,
  }) }),
  z.strictObject({ kind: z.literal('roll.answer'), data: z.strictObject({ requestId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('roll.cancel'), data: z.strictObject({ requestId: UuidSchema }) }),
  z.strictObject({
    kind: z.literal('roll.d20'),
    data: z.strictObject({
      characterId: UuidSchema,
      target: SheetRollTargetSchema,
      /** Vantagem/Desvantagem declarada na hora; anula-se com a oposta, como qualquer outra. */
      advantage: z.boolean().optional(),
      disadvantage: z.boolean().optional(),
      visibility: VisibilitySchema,
    }),
  }),
  z.strictObject({ kind: z.literal('roll.manual_prepare'), data: z.strictObject({
    requestId: UuidSchema, characterId: UuidSchema, target: ManualSheetRollTargetSchema,
    advantage: z.boolean().optional(), disadvantage: z.boolean().optional(), visibility: VisibilitySchema,
  }) }),
  z.strictObject({ kind: z.literal('roll.manual_attack_prepare'), data: CharacterWeaponAttackSchema.extend({ requestId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('roll.manual_damage_prepare'), data: SheetWeaponDamageSchema.extend({ requestId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('roll.manual_hit_die_prepare'), data: HitDieSpendSchema.extend({ requestId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('roll.manual_throw'), data: z.strictObject({
    requestId: UuidSchema, flick: SharedDieFlickSchema.optional(),
  }) }),
  z.strictObject({ kind: z.literal('roll.manual_cancel'), data: z.strictObject({ requestId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('roll.damage'), data: SheetWeaponDamageSchema }),
  z.strictObject({
    kind: z.literal('attack.make'),
    data: z.strictObject({
      /** Arma equipada de um personagem, ou ação de ataque do monstro de um token. */
      ...CharacterWeaponAttackSchema.shape,
      attacker: z.union([
        CharacterWeaponSourceSchema,
        z.strictObject({ tokenId: UuidSchema, actionId: IdSchema }),
      ]),
    }),
  }),
  /** Multiattack de um monstro: os usos em ordem, cada um com a ação e os alvos (um no ataque). */
  z.strictObject({
    kind: z.literal('attack.multi'),
    data: z.strictObject({
      tokenId: UuidSchema,
      /** Ação lendária que encadeia outras (nota 0069); ausente, o Multiattack. */
      actionId: IdSchema.optional(),
      option: z.int().min(0).max(9),
      steps: z
        .array(
          z.strictObject({
            actionId: IdSchema,
            /** Vazio numa magia: os alvos são escolhidos no chat. */
            targetTokenIds: z.array(UuidSchema).max(MAX_SAVE_TARGETS),
            advantage: z.boolean().optional(),
            disadvantage: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(MAX_MULTIATTACK_STEPS),
      visibility: VisibilitySchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('save.force'),
    data: z.strictObject({
      /** Ação de salvaguarda do monstro de um token, ou um efeito informado (magia de personagem, armadilha). */
      source: z.union([
        z.strictObject({ tokenId: UuidSchema, actionId: IdSchema }),
        z.strictObject({
          custom: z.strictObject({
            name: LabelSchema,
            ability: AbilitySchema,
            dc: z.int().min(1).max(40),
            damage: z.array(z.strictObject({ dice: FormulaSchema, type: DamageTypeSchema })).max(5),
            onSuccess: z.enum(['half', 'none']),
            conditions: z.array(ConditionSchema).max(15).optional(),
          }),
        }),
      ]),
      targetTokenIds: z
        .array(UuidSchema)
        .min(1)
        .max(MAX_SAVE_TARGETS)
        .refine((ids) => new Set(ids).size === ids.length, { message: 'alvo repetido' }),
      /** O que a salvaguarda evita, para as Vantagens circunstanciais (sem isso, a primeira condição da falha). */
      against: RollAgainstSchema.optional(),
      visibility: VisibilitySchema,
      /** O gabarito de onde vieram os alvos (nota 0099): sai depois, se não dura. */
      templateId: UuidSchema.optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('mastery.use'),
    data: z.strictObject({
      /** O `attack_roll` cuja maestria será usada. */
      entryId: UuidSchema,
      /** Cleave: o segundo alvo. */
      targetTokenId: UuidSchema.optional(),
      advantage: z.boolean().optional(),
      disadvantage: z.boolean().optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('condition.add'),
    data: z.strictObject({
      target: CreatureTargetSchema,
      condition: TableConditionSchema,
      /** Duração: até o início ou o fim do próximo turno do combatente (só com combate). */
      until: z.strictObject({ at: TurnEdgeSchema, tokenId: UuidSchema }).optional(),
    }),
  }),
  z.strictObject({ kind: z.literal('condition.remove'), data: z.strictObject({ target: CreatureTargetSchema, condition: TableConditionSchema }) }),
  z.strictObject({ kind: z.literal('exhaustion.set'), data: z.strictObject({ target: CreatureTargetSchema, level: z.int().min(0).max(MAX_EXHAUSTION_LEVEL) }) }),
  z.strictObject({
    kind: z.literal('spell.cast'),
    data: z.strictObject({
      characterId: UuidSchema,
      spellId: IdSchema,
      using: z.union([z.strictObject({ slot: SpellSlotRefSchema }), z.literal('free'), z.literal('ritual')]),
      classId: IdSchema.optional(),
      /** Partes iniciais configuradas antes de conjurar, resolvidas na mesma mudança. */
      effects: CastEffectsSchema.optional(),
      /** Atributo de conjuração, se a magia vem de mais de uma fonte (sem isso, o de maior CD). */
      ability: AbilitySchema.optional(),
      /** Metamagic (nota 0109): as opções, sem repetir, e o tipo novo do Transmuted Spell. */
      metamagic: z
        .strictObject({ options: z.array(MetamagicOptionSchema).min(1).max(2), damageType: DamageTypeSchema.optional() })
        .optional(),
      /** Overchannel (nota 0110): o dano máximo no turno em que conjura. */
      overchannel: z.literal(true).optional(),
      /** Counterspell (nota 0138): a Reação contra a magia conjurada na entrada `entryId` (o `spell_cast`). */
      counter: z.strictObject({ entryId: UuidSchema }).optional(),
      /** Reação a uma entrada (Shield; nota 0141): o `attack_roll` que acertou quem conjura, ou o `spell_damage` da magia que ela anula. */
      trigger: z.strictObject({ entryId: UuidSchema }).optional(),
      intercept: z.strictObject({ proposalId: UuidSchema, damageType: InterceptionElementSchema }).optional(),
      interruptRoll: z.strictObject({
        entryId: UuidSchema, targetTokenId: UuidSchema.optional(), beneficiaryId: UuidSchema.optional(),
        checkDc: z.int().min(1).max(40).optional(),
      }).optional(),
    }),
  }),
  /**
   * Metamagic depois da rolagem (nota 0110), na entrada `entryId` de uma magia
   * de quem conjurou: `empowered` rola de novo os dados `dice` do dano
   * (`result`: o projétil, num `spell_damage`); `seeking`, o d20 do ataque que
   * errou (`damageType`: o tipo escolhido, quando a parte deixa a escolha).
   */
  z.strictObject({
    kind: z.literal('spell.metamagic'),
    data: z.strictObject({
      entryId: UuidSchema,
      option: z.enum(['empowered', 'seeking']),
      dice: z
        .array(z.strictObject({ result: z.int().min(0).max(MAX_SAVE_TARGETS - 1).optional(), group: z.int().min(0).max(19), die: z.int().min(0).max(199) }))
        .min(1)
        .max(20)
        .optional(),
      damageType: DamageTypeSchema.optional(),
    }),
  }),
  z.strictObject({ kind: z.literal('spell.effect'), data: SpellEffectDataSchema }),
  /**
   * Gabarito de área no mapa (nota 0099): `at` em quadrados; `fromTokenId`,
   * de quem parte; `source`, a parte da magia (`entryId`, `part`) ou a ação do
   * monstro, de onde o Host tira a área (sem origem, vale `area`).
   */
  z.strictObject({
    kind: z.literal('template.place'),
    data: z.strictObject({
      mapId: UuidSchema,
      at: z.strictObject({ x: z.number().min(-1).max(1001), y: z.number().min(-1).max(1001) }),
      fromTokenId: UuidSchema.optional(),
      source: z.union([z.strictObject({ entryId: UuidSchema, part: z.int().min(0).max(MAX_SPELL_PARTS - 1) }), z.strictObject({ tokenId: UuidSchema, actionId: IdSchema }), z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema, activityId: IdSchema.optional() }), z.strictObject({ characterId: UuidSchema, featureId: IdSchema })]).optional(),
      area: AreaSchema.optional(),
      areaIndex: z.int().min(0).max(9).optional(),
      label: LabelSchema.optional(),
    }),
  }),
  z.strictObject({ kind: z.literal('template.remove'), data: z.strictObject({ templateId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('resource.spend'), data: z.strictObject({ characterId: UuidSchema, resourceId: IdSchema, amount: z.int().min(1).max(100).optional() }) }),
  z.strictObject({ kind: z.literal('resource.restore'), data: z.strictObject({ characterId: UuidSchema, resourceId: IdSchema, amount: z.int().min(1).max(100).optional() }) }),
  z.strictObject({ kind: z.literal('spell_slot.spend'), data: z.strictObject({ characterId: UuidSchema, slot: SpellSlotRefSchema }) }),
  z.strictObject({ kind: z.literal('spell_slot.restore'), data: z.strictObject({ characterId: UuidSchema, slot: SpellSlotRefSchema }) }),
  /** Font of Magic (nota 0109): o espaço vira pontos, ou os pontos criam um espaço deste círculo. */
  z.strictObject({ kind: z.literal('spell_slot.convert'), data: z.strictObject({ characterId: UuidSchema, slot: SpellSlotRefSchema }) }),
  z.strictObject({ kind: z.literal('spell_slot.create'), data: z.strictObject({ characterId: UuidSchema, level: z.int().min(1).max(9) }) }),
  z.strictObject({ kind: z.literal('bastion.template.create'), data: BastionTemplateDetailsSchema }),
  z.strictObject({ kind: z.literal('bastion.template.update'), data: z.strictObject({ templateId: UuidSchema, expectedRevision: z.int().positive(), definition: BastionTemplateDetailsSchema }) }),
  z.strictObject({ kind: z.literal('bastion.template.remove'), data: z.strictObject({ templateId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('bastion.build.template'), data: z.strictObject({ bastionId: UuidSchema, expectedRevision: z.int().positive(), templateId: UuidSchema, templateRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('bastion.create'), data: z.strictObject({ characterId: UuidSchema, name: z.string().trim().min(1).max(100) }) }),
  z.strictObject({ kind: z.literal('bastion.update'), data: z.strictObject({ bastionId: UuidSchema, expectedRevision: z.int().positive(), name: z.string().trim().min(1).max(100), description: z.string().max(4000) }) }),
  z.strictObject({ kind: z.literal('bastion.remove'), data: z.strictObject({ bastionId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('bastion.build'), data: BastionFacilityDetailsSchema.extend({ bastionId: UuidSchema, expectedRevision: z.int().positive(), costGp: z.int().min(0).max(1000000), days: z.int().min(0).max(3650) }) }),
  z.strictObject({ kind: z.literal('bastion.facility.update'), data: BastionFacilityDetailsSchema.extend({ bastionId: UuidSchema, expectedRevision: z.int().positive(), facilityId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('bastion.facility.remove'), data: z.strictObject({ bastionId: UuidSchema, expectedRevision: z.int().positive(), facilityId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('bastion.order'), data: z.strictObject({ bastionId: UuidSchema, expectedRevision: z.int().positive(), facilityId: UuidSchema, order: BastionOrderSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('bastion.turn'), data: z.strictObject({
    bastionId: UuidSchema, expectedRevision: z.int().positive(), notes: z.string().max(1000),
    results: z.array(BastionTurnResultSchema).max(MAX_BASTION_FACILITIES)
      .refine((entries) => new Set(entries.map((entry) => entry.facilityId)).size === entries.length, 'resultado repetido'),
  }) }),
  z.strictObject({ kind: z.literal('encounter.create'), data: EncounterDetailsSchema }),
  z.strictObject({ kind: z.literal('encounter.update'), data: EncounterDetailsSchema.safeExtend({ encounterId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('encounter.description'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), summary: z.string().max(1000), description: z.string().max(4000) }) }),
  z.strictObject({ kind: z.literal('encounter.remove'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('encounter.portrait'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), image: Sha256Schema.nullable() }) }),
  z.strictObject({ kind: z.literal('encounter.blueprint.roll_hp'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), variant: NameSchema, row: z.int().min(0).max(MAX_COMBATANTS - 1), mode: z.enum(['roll','average']) }) }),
  z.strictObject({ kind: z.literal('encounter.blueprint.roll_quantities'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), variant: NameSchema }) }),
  z.strictObject({ kind: z.literal('encounter.plan.save'), data: EncounterPlanDraftSchema.safeExtend({ encounterId: UuidSchema, expectedRevision: z.int().positive(), variant: NameSchema.optional(), preRoll: z.boolean().optional() }) }),
  z.strictObject({ kind: z.literal('encounter.plan.placeholders'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), variant: NameSchema, memberKeys: z.array(z.string().regex(/^\d{1,2}:\d{1,2}$/)).min(1).max(MAX_COMBATANTS).refine(keys=>new Set(keys).size===keys.length).optional() }) }),
  z.strictObject({ kind: z.literal('encounter.plan.prepare'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), preRoll: z.boolean().optional() }) }),
  z.strictObject({ kind: z.literal('encounter.blueprint.save'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), blueprint: EncounterBlueprintSchema }) }),
  /** O Host sorteia um grupo dentro do orçamento de XP e o escreve no chat do mestre (nota 0327). */
  z.strictObject({ kind: z.literal('encounter.generate'), data: EncounterRequestSchema }),
  /** O Host sorteia moedas e itens conforme o nível do grupo e os escreve no chat do mestre (nota 0328). */
  z.strictObject({ kind: z.literal('treasure.generate'), data: TreasureRequestSchema }),
  /** Põe o tesouro revisado no saque de um encontro ou no inventário de um personagem, tudo ou nada. */
  z.strictObject({ kind: z.literal('treasure.give'), data: z.strictObject({
    target: z.union([z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive() }), z.strictObject({ characterId: UuidSchema })]),
    coins: TreasureCoinsSchema, items: z.array(TreasureItemSchema).max(MAX_TREASURE_ITEMS),
  }).refine(({ coins, items }) => items.length > 0 || Object.values(coins).some((amount) => amount > 0), 'Tesouro vazio') }),
  /** `null` volta à sugestão do app. */
  z.strictObject({ kind: z.literal('monster_environments.set'), data: z.strictObject({ monsterId: IdSchema, environments: MonsterEnvironmentListSchema.nullable() }) }),
  /** Põe um grupo no mapa em volta de `origin` e o salva como encontro (nota 0326). O Host acha as células livres. */
  z.strictObject({ kind: z.literal('encounter.deploy'), data: z.strictObject({
    name: z.string().trim().min(1).max(100), description: z.string().max(4000), mapId: UuidSchema, origin: PointSchema, hidden: z.boolean(),
    creatures: z.array(z.strictObject({ monsterId: IdSchema, count: z.int().min(1).max(MAX_COMBATANTS) })).min(1).max(MAX_COMBATANTS)
      .refine((rows) => new Set(rows.map((row) => row.monsterId)).size === rows.length, 'criatura repetida')
      .refine((rows) => rows.reduce((sum, row) => sum + row.count, 0) <= MAX_COMBATANTS, `No máximo ${MAX_COMBATANTS} criaturas por encontro`),
  }) }),
  z.strictObject({ kind: z.literal('encounter.instantiate'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), mapId: UuidSchema, variant: NameSchema, origin: PointSchema, hidden: z.boolean().optional() }) }),
  z.strictObject({ kind: z.literal('encounter.reveal'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('encounter.start'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('encounter.loot.add'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), itemId: IdSchema, baseItemId: IdSchema.optional(), variantId: IdSchema.optional(), spellId: IdSchema.optional(), quantity: QuantitySchema }) }),
  z.strictObject({ kind: z.literal('encounter.loot.update'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), instanceId: InstanceIdSchema, expectedQuantity: QuantitySchema, quantity: QuantitySchema }) }),
  z.strictObject({ kind: z.literal('encounter.loot.remove'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), instanceId: InstanceIdSchema }) }),
  z.strictObject({ kind: z.literal('encounter.loot.currency'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), currency: z.strictObject({ cp: CoinsSchema, sp: CoinsSchema, ep: CoinsSchema, gp: CoinsSchema, pp: CoinsSchema }) }) }),
  z.strictObject({ kind: z.literal('encounter.transfer'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), characterId: UuidSchema, direction: z.enum(['deposit', 'withdraw']), instanceId: InstanceIdSchema, quantity: QuantitySchema, expectedQuantity: QuantitySchema }) }),
  z.strictObject({
    kind: z.literal('encounter.coins.split'),
    data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), characterIds: EncounterRecipientsSchema }),
  }),
  z.strictObject({ kind: z.literal('encounter.coins'), data: z.strictObject({ encounterId: UuidSchema, expectedRevision: z.int().positive(), characterId: UuidSchema, direction: z.enum(['deposit', 'withdraw']), coin: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']), quantity: z.int().positive().max(MAX_COINS), expectedQuantity: CoinsSchema }) }),
  z.strictObject({ kind: z.literal('spell.class_source'), data: z.strictObject({ characterId: UuidSchema, spellId: IdSchema, classId: IdSchema.nullable(), expectedClassId: IdSchema.nullable() }) }),
  z.strictObject({ kind: z.literal('character.encumbrance'), data: z.strictObject({ characterId: UuidSchema, enabled: z.boolean() }) }),
  z.strictObject({ kind: z.literal('preferences.sheet.save'), data: z.strictObject({ expectedRevision: z.int().nonnegative(), settings: SyncedSheetPreferencesSchema }) }),
  z.strictObject({ kind: z.literal('faction.create'), data: FactionDetailsSchema }),
  z.strictObject({ kind: z.literal('faction.update'), data: FactionDetailsSchema.extend({ factionId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('faction.remove'), data: z.strictObject({ factionId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('faction.relation'), data: z.strictObject({
    factionId: UuidSchema, otherId: UuidSchema, expectedRevision: z.int().positive(),
    otherExpectedRevision: z.int().positive(), relation: FactionRelationSchema.nullable(),
  }) }),
  z.strictObject({ kind: z.literal('vehicle.create'), data: z.strictObject({ itemId: IdSchema, name: z.string().trim().min(1).max(100) }) }),
  z.strictObject({ kind: z.literal('vehicle.update'), data: VehicleDetailsSchema.extend({ vehicleId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('vehicle.remove'), data: z.strictObject({ vehicleId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('vehicle.hp'), data: z.strictObject({ vehicleId: UuidSchema, expectedRevision: z.int().positive(), kind: z.enum(['damage', 'repair']), amount: z.int().positive().max(MAX_HIT_POINTS) }) }),
  z.strictObject({ kind: z.literal('vehicle.transfer'), data: z.strictObject({ vehicleId: UuidSchema, expectedRevision: z.int().positive(), characterId: UuidSchema, direction: z.enum(['load', 'unload']), instanceId: InstanceIdSchema, quantity: QuantitySchema, expectedQuantity: QuantitySchema }) }),
  z.strictObject({ kind: z.literal('vehicle.coins'), data: z.strictObject({ vehicleId: UuidSchema, expectedRevision: z.int().positive(), characterId: UuidSchema, direction: z.enum(['load', 'unload']), coin: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']), quantity: z.int().positive().max(MAX_COINS), expectedQuantity: CoinsSchema }) }),
  z.strictObject({ kind: z.literal('group.create'), data: GroupDetailsSchema }),
  z.strictObject({ kind: z.literal('group.update'), data: GroupDetailsSchema.extend({ groupId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('group.remove'), data: z.strictObject({ groupId: UuidSchema, expectedRevision: z.int().positive() }) }),
  z.strictObject({ kind: z.literal('group.transfer'), data: z.strictObject({
    groupId: UuidSchema, characterId: UuidSchema, direction: z.enum(['deposit', 'withdraw']),
    expectedRevision: z.int().positive(), instanceId: InstanceIdSchema, quantity: QuantitySchema, expectedQuantity: QuantitySchema,
  }) }),
  z.strictObject({ kind: z.literal('group.coins'), data: z.strictObject({
    groupId: UuidSchema, characterId: UuidSchema, direction: z.enum(['deposit', 'withdraw']),
    expectedRevision: z.int().positive(), coin: z.enum(['cp', 'sp', 'ep', 'gp', 'pp']),
    quantity: z.int().positive().max(MAX_COINS), expectedQuantity: CoinsSchema,
  }) }),
  z.strictObject({ kind: z.literal('group.roll'), data: z.strictObject({
    groupId: UuidSchema, expectedRevision: z.int().positive(),
    memberIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS).refine(ids => new Set(ids).size === ids.length, { message: 'personagem repetido' }),
    target: RollRequestTargetSchema,
    mode: z.enum(['normal', 'advantage', 'disadvantage']), visibility: VisibilitySchema,
  }) }),
  z.strictObject({ kind: z.literal('group.rest'), data: z.strictObject({ groupId: UuidSchema, expectedRevision: z.int().positive(), kind: z.enum(['short', 'long']) }) }),
  z.strictObject({ kind: z.literal('rest.start'), data: z.strictObject({ kind: z.enum(['short', 'long']), characterIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS).refine((ids) => new Set(ids).size === ids.length, { message: 'personagem repetido' }) }) }),
  z.strictObject({ kind: z.literal('rest.finish'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('rest.cancel'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('hit_dice.spend'), data: HitDieSpendSchema }),
  z.strictObject({ kind: z.literal('concentration.set'), data: z.strictObject({ characterId: UuidSchema, spellId: IdSchema }) }),
  z.strictObject({ kind: z.literal('monster.concentration_check'), data: z.strictObject({ tokenId: UuidSchema, spellId: IdSchema, castingId: UuidSchema.optional(), dc: z.int().min(10).max(30), mode: z.enum(['normal', 'advantage', 'disadvantage']).optional() }) }),
  z.strictObject({ kind: z.literal('concentration.end'), data: z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema, spellId: IdSchema.optional(), castingId: UuidSchema.optional() }).refine(d => d.castingId === undefined || d.spellId !== undefined, { message: 'castingId requires spellId' })]) }),
  z.strictObject({ kind: z.literal('death.set'), data: z.strictObject({ characterId: UuidSchema, deathSaves: DeathSavesSchema }) }),
  z.strictObject({ kind: z.literal('combat.prepare'), data: CombatPrepareSchema }),
  z.strictObject({ kind: z.literal('combat.begin'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('combat.options'), data: CombatOptionsSchema }),
  z.strictObject({ kind: z.literal('combat.mark'), data: z.strictObject({ tokenId: UuidSchema, resource: z.enum(['action', 'bonus', 'reaction']), spent: z.boolean() }) }),
  z.strictObject({ kind: z.literal('combat.flag'), data: z.strictObject({ tokenId: UuidSchema, flag: z.enum(['hidden', 'defeated']), value: z.boolean() }) }),
  z.strictObject({ kind: z.literal('combat.ping'), data: z.strictObject({ tokenId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('combat.add_event'), data: EncounterCombatEventSchema }),
  z.strictObject({ kind: z.literal('combat.start'), data: CombatJoinSchema }),
  z.strictObject({ kind: z.literal('combat.add'), data: CombatJoinSchema }),
  z.strictObject({ kind: z.literal('combat.remove'), data: z.strictObject({ tokenId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('combat.set_initiative'), data: z.strictObject({ tokenId: UuidSchema, initiative: InitiativeSchema }) }),
  z.strictObject({ kind: z.literal('combat.roll'), data: z.strictObject({ tokenId: UuidSchema }) }),
  z.strictObject({ kind: z.literal('combat.reroll'), data: z.strictObject({ scope: z.enum(['all', 'npc', 'reset']) }) }),
  z.strictObject({ kind: z.literal('combat.reorder'), data: z.strictObject({ tokenId: UuidSchema, destination: UuidSchema }) }),
  z.strictObject({ kind: z.literal('combat.round'), data: z.strictObject({ direction: z.union([z.literal(1), z.literal(-1)]) }) }),
  z.strictObject({ kind: z.literal('combat.event'), data: z.strictObject({ name: NameSchema, duration: z.int().min(0).max(100), hidden: z.boolean().optional() }) }),
  z.strictObject({ kind: z.literal('combat.next'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('combat.previous'), data: z.strictObject({}) }),
  z.strictObject({ kind: z.literal('combat.end'), data: z.strictObject({}) }),
  z.strictObject({
    kind: z.literal('damage.apply'),
    data: z.strictObject({ proposalId: UuidSchema, amount: z.int().min(0).max(MAX_HIT_POINTS).optional() }),
  }),
  z.strictObject({ kind: z.literal('damage.dismiss'), data: z.strictObject({ proposalId: UuidSchema }) }),
  /**
   * Uso na rolagem de outra criatura (nota 0090): o personagem `characterId`
   * usa `featureId` na entrada `entryId`, no d20 (`roll`) ou no dano
   * (`damage`); `sign` escolhe somar ou subtrair (Improve Fate).
   */
  z.strictObject({
    kind: z.literal('roll.react'),
    data: z.strictObject({ characterId: UuidSchema, featureId: IdSchema, entryId: UuidSchema, part: z.enum(['roll', 'damage']), sign: z.enum(['bonus', 'penalty']).optional(), /** Numa salvaguarda forçada, o alvo (nota 0091). */ targetTokenId: UuidSchema.optional() }),
  }),
  /**
   * Reação de um monstro (nota 0095): o mestre usa a reação `actionId` do token
   * `tokenId` na entrada `entryId` (um `attack_roll` que acertou, uma
   * `save_roll` com o alvo `targetTokenId`, ou uma `d20_roll`).
   */
  /** Efeito direto de uma ação de texto do bloco (nota 0097): War Cry, Shimmering Shield, Swallow sem salvaguarda; `targetTokenId` é o alvo escolhido no mapa (sem ele, o próprio monstro). */
  z.strictObject({ kind: z.literal('monster.act'), data: z.strictObject({ tokenId: UuidSchema, actionId: IdSchema, targetTokenId: UuidSchema.optional() }) }),
  z.strictObject({ kind: z.literal('monster.react'), data: z.strictObject({ tokenId: UuidSchema, actionId: IdSchema, entryId: UuidSchema, targetTokenId: UuidSchema.optional() }) }),
  /** Uso ao cair a 0 PV (nota 0089): com `featureId`, usa essa opção; sem, não usa. */
  z.strictObject({ kind: z.literal('zero_hp.resolve'), data: z.strictObject({ pendingId: UuidSchema, featureId: IdSchema.optional() }) }),
  /** Reação ao sofrer dano numa proposta (nota 0088): `damageType` escolhe o tipo da Resistência quando há mais de um. */
  /** `instanceId`: a arma do ataque de revide (Retaliation; nota 0106). */
  z.strictObject({ kind: z.literal('damage.react'), data: z.strictObject({ proposalId: UuidSchema, reactionId: IdSchema, damageType: DamageTypeSchema.optional(), instanceId: InstanceIdSchema.optional() }) }),
  z.strictObject({
    kind: z.literal('hp.change'),
    data: z.strictObject({
      target: CreatureTargetSchema,
      change: z.strictObject({
        /** `max` só em tokens com PV próprios (ex.: PV rolados de um monstro). */
        kind: z.enum(['damage', 'healing', 'temp', 'max']),
        amount: z.int().min(0).max(MAX_HIT_POINTS),
      }),
    }),
  }),
  z.strictObject({
    kind: z.literal('fog.manual.paint'),
    data: z.strictObject({
      mapId: UuidSchema,
      mode: FogModeSchema,
      cells: z.array(FogCellSchema).min(1).max(MAX_FOG_PAINT_CELLS),
    }),
  }),
  z.strictObject({
    kind: z.literal('fog.manual.rect'),
    data: z.strictObject({
      mapId: UuidSchema,
      mode: FogModeSchema,
      from: FogCellSchema,
      to: FogCellSchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('fog.manual.fill'),
    data: z.strictObject({
      mapId: UuidSchema,
      mode: FogModeSchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('fog.config'),
    data: z
      .strictObject({
        mapId: UuidSchema,
        autoEnabled: z.boolean().optional(),
        visionFeet: VisionFeetSchema.optional(),
        rememberExplored: z.boolean().optional(),
        spectatorMode: z.boolean().optional(),
      })
      .refine(
        (d) =>
          d.autoEnabled !== undefined ||
          d.visionFeet !== undefined ||
          d.rememberExplored !== undefined ||
          d.spectatorMode !== undefined,
        { message: 'nada para alterar' },
      ),
  }),
  z.strictObject({
    kind: z.literal('fog.memory.clear'),
    data: z.strictObject({
      mapId: UuidSchema,
      playerId: UuidSchema.optional(),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.vision'),
    data: z.strictObject({
      tokenId: UuidSchema,
      visionFeet: VisionFeetSchema.nullable(),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.visionMode'),
    data: z.strictObject({
      tokenId: UuidSchema,
      visionMode: SelectableVisionModeSchema.nullable(),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.visionStatus'),
    data: z.strictObject({
      tokenId: UuidSchema,
      status: ToggleableVisionStatusSchema,
      active: z.boolean(),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.hidden'),
    data: z.strictObject({
      tokenId: UuidSchema,
      hidden: z.boolean(),
    }),
  }),
  z.strictObject({
    kind: z.literal('token.dead'),
    data: z.strictObject({
      tokenId: UuidSchema,
      dead: z.boolean(),
    }),
  }),
  z.strictObject({
    kind: z.literal('wall.add'),
    data: z.strictObject({
      mapId: UuidSchema,
      walls: z.array(NewWallSegmentSchema).min(1).max(200),
    }),
  }),
  z.strictObject({
    kind: z.literal('wall.update'),
    data: z
      .strictObject({
        mapId: UuidSchema,
        wallId: UuidSchema,
        x1: WallCoordSchema.optional(),
        y1: WallCoordSchema.optional(),
        x2: WallCoordSchema.optional(),
        y2: WallCoordSchema.optional(),
        kind: WallKindSchema.optional(),
        open: z.boolean().optional(),
        locked: z.boolean().optional(),
        layer: MapLayerSchema.optional(),
        heightFeet: z.number().min(0).max(200).nullable().optional(),
      })
      .refine(
        (d) =>
          d.x1 !== undefined ||
          d.y1 !== undefined ||
          d.x2 !== undefined ||
          d.y2 !== undefined ||
          d.kind !== undefined ||
          d.open !== undefined ||
          d.locked !== undefined ||
          d.layer !== undefined ||
          d.heightFeet !== undefined,
        { message: 'nada para alterar' },
      ),
  }),
  z.strictObject({
    kind: z.literal('wall.remove'),
    data: z.strictObject({
      mapId: UuidSchema,
      wallIds: z.array(UuidSchema).min(1).max(200),
    }),
  }),
  z.strictObject({
    kind: z.literal('wall.replace'),
    data: z.strictObject({
      mapId: UuidSchema,
      scope: z.enum(['all', 'baked_3d', 'manual']),
      walls: z.array(NewWallSegmentSchema).max(MAX_MAP_WALLS),
    }),
  }),
  z.strictObject({
    kind: z.literal('door.toggle'),
    data: z.strictObject({
      mapId: UuidSchema,
      wallId: UuidSchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('door.set_all'),
    data: z.strictObject({
      mapId: UuidSchema,
      open: z.boolean(),
    }),
  }),
  z.strictObject({
    kind: z.literal('lighting.config'),
    data: z
      .strictObject({
        mapId: UuidSchema,
        environment: MapEnvironmentSchema.optional(),
        timeOfDay: TimeOfDaySchema.optional(),
        ambientOverride: AmbientLightSchema.nullable().optional(),
      })
      .refine((d) => d.environment !== undefined || d.timeOfDay !== undefined || d.ambientOverride !== undefined, {
        message: 'nada para alterar',
      }),
  }),
  z.strictObject({
    kind: z.literal('light.add'),
    data: z.strictObject({
      mapId: UuidSchema,
      light: NewMapLightSourceSchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('light.update'),
    data: z
      .strictObject({
        mapId: UuidSchema,
        lightId: UuidSchema,
        name: NameSchema.optional(),
        enabled: z.boolean().optional(),
        brightFeet: LightRadiusFeetSchema.optional(),
        dimFeet: LightRadiusFeetSchema.optional(),
        darknessFeet: LightRadiusFeetSchema.optional(),
        spellLevel: z.int().min(0).max(9).nullable().optional(),
        angleDeg: z.number().min(5).max(360).optional(),
        directionDeg: z.number().min(-360).max(360).optional(),
        color: HexColorSchema.optional(),
        tintStrength2d: LightTintPercentSchema.optional(),
        flicker: z.boolean().optional(),
        layer: MapLayerSchema.optional(),
        elevationFeet: z.number().min(-20).max(100).optional(),
        attach: LightAttachmentSchema.optional(),
        offset: LightOffsetSchema.optional(),
      })
      .refine(
        (d) =>
          d.name !== undefined ||
          d.enabled !== undefined ||
          d.brightFeet !== undefined ||
          d.dimFeet !== undefined ||
          d.darknessFeet !== undefined ||
          d.spellLevel !== undefined ||
          d.angleDeg !== undefined ||
          d.directionDeg !== undefined ||
          d.color !== undefined ||
          d.tintStrength2d !== undefined ||
          d.flicker !== undefined ||
          d.layer !== undefined ||
          d.elevationFeet !== undefined ||
          d.attach !== undefined || d.offset !== undefined,
        { message: 'nada para alterar' },
      ),
  }),
  z.strictObject({
    kind: z.literal('light.toggle'),
    data: z.strictObject({
      mapId: UuidSchema,
      lightId: UuidSchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('light.remove'),
    data: z.strictObject({
      mapId: UuidSchema,
      lightId: UuidSchema,
    }),
  }),
  /**
   * Invocar criaturas (nota 0119): da magia conjurada (`entryId` do
   * `spell_cast`) ou do item no inventário. Uma escolha por criatura, com a
   * posição do canto do token em unidades do mundo; `monsterId` ausente
   * quando o Host sorteia (Bag of Tricks) e no bloco dentro da magia.
   */
  z.strictObject({
    kind: z.literal('summon.place'),
    data: z.strictObject({
      from: z.union([z.strictObject({ entryId: UuidSchema }), z.strictObject({ characterId: UuidSchema, instanceId: InstanceIdSchema }), z.strictObject({ tokenId: UuidSchema, actionId: IdSchema })]),
      mapId: UuidSchema,
      /** `variant`: a variante do bloco dentro da magia (nota 0126). */
      picks: z.array(z.strictObject({ monsterId: IdSchema.optional(), variant: IdSchema.optional(), at: PointSchema })).min(1).max(MAX_SUMMONED),
      /** A Resistência do bloco que quem conjura ganha enquanto a magia durar (Shared Resistances; nota 0126). */
      shared: DamageTypeSchema.optional(),
    }),
  }),
  /** O Split do monstro (nota 0120), na entrada `damage_applied` que o disparou: só o mestre. */
  z.strictObject({ kind: z.literal('monster.split'), data: z.strictObject({ entryId: UuidSchema }) }),
  /**
   * Assumir uma forma (notas 0121 e 0124): pelo Wild Shape (`featureId`, uma
   * forma conhecida) ou pela magia conjurada (`entryId` do `spell_cast`).
   * `target`: o personagem (Wild Shape, Shapechange) ou o token do alvo
   * (Polymorph, True Polymorph, Animal Shapes; o de um personagem muda o
   * personagem). `keepItems`: os itens equipados continuam valendo (Wild
   * Shape, Shapechange). `willing`: o alvo aceita e não faz a salvaguarda.
   */
  z.strictObject({
    kind: z.literal('form.start'),
    data: z.strictObject({
      target: CreatureTargetSchema,
      monsterId: IdSchema,
      source: z.union([z.strictObject({ featureId: IdSchema }), z.strictObject({ entryId: UuidSchema })]),
      keepItems: z.boolean().optional(),
      willing: z.boolean().optional(),
    }),
  }),
  /**
   * Shape-Shift do monstro (nota 0125): uma forma do próprio bloco, ou `null`
   * para a forma verdadeira. Quem controla o token ou o mestre.
   */
  z.strictObject({ kind: z.literal('monster.shift'), data: z.strictObject({ tokenId: UuidSchema, formId: IdSchema.nullable() }) }),
  /** Deixar a forma (notas 0121 e 0124): quem controla a criatura, se a forma deixa, ou o mestre. */
  z.strictObject({ kind: z.literal('form.end'), data: z.strictObject({ target: CreatureTargetSchema }) }),
  /**
   * Armadilhas (nota 0128), só o mestre: disparar uma do compêndio nos tokens
   * escolhidos, na faixa de nível `tier` (0 é a base); esconder uma no mapa
   * (o canto em células); armar ou desarmar; tirar.
   */
  z.strictObject({ kind: z.literal('trap.trigger'), data: z.strictObject({ trapId: IdSchema, tier: z.int().min(0).max(3), targetTokenIds: z.array(UuidSchema).max(MAX_SAVE_TARGETS) }) }),
  /**
   * Perigos, ambiente e medo (nota 0132): o mestre aplica um perigo do catálogo nos tokens marcados. `feet`: a altura
   * da queda; `water`: caiu na água; `repeat`: a vez (a hora no calor, a CD sobe); `dc`: outra CD; `halfOnSuccess`:
   * metade do dano no sucesso (o estresse mental, a critério do mestre).
   */
  z.strictObject({
    kind: z.literal('hazard.apply'),
    data: z.strictObject({
      hazardId: IdSchema,
      targetTokenIds: z.array(UuidSchema).min(1).max(MAX_SAVE_TARGETS),
      feet: z.int().min(0).max(10000).optional(),
      water: z.literal(true).optional(),
      repeat: z.int().min(1).max(100).optional(),
      dc: z.int().min(1).max(40).optional(),
      halfOnSuccess: z.literal(true).optional(),
    }),
  }),
  /** Acaba um perigo no token (nota 0132): apaga o fogo (`roll`: rolando no chão, fica Caído), volta a respirar, bebe ou come o bastante. */
  z.strictObject({
    kind: z.literal('hazard.end'),
    data: z.strictObject({ target: CreatureTargetSchema, cause: z.enum(['burning', 'suffocating', 'dehydration', 'malnutrition']), roll: z.literal(true).optional() }),
  }),
  /**
   * Maldições e contágios (nota 0133): o mestre expõe os personagens dos tokens marcados e o Host rola a
   * salvaguarda de cada um (`noSave`: pega sem salvaguarda; `dc`: outra CD).
   */
  z.strictObject({
    kind: z.literal('affliction.apply'),
    data: z.strictObject({ afflictionId: IdSchema, targetTokenIds: z.array(UuidSchema).min(1).max(MAX_SAVE_TARGETS), noSave: z.literal(true).optional(), dc: z.int().min(1).max(40).optional() }),
  }),
  /** Acaba a maldição ou o contágio: por uma das magias que o acabam (`spellId`; o mestre e o dono) ou pelo mestre, sem magia. */
  z.strictObject({ kind: z.literal('affliction.end'), data: z.strictObject({ target: CreatureTargetSchema, afflictionId: IdSchema, spellId: IdSchema.optional() }) }),
  /** Cuida do contágio: a pomada (Sight Rot; o mestre e o dono) ou os 3 dias de recuperação (o mestre; o Host rola). */
  z.strictObject({ kind: z.literal('affliction.care'), data: z.strictObject({ target: CreatureTargetSchema, afflictionId: IdSchema, care: z.enum(['ointment', 'recuperate']) }) }),
  z.strictObject({ kind: z.literal('trap.place'), data: z.strictObject({ mapId: UuidSchema, trapId: IdSchema, tier: z.int().min(0).max(3), x: z.int().min(0), y: z.int().min(0) }) }),
  z.strictObject({ kind: z.literal('trap.arm'), data: z.strictObject({ mapId: UuidSchema, trapRefId: UuidSchema, armed: z.boolean() }) }),
  z.strictObject({ kind: z.literal('trap.remove'), data: z.strictObject({ mapId: UuidSchema, trapRefId: UuidSchema }) }),
  /**
   * Viagem (nota 0134), só o mestre: começa ou muda a etapa (o terreno, o modo,
   * a estrada, quem viaja) ou acaba (`null`). O Host confere o ritmo máximo.
   */
  z.strictObject({
    kind: z.literal('travel.set'),
    data: z.strictObject({ travel: TravelSetupSchema.extend({ mode: TravelModeChoiceSchema, characterIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS), vehicleId: UuidSchema.optional() }).nullable() }),
  }),
  /** Passam horas de viagem (só o mestre): depois da 8ª, uma por vez, com as salvaguardas de CON; `gallop` dobra a hora (montados). */
  z.strictObject({ kind: z.literal('travel.advance'), data: z.strictObject({ hours: z.int().min(1).max(MAX_TRAVEL_HOURS), gallop: z.literal(true).optional() }) }),
  /** Uma rolagem da viagem (só o mestre): a distância do encontro ou o teste do terreno dos personagens marcados (sem eles, todo o grupo). */
  z.strictObject({
    kind: z.literal('travel.roll'),
    data: z.strictObject({ roll: z.enum(['encounter', 'forage', 'navigate', 'search']), characterIds: z.array(UuidSchema).min(1).max(MAX_COMBATANTS).optional() }),
  }),
  /**
   * Combate montado (nota 0136): monta (o mestre, ou quem controla os dois
   * tokens). O Host confere o tamanho e os 5 ft; a montaria controlada passa
   * para a iniciativa de quem monta.
   */
  z.strictObject({ kind: z.literal('token.mount'), data: z.strictObject({ riderTokenId: UuidSchema, mountTokenId: UuidSchema, controlled: z.boolean() }) }),
  /** Desmonta (o mestre, ou quem controla quem monta). */
  z.strictObject({ kind: z.literal('token.dismount'), data: z.strictObject({ riderTokenId: UuidSchema }) }),
  /** Debaixo d'água (nota 0136), só o mestre: marca ou desmarca os tokens. */
  z.strictObject({ kind: z.literal('token.underwater'), data: z.strictObject({ tokenIds: z.array(UuidSchema).min(1).max(500), underwater: z.boolean() }) }),
  /**
   * Fabricação (nota 0135), o dono e o mestre: começa um projeto. O Host confere
   * os requisitos (`override`, só o mestre, libera), paga a matéria-prima e,
   * num item mágico, rola os materiais no lugar (`place`). `baseInstanceId`:
   * o item base vem da mochila, em vez de pago.
   */
  z.strictObject({
    kind: z.literal('craft.start'),
    data: z.strictObject({
      characterId: UuidSchema,
      choice: CraftChoiceSchema,
      place: z.enum(['city', 'settlement']).optional(),
      baseInstanceId: InstanceIdSchema.optional(),
      override: z.literal(true).optional(),
    }),
  }),
  /** Dias de trabalho no projeto (o dono e o mestre); cada dia rende por quem trabalha, com os ajudantes (mais de um, só o mestre). */
  z.strictObject({
    kind: z.literal('craft.work'),
    data: z.strictObject({ characterId: UuidSchema, projectId: z.string().min(1).max(64), days: z.int().min(1).max(365), helperIds: z.array(UuidSchema).max(10).optional() }),
  }),
  /** Desiste do projeto (o dono e o mestre): a matéria-prima não volta. */
  z.strictObject({ kind: z.literal('craft.cancel'), data: z.strictObject({ characterId: UuidSchema, projectId: z.string().min(1).max(64) }) }),
  /** Dispensar a criatura invocada (nota 0119): o mestre ou o dono. */
  z.strictObject({ kind: z.literal('summon.dismiss'), data: z.strictObject({ tokenId: UuidSchema }) }),
  z.strictObject({
    kind: z.literal('map_prop_light.update'),
    data: z.strictObject({
      mapId: UuidSchema,
      propLightId: PropLightIdSchema,
      settings: PropLightSettingsSchema.refine(
        (s) => s.color !== undefined || s.brightFeet !== undefined || s.dimFeet !== undefined || s.flicker !== undefined || s.tintStrength2d !== undefined || s.offset !== undefined,
        { message: 'nada para alterar' },
      ),
    }),
  }),
  z.strictObject({
    kind: z.literal('map_prop_light.set'),
    data: z.strictObject({
      mapId: UuidSchema,
      propLightId: PropLightIdSchema,
      state: z.enum(['on', 'off', 'removed']),
    }),
  }),
  z.strictObject({
    kind: z.literal('map_prop_light.set_all'),
    data: z.strictObject({
      mapId: UuidSchema,
      propLightIds: z.array(PropLightIdSchema).min(1).max(MAX_PROP_LIGHT_OVERRIDES),
      state: z.enum(['on', 'off']),
    }),
  }),
]);
export type Intent = z.infer<typeof IntentSchema>;
export type IntentKind = Intent['kind'];
export type IntentData<K extends IntentKind> = Extract<Intent, { kind: K }>['data'];
